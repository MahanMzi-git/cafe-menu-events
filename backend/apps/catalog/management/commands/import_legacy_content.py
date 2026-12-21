import hashlib
import json
import os
import re
from pathlib import Path

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import IntegrityError, transaction

from apps.catalog.calendar import normalize_digits, parse_jalali_date, parse_local_time
from apps.catalog.normalization import normalize_category_name
from apps.catalog.locks import acquire_catalog_consistency_lock
from apps.catalog.models import (
    EditorialBlock,
    EventCategory,
    EventSchedule,
    EventSeries,
    GalleryCollection,
    GalleryItem,
    HomepageFavorite,
    MenuCategory,
    MenuItem,
    PublicSiteSettings,
)


BACKEND_DIR = Path(__file__).resolve().parents[4]
REPOSITORY_ROOT = BACKEND_DIR.parent
SNAPSHOT_PATH = Path(__file__).resolve().parents[2] / "fixtures" / "legacy_content_v1.json"


def canonical_source_sha256(content: bytes | str) -> str:
    """Return the cross-platform SHA-256 hex digest of a legacy source file.

    Line endings are normalized from CRLF (``\\r\\n``) to LF (``\\n``) prior to
    hashing so provenance digests remain identical across Windows CRLF and
    Linux LF Git checkouts without weakening content-change detection.
    """

    raw = content.encode("utf-8") if isinstance(content, str) else content
    normalized = raw.replace(b"\r\n", b"\n")
    return hashlib.sha256(normalized).hexdigest()


def canonical_source_file_sha256(path: Path) -> str:
    """Read ``path`` and return its canonical LF-normalized SHA-256 hex digest."""

    return canonical_source_sha256(path.read_bytes())
LEGACY_PRICE_CONVERSION = {
    "version": "owner-approved-legacy-toman-x1000-v1",
    "source_unit": "legacy_toman_thousands",
    "stored_unit": "toman",
    "multiplier": 1000,
}
EXPECTED_LISTS = {
    "menu_categories",
    "menu_items",
    "homepage_favorites",
    "event_categories",
    "events",
    "gallery_collections",
    "gallery_items",
    "editorial_blocks",
}


def _price_toman(value) -> int:
    """Parse the original digits exactly; this helper never applies a scale."""
    if isinstance(value, bool) or not isinstance(value, (str, int)):
        raise ValueError("price must be a decimal integer or digit string")
    normalized = normalize_digits(str(value)).strip()
    if not re.fullmatch(r"(?:[0-9]+|[0-9]{1,3}(?:[,٬][0-9]{3})+)", normalized):
        raise ValueError("price must be whole Toman digits, optionally grouped in thousands")
    amount = int(normalized.replace(",", "").replace("٬", ""))
    if amount > 9223372036854775807:
        raise ValueError("price exceeds the database integer range")
    return amount


def _legacy_price_toman(value) -> int:
    """Apply the owner-approved shorthand conversion at the import boundary only."""

    amount = _price_toman(value)
    if amount > 9223372036854775807 // LEGACY_PRICE_CONVERSION["multiplier"]:
        raise ValueError("converted legacy price exceeds the database integer range")
    return amount * LEGACY_PRICE_CONVERSION["multiplier"]


def _status(value: str, model, field: str) -> str:
    allowed = {choice for choice, _ in model._meta.get_field(field).choices}
    if value not in allowed:
        raise ValueError(f"unknown {field} value {value!r}")
    return value


def _mapping(data, key: str, issues: list[dict]) -> list[dict]:
    value = data.get(key)
    if not isinstance(value, list):
        issues.append({"record": key, "issue": "expected an array", "source": value})
        return []
    return value


def validate_snapshot(data: dict) -> list[dict]:
    """Validate the entire snapshot before opening a write transaction."""

    issues: list[dict] = []
    if not isinstance(data, dict):
        return [{"record": "snapshot", "issue": "expected an object", "source": data}]
    if data.get("schema_version") != 1:
        issues.append({"record": "schema_version", "issue": "unsupported snapshot version", "source": data.get("schema_version")})
    if data.get("price_conversion") != LEGACY_PRICE_CONVERSION:
        issues.append({"record": "price_conversion", "issue": "explicit approved legacy price conversion metadata is required", "source": data.get("price_conversion")})
    for key in EXPECTED_LISTS:
        _mapping(data, key, issues)
    if not isinstance(data.get("site_settings"), dict):
        issues.append({"record": "site_settings", "issue": "expected an object", "source": data.get("site_settings")})
    if not isinstance(data.get("source_provenance"), dict) or not data.get("source_provenance"):
        issues.append({"record": "source_provenance", "issue": "source digest manifest is missing", "source": data.get("source_provenance")})

    def ids(key):
        rows = data.get(key)
        if not isinstance(rows, list):
            return set()
        return {row["id"] for row in rows if isinstance(row, dict) and isinstance(row.get("id"), str)}

    categories = ids("menu_categories")
    event_categories = ids("event_categories")
    collections = ids("gallery_collections")
    menu_ids = ids("menu_items")
    required_text = {
        "menu_categories": ("name",),
        "menu_items": ("name",),
        "event_categories": ("name",),
        "events": ("title",),
        "gallery_collections": ("name", "title", "category"),
        "gallery_items": ("name",),
        "editorial_blocks": ("title",),
    }
    position_fields = {
        "menu_categories": "position", "menu_items": "sortOrder",
        "homepage_favorites": "position", "gallery_collections": "sortOrder",
        "gallery_items": "sortOrder",
    }
    used_positions = set()
    used_category_names = {"menu_categories": set(), "event_categories": set()}
    favorite_items = set()

    for key in EXPECTED_LISTS:
        rows = data.get(key, [])
        if not isinstance(rows, list):
            continue
        seen: set[str] = set()
        for index, row in enumerate(rows):
            record = f"{key}[{index}]"
            if not isinstance(row, dict):
                issues.append({"record": record, "issue": "expected an object", "source": row})
                continue
            identifier = row.get("id")
            if key != "homepage_favorites":
                if not isinstance(identifier, str) or not identifier.strip():
                    issues.append({"record": record, "issue": "stable source id is required", "source": row})
                elif identifier in seen:
                    issues.append({"record": record, "issue": f"duplicate source id {identifier}", "source": row})
                else:
                    seen.add(identifier)
            try:
                for field in required_text.get(key, ()):
                    if not isinstance(row.get(field), str) or not row[field].strip():
                        raise ValueError(f"{field} must be non-empty text")
                if key in used_category_names:
                    normalized_name = normalize_category_name(row["name"])
                    if normalized_name in used_category_names[key]:
                        raise ValueError("duplicate normalized category name")
                    used_category_names[key].add(normalized_name)
                for field in ("description", "image", "alt", "text", "date", "dateLabel", "time"):
                    if field in row and not isinstance(row[field], str):
                        raise ValueError(f"{field} must be text")
                if key in position_fields:
                    position = row.get(position_fields[key])
                    if isinstance(position, bool) or not isinstance(position, int) or position < 0:
                        raise ValueError("ordering position must be a non-negative integer")
                    scope = row.get("audience") if key == "gallery_collections" else (
                        row.get("collection") if key == "gallery_items" else row.get("group")
                        if key == "homepage_favorites" else None
                    )
                    token = (key, scope, position)
                    if token in used_positions:
                        raise ValueError("duplicate ordering position")
                    used_positions.add(token)
                if key == "menu_items":
                    _legacy_price_toman(row.get("price"))
                    if row.get("category") not in categories:
                        raise ValueError("menu category reference is missing")
                    if "available" in row and not isinstance(row["available"], bool):
                        raise ValueError("available must be a boolean")
                elif key == "homepage_favorites":
                    if row.get("group") not in HomepageFavorite.Group.values:
                        raise ValueError("unknown homepage favorite group")
                    if row.get("menu_item_id") not in menu_ids:
                        raise ValueError("favorite menu item reference is missing")
                    favorite_key = (row["group"], row["menu_item_id"])
                    if favorite_key in favorite_items:
                        raise ValueError("duplicate homepage favorite item within group")
                    favorite_items.add(favorite_key)
                elif key == "events":
                    if row.get("category") not in event_categories:
                        raise ValueError("event category reference is missing")
                    exact_date = row.get("date", "")
                    if exact_date:
                        parse_jalali_date(exact_date)
                    if row.get("time", ""):
                        parse_local_time(row["time"])
                    if row.get("status") not in EventSeries.Status.values:
                        raise ValueError("unknown event status")
                elif key == "gallery_collections":
                    if row.get("audience") not in GalleryCollection.Audience.values:
                        raise ValueError("unknown gallery audience")
                    if row.get("status") not in GalleryCollection.Status.values:
                        raise ValueError("unknown gallery status")
                elif key == "gallery_items":
                    if row.get("collection") not in collections:
                        raise ValueError("gallery collection reference is missing")
                    if row.get("status", GalleryItem.Status.DRAFT) not in GalleryItem.Status.values:
                        raise ValueError("unknown gallery item status")
            except (KeyError, TypeError, ValueError, ValidationError) as exc:
                issues.append({"record": record, "issue": str(exc), "source": row})

    settings_row = data.get("site_settings")
    if isinstance(settings_row, dict):
        required_keys = {"name", "phone", "address", "hours", "instagram"}
        if set(settings_row) != required_keys:
            issues.append({"record": "site_settings", "issue": "settings keys do not match the approved source fields", "source": settings_row})
        elif any(not isinstance(value, str) for value in settings_row.values()) or not settings_row["name"].strip():
            issues.append({"record": "site_settings", "issue": "settings fields must be text, with a non-empty name", "source": settings_row})
    return issues


def _create_or_keep(model, lookup: dict, defaults: dict, counters: dict) -> object:
    existing = model.objects.filter(**lookup).first()
    if existing is not None:
        counters["kept_existing"] += 1
        return existing
    instance = model(**lookup, **defaults)
    instance.full_clean()
    instance.save()
    counters["created"] += 1
    return instance


class Command(BaseCommand):
    help = "Import the versioned Sinadia public/admin legacy content snapshot once, without overwriting existing records."

    def add_arguments(self, parser) -> None:
        parser.add_argument("--dry-run", action="store_true", help="Validate and summarize without writing records.")
        parser.add_argument("--report", help="Write a JSON result report inside the repository.")

    def handle(self, *args, **options):
        try:
            snapshot = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise CommandError(f"Cannot read the legacy snapshot: {exc}") from exc

        issues = validate_snapshot(snapshot)
        source = snapshot if isinstance(snapshot, dict) else {}
        event_rows = source.get("events", [])
        if not isinstance(event_rows, list):
            event_rows = []
        incomplete_events = [
            {"id": row.get("id"), "title": row.get("title", ""), "date_label": row.get("dateLabel", ""), "source_exact_date": row.get("date", "")}
            for row in event_rows
            if isinstance(row, dict) and not row.get("date")
        ]
        report = {
            "snapshot_version": source.get("schema_version"),
            "source_provenance": source.get("source_provenance", {}),
            "price_conversion": source.get("price_conversion"),
            "counts": {
                key: len(value) if isinstance(value, list) else 0
                for key, value in source.items()
                if key in EXPECTED_LISTS
            },
            "incomplete_events_retained_for_confirmation": incomplete_events,
            "issues": issues,
            "created": 0,
            "kept_existing": 0,
            "dry_run": bool(options["dry_run"]),
            "status": "validation_failed" if issues else "validated",
        }
        self._write_report(options.get("report"), report)
        if issues:
            self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2))
            raise CommandError(f"Snapshot validation failed with {len(issues)} issue(s); no database writes were attempted.")

        self._assert_safe_database()
        if options["dry_run"]:
            report["status"] = "dry_run"
            self._write_report(options.get("report"), report)
            self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2))
            return

        counters = {"created": 0, "kept_existing": 0}
        try:
            with transaction.atomic():
                acquire_catalog_consistency_lock()
                menu_categories = {}
                for row in snapshot["menu_categories"]:
                    menu_categories[row["id"]] = _create_or_keep(
                        MenuCategory,
                        {"legacy_id": row["id"]},
                        {"name": row["name"], "position": row["position"]},
                        counters,
                    )

                menu_items = {}
                for row in snapshot["menu_items"]:
                    menu_items[row["id"]] = _create_or_keep(
                        MenuItem,
                        {"legacy_id": row["id"]},
                        {
                            "category": menu_categories[row["category"]],
                            "name": row["name"],
                            "description": row.get("description") or "",
                            "price_toman": _legacy_price_toman(row["price"]),
                            "image": row.get("image") or "",
                            "is_available": bool(row.get("available", True)),
                            "position": int(row["sortOrder"]),
                        },
                        counters,
                    )

                for row in snapshot["homepage_favorites"]:
                    _create_or_keep(
                        HomepageFavorite,
                        {"group": row["group"], "item": menu_items[row["menu_item_id"]]},
                        {"position": int(row["position"])},
                        counters,
                    )

                event_categories = {}
                for position, row in enumerate(snapshot["event_categories"]):
                    event_categories[row["id"]] = _create_or_keep(
                        EventCategory,
                        {"legacy_id": row["id"]},
                        {"name": row["name"], "position": position},
                        counters,
                    )

                for row in snapshot["events"]:
                    exact_date = row.get("date", "")
                    start_on = parse_jalali_date(exact_date) if exact_date else None
                    # D04: Legacy events lacking confirmed calendar dates remain preserved
                    # for administrators but hidden from public listings.
                    target_status = (
                        EventSeries.Status.HIDDEN
                        if start_on is None
                        else _status(row["status"], EventSeries, "status")
                    )
                    series = _create_or_keep(
                        EventSeries,
                        {"legacy_id": row["id"]},
                        {"status": target_status},
                        counters,
                    )
                    if series.schedules.exists():
                        counters["kept_existing"] += 1
                        continue
                    source_time = row.get("time", "")
                    schedule_recurrence = (
                        EventSchedule.Recurrence.UNCONFIRMED
                        if start_on is None
                        else EventSchedule.Recurrence.ONCE
                    )
                    schedule = EventSchedule(
                        series=series,
                        category=event_categories[row["category"]],
                        revision=1,
                        title=row["title"],
                        description=row.get("description") or "",
                        start_on=start_on,
                        start_time=parse_local_time(source_time) if source_time else None,
                        end_on=None,
                        end_time=None,
                        source_date_label=row.get("dateLabel") or "",
                        source_exact_date_text=exact_date,
                        source_time_text=source_time,
                        image=row.get("image") or "",
                        alt=row.get("alt") or "",
                        recurrence=schedule_recurrence,
                        date_confirmation_required=start_on is None,
                        date_confirmation_reason=(
                            "Imported source has no exact Jalali date; owner confirmation is required."
                            if start_on is None
                            else ""
                        ),
                    )
                    schedule.full_clean()
                    schedule.save()
                    counters["created"] += 1

                for row in snapshot["gallery_collections"]:
                    _create_or_keep(
                        GalleryCollection,
                        {"legacy_id": row["id"]},
                        {
                            "name": row["name"],
                            "title": row["title"],
                            "audience": row["audience"],
                            "category_key": row["category"],
                            "description": row.get("description") or "",
                            "image": row.get("image") or "",
                            "alt": row.get("alt") or "",
                            "image_width": row.get("width"),
                            "image_height": row.get("height"),
                            "focal_position": row.get("position") or "50% 50%",
                            "status": _status(row["status"], GalleryCollection, "status"),
                            "position": int(row["sortOrder"]),
                        },
                        counters,
                    )

                collections = {collection.legacy_id: collection for collection in GalleryCollection.objects.all()}
                for row in snapshot["gallery_items"]:
                    _create_or_keep(
                        GalleryItem,
                        {"legacy_id": row["id"]},
                        {
                            "collection": collections[row["collection"]],
                            "name": row["name"],
                            "description": row.get("description") or "",
                            "image": row.get("image") or "",
                            "alt": row.get("alt") or "",
                            "status": row.get("status", GalleryItem.Status.DRAFT),
                            "position": int(row["sortOrder"]),
                        },
                        counters,
                    )

                for row in snapshot["editorial_blocks"]:
                    _create_or_keep(
                        EditorialBlock,
                        {"block_key": row["id"]},
                        {"legacy_id": row["id"], "title": row["title"], "text": row["text"]},
                        counters,
                    )

                _create_or_keep(
                    PublicSiteSettings,
                    {"singleton_key": "site"},
                    snapshot["site_settings"],
                    counters,
                )
        except (IntegrityError, KeyError, TypeError, ValueError, ValidationError) as exc:
            report["status"] = "rolled_back"
            report["issues"].append({"record": "import", "issue": str(exc), "error_type": type(exc).__name__})
            self._write_report(options.get("report"), report)
            raise CommandError(f"Import was rolled back; conflicting or invalid existing data: {exc}") from exc

        report.update(counters)
        report["status"] = "completed"
        self._write_report(options.get("report"), report)
        self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2))

    @staticmethod
    def _assert_safe_database() -> None:
        settings_module = os.environ.get("DJANGO_SETTINGS_MODULE", "")
        if settings_module not in {"config.settings.local", "config.settings.test"}:
            raise CommandError("Legacy import is allowed only with local or isolated test settings.")
        database = settings.DATABASES["default"]
        host = str(database.get("HOST", "")).lower().strip("[]")
        if host not in {"127.0.0.1", "localhost", "::1"}:
            raise CommandError("Legacy import requires a loopback database host; production/remote databases are refused.")
        if re.search(r"prod(?:uction)?", str(database.get("NAME", "")), re.IGNORECASE):
            raise CommandError("Legacy import refuses a production-named database.")

    @staticmethod
    def _write_report(report_path: str | None, report: dict) -> None:
        if not report_path:
            return
        target = (REPOSITORY_ROOT / report_path).resolve()
        evidence_dir = REPOSITORY_ROOT / "docs" / "verification"
        if not target.is_relative_to(evidence_dir) or target.suffix.lower() != ".json":
            raise CommandError("Import report must be a JSON file inside docs/verification; source files cannot be overwritten.")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
