"""Legacy import regressions against the actual versioned source snapshot."""

import copy
import hashlib
import io
import json
import os
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase, TestCase

from apps.catalog.calendar import parse_local_time
from apps.catalog.management.commands import import_legacy_content as importer
from apps.catalog.models import (
    EditorialBlock,
    EventCategory,
    EventOccurrenceException,
    EventSchedule,
    EventSeries,
    GalleryCollection,
    GalleryItem,
    HomepageFavorite,
    MenuCategory,
    MenuItem,
    PublicSiteSettings,
)


def snapshot():
    return json.loads(importer.SNAPSHOT_PATH.read_text(encoding="utf-8"))


def run_import(**options):
    output = io.StringIO()
    call_command("import_legacy_content", stdout=output, **options)
    return json.loads(output.getvalue())


class SnapshotTests(SimpleTestCase):
    def test_actual_snapshot_validates_and_source_digests_match(self):
        data = snapshot()
        self.assertEqual(importer.validate_snapshot(data), [])
        for relative_path, expected in data["source_provenance"].items():
            with self.subTest(path=relative_path):
                actual = importer.canonical_source_file_sha256(importer.REPOSITORY_ROOT / relative_path)
                self.assertEqual(actual, expected)

    def test_canonical_source_sha256_normalizes_crlf_and_lf_identically(self):
        lf_bytes = b'{\n  "title": "\xd8\xb3\xdb\x8c\xd9\x86\xd8\xa7\xd8\xaf\xdb\x8c\xd8\xa7",\n  "price": 190\n}\n'
        crlf_bytes = lf_bytes.replace(b"\n", b"\r\n")
        self.assertEqual(
            importer.canonical_source_sha256(lf_bytes),
            importer.canonical_source_sha256(crlf_bytes),
        )
        self.assertEqual(
            importer.canonical_source_sha256(lf_bytes.decode("utf-8")),
            importer.canonical_source_sha256(crlf_bytes.decode("utf-8")),
        )
        self.assertEqual(
            importer.canonical_source_sha256(crlf_bytes),
            hashlib.sha256(lf_bytes).hexdigest(),
        )

    def test_canonical_source_sha256_detects_real_content_changes(self):
        original = b'export const price = 190;\n'
        modified = b'export const price = 195;\n'
        self.assertNotEqual(
            importer.canonical_source_sha256(original),
            importer.canonical_source_sha256(modified),
        )

    def test_snapshot_source_validation_detects_genuinely_modified_source(self):
        data = snapshot()
        relative_path, expected = next(iter(data["source_provenance"].items()))
        real_bytes = (importer.REPOSITORY_ROOT / relative_path).read_bytes()
        with tempfile.TemporaryDirectory() as tmpdir:
            tampered_path = Path(tmpdir) / "tampered.source"
            tampered_path.write_bytes(real_bytes + b"\n// tampered\n")
            self.assertNotEqual(
                importer.canonical_source_file_sha256(tampered_path),
                expected,
            )

    def test_source_digit_parser_preserves_exact_values_without_scaling_or_rounding(self):
        for value, expected in (("۱۹۰", 190), ("١٩٠", 190), ("۱۹۰٬۰۰۰", 190000), ("190,000", 190000), (0, 0)):
            with self.subTest(value=value):
                self.assertEqual(importer._price_toman(value), expected)
        for value in (-1, "-۱", "1.5", 1.5, True, False, None, [], "۱۹۰ تومان", "1,2", "1 23", "", 2**63):
            with self.subTest(value=value), self.assertRaises(ValueError):
                importer._price_toman(value)

    def test_legacy_conversion_applies_approved_thousands_only_at_import_boundary(self):
        for value, expected in (("۱۹۰", 190000), ("١٩٠", 190000), (190, 190000), ("۱۹۵", 195000), (0, 0)):
            with self.subTest(value=value):
                self.assertEqual(importer._legacy_price_toman(value), expected)
        maximum_source = (2**63 - 1) // 1000
        self.assertEqual(importer._legacy_price_toman(maximum_source), maximum_source * 1000)
        for value in (maximum_source + 1, -1, 1.5, True, None, "190.5"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                importer._legacy_price_toman(value)

    def test_legacy_conversion_metadata_and_converted_overflow_are_validated(self):
        for metadata in (None, {**importer.LEGACY_PRICE_CONVERSION, "multiplier": 10}):
            data = snapshot()
            data["price_conversion"] = metadata
            with self.subTest(metadata=metadata):
                self.assertTrue(any(issue["record"] == "price_conversion" for issue in importer.validate_snapshot(data)))
        data = snapshot()
        data["menu_items"][0]["price"] = (2**63 - 1) // 1000 + 1
        self.assertTrue(any("converted legacy price exceeds" in issue["issue"] for issue in importer.validate_snapshot(data)))

    def test_invalid_source_shapes_are_reported_with_original_data(self):
        for data in (None, [], "invalid", {**snapshot(), "events": None}, {**snapshot(), "menu_items": {}}):
            with self.subTest(value=data):
                self.assertTrue(importer.validate_snapshot(data))

    def test_invalid_records_duplicates_references_ordering_and_flags_are_reported(self):
        cases = []
        data = snapshot()
        data["menu_items"][0]["price"] = "-۹"
        cases.append(data)
        data = snapshot()
        data["menu_items"][0]["available"] = "false"
        cases.append(data)
        data = snapshot()
        data["menu_items"][0]["category"] = "absent"
        cases.append(data)
        data = snapshot()
        data["menu_items"][0]["name"] = ""
        cases.append(data)
        data = snapshot()
        data["menu_items"][0]["id"] = data["menu_items"][1]["id"]
        cases.append(data)
        data = snapshot()
        data["menu_categories"][1]["name"] = data["menu_categories"][0]["name"].replace("ی", "ي")
        cases.append(data)
        cases.append(data)
        data = snapshot()
        data["menu_items"][0]["sortOrder"] = data["menu_items"][1]["sortOrder"]
        cases.append(data)
        data = snapshot()
        data["events"][0]["date"] = "۱۴۰۲/۱۲/۳۰"
        cases.append(data)
        data = snapshot()
        data["events"][0]["time"] = "۲۵:۰۰"
        cases.append(data)
        data = snapshot()
        data["events"][0].pop("id")
        cases.append(data)
        data = snapshot()
        data["homepage_favorites"].append(copy.deepcopy(data["homepage_favorites"][0]))
        cases.append(data)
        data = snapshot()
        data["site_settings"]["phone"] = None
        cases.append(data)
        for data in cases:
            with self.subTest(data=data):
                issues = importer.validate_snapshot(data)
                self.assertTrue(issues)
                self.assertTrue(all("source" in issue for issue in issues))

    def test_gallery_children_require_stable_unique_ids(self):
        child = {"id": "child-1", "collection": "women-necklaces", "name": "Original child", "sortOrder": 0}
        data = snapshot()
        data["gallery_items"] = [child, {**child, "sortOrder": 1}]
        self.assertTrue(any("duplicate source id" in issue["issue"] for issue in importer.validate_snapshot(data)))
        del child["id"]
        data["gallery_items"] = [child]
        self.assertTrue(any("stable source id" in issue["issue"] for issue in importer.validate_snapshot(data)))

    def test_dry_run_has_no_database_access_and_reports_all_incomplete_events(self):
        report = run_import(dry_run=True)
        self.assertEqual(report["status"], "dry_run")
        self.assertEqual(report["created"], 0)
        self.assertEqual(len(report["incomplete_events_retained_for_confirmation"]), 4)
        self.assertTrue(all(row["source_exact_date"] == "" for row in report["incomplete_events_retained_for_confirmation"]))

    def test_wrong_database_settings_module_is_refused(self):
        with patch.dict(os.environ, {"DJANGO_SETTINGS_MODULE": "config.settings.production"}):
            with self.assertRaisesMessage(CommandError, "only with local or isolated test"):
                run_import()

    def test_remote_and_production_named_databases_are_refused(self):
        for database in ({"HOST": "remote.example", "NAME": "test"}, {"HOST": "127.0.0.1", "NAME": "sinadia_production"}):
            with patch.object(importer.settings, "DATABASES", {"default": database}):
                with self.assertRaises(CommandError):
                    importer.Command._assert_safe_database()

    def test_report_cannot_overwrite_source_or_escape_evidence_directory(self):
        for destination in ("backend/apps/catalog/models.py", "../outside.json", "docs/verification/test.md"):
            with self.subTest(destination=destination), self.assertRaises(CommandError):
                importer.Command._write_report(destination, {})

    def test_malformed_snapshot_command_reports_validation_instead_of_crashing(self):
        with tempfile.TemporaryDirectory(prefix="sinadia-import-input-") as directory:
            source = Path(directory) / "invalid.json"
            for value in ([], None, {**snapshot(), "events": None}):
                source.write_text(json.dumps(value), encoding="utf-8")
                with patch.object(importer, "SNAPSHOT_PATH", source):
                    with self.assertRaisesMessage(CommandError, "Snapshot validation failed"):
                        run_import()


class LegacyImportTests(TestCase):
    def assert_counts(self):
        expected = {
            MenuCategory: 9, MenuItem: 54, HomepageFavorite: 14, EventCategory: 3,
            EventSeries: 4, EventSchedule: 4, EventOccurrenceException: 0,
            GalleryCollection: 7, GalleryItem: 0, EditorialBlock: 6, PublicSiteSettings: 1,
        }
        for model, count in expected.items():
            self.assertEqual(model.objects.count(), count, model.__name__)

    def test_first_and_repeated_import_have_exact_counts_and_no_duplicates(self):
        first = run_import()
        self.assertEqual(first["status"], "completed")
        self.assertEqual(first["created"], 102)
        self.assertEqual(first["kept_existing"], 0)
        self.assert_counts()
        first_ids = list(MenuItem.objects.values_list("legacy_id", "pk"))
        second = run_import()
        self.assertEqual(second["created"], 0)
        self.assertEqual(second["kept_existing"], 102)
        self.assertEqual(second["issues"], [])
        self.assert_counts()
        self.assertEqual(list(MenuItem.objects.values_list("legacy_id", "pk")), first_ids)

    def test_every_imported_content_field_relationship_and_price_matches_source(self):
        run_import()
        data = snapshot()
        self.assertEqual(list(MenuCategory.objects.values_list("legacy_id", flat=True)), [row["id"] for row in data["menu_categories"]])
        for row in data["menu_items"]:
            item = MenuItem.objects.select_related("category").get(legacy_id=row["id"])
            self.assertEqual(item.category.legacy_id, row["category"])
            self.assertEqual(item.name, row["name"])
            self.assertEqual(item.description, row["description"])
            self.assertEqual(item.image, row["image"])
            self.assertEqual(item.price_toman, importer._price_toman(row["price"]) * 1000)
            self.assertEqual(item.position, row["sortOrder"])
            self.assertEqual(item.is_available, row["available"])
        self.assertEqual(MenuItem.objects.get(legacy_id="coffee-0").price_toman, 190000)
        for row in data["homepage_favorites"]:
            self.assertTrue(HomepageFavorite.objects.filter(group=row["group"], position=row["position"], item__legacy_id=row["menu_item_id"]).exists())
        for row in data["gallery_collections"]:
            collection = GalleryCollection.objects.get(legacy_id=row["id"])
            for source_key, field in (("name", "name"), ("title", "title"), ("description", "description"), ("image", "image"), ("alt", "alt"), ("category", "category_key"), ("audience", "audience"), ("width", "image_width"), ("height", "image_height"), ("position", "focal_position"), ("sortOrder", "position"), ("status", "status")):
                self.assertEqual(getattr(collection, field), row[source_key])
        for row in data["editorial_blocks"]:
            block = EditorialBlock.objects.get(block_key=row["id"])
            self.assertEqual((block.title, block.text), (row["title"], row["text"]))
        site = PublicSiteSettings.objects.get(singleton_key="site")
        self.assertEqual({field: getattr(site, field) for field in data["site_settings"]}, data["site_settings"])

    def test_undated_events_keep_labels_and_times_without_inventing_a_year(self):
        from datetime import date

        run_import()
        self.assertEqual(EventSeries.objects.administrative().count(), 4)
        self.assertEqual(EventSeries.objects.public().count(), 0)
        for row in snapshot()["events"]:
            event = EventSchedule.objects.select_related("series", "category").get(series__legacy_id=row["id"])
            self.assertIsNone(event.start_on)
            self.assertIsNone(event.end_on)
            self.assertIsNone(event.end_time)
            self.assertTrue(event.date_confirmation_required)
            self.assertTrue(event.date_confirmation_reason)
            self.assertEqual(event.source_date_label, row["dateLabel"])
            self.assertEqual(event.source_exact_date_text, "")
            self.assertEqual(event.source_time_text, row["time"])
            self.assertEqual(event.start_time, parse_local_time(row["time"]))
            self.assertEqual(event.category.legacy_id, row["category"])
            self.assertEqual(event.series.status, EventSeries.Status.HIDDEN)
            self.assertEqual(event.recurrence, EventSchedule.Recurrence.UNCONFIRMED)
            self.assertFalse(event.is_confirmed_schedule)
            self.assertFalse(event.series.is_publicly_visible)
            self.assertEqual((event.title, event.description, event.image, event.alt), (row["title"], row["description"], row["image"], row["alt"]))

        # Eligible confirmed published events remain visible publicly while the 4 legacy records stay hidden.
        confirmed = EventSeries.objects.create(status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=confirmed,
            category=EventCategory.objects.first(),
            title="Confirmed upcoming event",
            start_on=date(2026, 12, 20),
            recurrence=EventSchedule.Recurrence.ONCE,
        )
        self.assertEqual(list(EventSeries.objects.public()), [confirmed])
        self.assertEqual(EventSeries.objects.administrative().count(), 5)

    def test_reimport_preserves_owner_edits_and_unrelated_records(self):
        run_import()
        item = MenuItem.objects.get(legacy_id="coffee-0")
        item.name, item.price_toman = "Owner correction", 190000
        item.save()
        event = EventSchedule.objects.get(series__legacy_id="program-reading")
        event.title = "Owner event correction"
        event.save()
        extra = MenuCategory.objects.create(name="Owner-only category", position=90)
        run_import()
        item.refresh_from_db()
        event.refresh_from_db()
        self.assertEqual((item.name, item.price_toman), ("Owner correction", 190000))
        self.assertEqual(event.title, "Owner event correction")
        self.assertTrue(MenuCategory.objects.filter(pk=extra.pk).exists())

    def test_mid_import_conflict_rolls_back_all_new_records(self):
        category = MenuCategory.objects.create(name="Existing owner data", position=90)
        MenuItem.objects.create(category=category, name="Existing position", position=10, price_toman=25)
        with self.assertRaisesMessage(CommandError, "Import was rolled back"):
            run_import()
        self.assertEqual(MenuCategory.objects.count(), 1)
        self.assertEqual(MenuItem.objects.count(), 1)
        self.assertEqual(EventSeries.objects.count(), 0)
        self.assertEqual(GalleryCollection.objects.count(), 0)

    def test_invalid_snapshot_does_not_write_any_database_records(self):
        data = snapshot()
        data["menu_items"][1]["price"] = "-1"
        with tempfile.TemporaryDirectory(prefix="sinadia-import-input-") as directory:
            source = Path(directory) / "invalid.json"
            source.write_text(json.dumps(data), encoding="utf-8")
            with patch.object(importer, "SNAPSHOT_PATH", source):
                with self.assertRaisesMessage(CommandError, "no database writes"):
                    run_import()
        self.assertEqual(MenuCategory.objects.count(), 0)
        self.assertEqual(MenuItem.objects.count(), 0)

    def test_complete_jalali_source_date_converts_without_inventing_optional_time(self):
        data = snapshot()
        data["events"][0]["date"] = "۱۴۰۵/۰۱/۰۱"
        data["events"][0]["time"] = ""
        with tempfile.TemporaryDirectory(prefix="sinadia-import-input-") as directory:
            source = Path(directory) / "dated.json"
            source.write_text(json.dumps(data), encoding="utf-8")
            with patch.object(importer, "SNAPSHOT_PATH", source):
                run_import()
        event = EventSchedule.objects.get(series__legacy_id=data["events"][0]["id"])
        self.assertEqual(event.start_on.isoformat(), "2026-03-21")
        self.assertIsNone(event.start_time)
        self.assertFalse(event.date_confirmation_required)
        self.assertEqual(event.source_exact_date_text, "۱۴۰۵/۰۱/۰۱")

    def test_rollback_report_does_not_claim_partial_records_were_committed(self):
        category = MenuCategory.objects.create(name="Existing owner data", position=90)
        MenuItem.objects.create(category=category, name="Existing position", position=10, price_toman=25)
        with patch.object(importer.Command, "_write_report") as write_report:
            with self.assertRaises(CommandError):
                run_import(report="docs/verification/pr02/rollback-test.json")
        report = write_report.call_args.args[1]
        self.assertEqual(report["status"], "rolled_back")
        self.assertEqual(report["created"], 0)
        self.assertTrue(report["issues"])
        self.assertEqual(MenuCategory.objects.count(), 1)
