"""Explicit, guarded correction of the pre-approval unscaled legacy import."""

import json

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.catalog.management.commands import import_legacy_content as importer
from apps.catalog.locks import acquire_catalog_consistency_lock
from apps.catalog.models import MenuItem


class Command(BaseCommand):
    help = (
        "Inspect the owner-approved legacy price correction; use --apply to "
        "convert only unchanged pre-approval source prices, never existing full amounts."
    )

    def add_arguments(self, parser):
        parser.add_argument("--apply", action="store_true", help="Apply the reviewed correction atomically; otherwise inspect only.")
        parser.add_argument("--report", help="Repository-relative JSON report under docs/verification/.")

    def handle(self, *args, **options):
        importer.Command._assert_safe_database()
        try:
            snapshot = json.loads(importer.SNAPSHOT_PATH.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as exc:
            raise CommandError(f"Cannot read the legacy snapshot: {exc}") from exc
        issues = importer.validate_snapshot(snapshot)
        report = {
            "operation": "correct_pre_approval_legacy_prices",
            "price_conversion": importer.LEGACY_PRICE_CONVERSION,
            "apply": bool(options["apply"]),
            "status": "validation_failed" if issues else "inspecting",
            "converted": 0,
            "already_full_amount": 0,
            "planned": [],
            "issues": issues,
        }
        # Check report destination before any database mutation.
        importer.Command._write_report(options.get("report"), report)
        if issues:
            self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2))
            raise CommandError("Snapshot validation failed; no legacy prices were changed.")

        try:
            with transaction.atomic():
                acquire_catalog_consistency_lock()
                items = {
                    item.legacy_id: item
                    for item in MenuItem.objects.select_for_update().select_related("category").filter(
                        legacy_id__in=[row["id"] for row in snapshot["menu_items"]]
                    )
                }
                for row in snapshot["menu_items"]:
                    item = items.get(row["id"])
                    old_amount = importer._price_toman(row["price"])
                    full_amount = importer._legacy_price_toman(row["price"])
                    if item is None:
                        report["issues"].append({"id": row["id"], "issue": "source-identified imported item is missing"})
                        continue
                    if item.price_toman == full_amount:
                        report["already_full_amount"] += 1
                        continue
                    unchanged_source = (
                        item.price_toman == old_amount
                        and item.category.legacy_id == row["category"]
                        and item.name == row["name"]
                        and item.description == (row.get("description") or "")
                        and item.image == (row.get("image") or "")
                        and item.is_available == row.get("available", True)
                        and item.position == row["sortOrder"]
                    )
                    if not unchanged_source:
                        report["issues"].append({
                            "id": row["id"],
                            "issue": "existing value or content differs from the unchanged pre-approval import; preserved for manual resolution",
                            "existing_toman": item.price_toman,
                            "expected_pre_approval_toman": old_amount,
                            "approved_full_toman": full_amount,
                        })
                        continue
                    report["planned"].append({"id": row["id"], "from_toman": old_amount, "to_toman": full_amount})

                if report["issues"]:
                    report["status"] = "conflict_no_changes"
                elif options["apply"]:
                    for correction in report["planned"]:
                        item = items[correction["id"]]
                        item.price_toman = correction["to_toman"]
                        item.full_clean()
                        item.save(update_fields=("price_toman",))
                    report["converted"] = len(report["planned"])
                    report["status"] = "completed"
                else:
                    report["status"] = "dry_run"
        except Exception as exc:
            # Catch outside atomic so even an unexpected second-row failure rolls
            # back prior saves before a failure report can claim committed changes.
            report["status"] = "rolled_back"
            report["converted"] = 0
            report["issues"].append({
                "record": "price_correction",
                "issue": "Price correction failed; all attempted changes were rolled back.",
                "error_type": type(exc).__name__,
            })
            importer.Command._write_report(options.get("report"), report)
            self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2))
            raise CommandError("Legacy price correction was rolled back; no prices were changed.") from exc

        importer.Command._write_report(options.get("report"), report)
        self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2))
        if report["issues"]:
            raise CommandError("Legacy price correction found conflicts; no prices were changed.")
