"""Safe one-time correction of unchanged pre-approval legacy prices."""

import io
import json
import os
import tempfile
from pathlib import Path
from unittest.mock import patch

from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from apps.catalog.management.commands import import_legacy_content as importer
from apps.catalog.models import MenuCategory, MenuItem
from apps.catalog.tests.test_import import run_import, snapshot


def run_correction(**options):
    output = io.StringIO()
    call_command("convert_legacy_prices", stdout=output, **options)
    return json.loads(output.getvalue())


class LegacyPriceCorrectionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        run_import()
        cls.original_prices = {}
        for row in snapshot()["menu_items"]:
            amount = importer._price_toman(row["price"])
            cls.original_prices[row["id"]] = amount
            MenuItem.objects.filter(legacy_id=row["id"]).update(price_toman=amount)

    def prices(self):
        return dict(MenuItem.objects.values_list("legacy_id", "price_toman"))

    def test_default_inspection_lists_correction_without_changing_any_prices(self):
        report = run_correction()
        self.assertEqual(report["status"], "dry_run")
        self.assertFalse(report["apply"])
        self.assertEqual(report["converted"], 0)
        self.assertEqual(len(report["planned"]), 54)
        self.assertIn({"id": "coffee-0", "from_toman": 190, "to_toman": 190000}, report["planned"])
        self.assertEqual(report["price_conversion"], importer.LEGACY_PRICE_CONVERSION)
        self.assertEqual(self.prices(), self.original_prices)

    def test_apply_converts_every_source_price_once_and_repeat_is_a_noop(self):
        report = run_correction(apply=True)
        self.assertEqual(report["status"], "completed")
        self.assertEqual(report["converted"], 54)
        self.assertEqual(self.prices(), {key: amount * 1000 for key, amount in self.original_prices.items()})
        self.assertEqual(MenuItem.objects.get(legacy_id="coffee-0").price_toman, 190000)
        second = run_correction(apply=True)
        self.assertEqual(second["converted"], 0)
        self.assertEqual(second["already_full_amount"], 54)
        self.assertEqual(second["planned"], [])
        run_import()
        self.assertEqual(self.prices(), {key: amount * 1000 for key, amount in self.original_prices.items()})

    def test_existing_full_amount_owner_content_and_unrelated_rows_are_untouched(self):
        full = MenuItem.objects.get(legacy_id="coffee-0")
        full.price_toman, full.name = 190000, "Owner-approved full amount"
        full.save()
        category = MenuCategory.objects.create(name="Owner-only category", position=100)
        unrelated = MenuItem.objects.create(category=category, name="New full amount", price_toman=190000, position=100)
        report = run_correction(apply=True)
        self.assertEqual(report["converted"], 53)
        self.assertEqual(report["already_full_amount"], 1)
        full.refresh_from_db()
        unrelated.refresh_from_db()
        self.assertEqual((full.price_toman, full.name), (190000, "Owner-approved full amount"))
        self.assertEqual(unrelated.price_toman, 190000)

    def test_edited_price_conflict_preserves_every_row_atomically(self):
        MenuItem.objects.filter(legacy_id="coffee-2").update(price_toman=999000)
        before = self.prices()
        with patch.object(importer.Command, "_write_report") as write_report:
            with self.assertRaisesMessage(CommandError, "conflicts; no prices were changed"):
                run_correction(apply=True)
        report = write_report.call_args.args[1]
        self.assertEqual(report["status"], "conflict_no_changes")
        self.assertEqual(report["converted"], 0)
        self.assertTrue(any(issue["id"] == "coffee-2" for issue in report["issues"]))
        self.assertEqual(self.prices(), before)

    def test_edited_raw_content_is_not_assumed_to_be_an_unchanged_import(self):
        MenuItem.objects.filter(legacy_id="coffee-2").update(description="Owner edited this item")
        with self.assertRaisesMessage(CommandError, "conflicts"):
            run_correction(apply=True)
        self.assertEqual(self.prices(), self.original_prices)
        self.assertEqual(MenuItem.objects.get(legacy_id="coffee-2").description, "Owner edited this item")

    def test_missing_source_identity_aborts_all_corrections_without_deleting_data(self):
        item = MenuItem.objects.get(legacy_id="coffee-2")
        item.legacy_id = None
        item.save()
        before = self.prices()
        with self.assertRaisesMessage(CommandError, "conflicts"):
            run_correction(apply=True)
        self.assertEqual(self.prices(), before)
        self.assertEqual(MenuItem.objects.count(), 54)

    def test_second_save_failure_rolls_back_first_save_and_reports_zero_converted(self):
        original_save = MenuItem.save
        saves = []

        def fail_second_save(item, *args, **kwargs):
            saves.append(item.legacy_id)
            if len(saves) == 2:
                raise RuntimeError("Internal diagnostic must not leak into the report")
            return original_save(item, *args, **kwargs)

        with patch.object(MenuItem, "save", fail_second_save), patch.object(importer.Command, "_write_report") as write_report:
            with self.assertRaisesMessage(CommandError, "rolled back; no prices were changed"):
                run_correction(apply=True)
        self.assertEqual(len(saves), 2)
        report = write_report.call_args.args[1]
        self.assertEqual(report["status"], "rolled_back")
        self.assertEqual(report["converted"], 0)
        self.assertEqual(report["issues"][-1]["error_type"], "RuntimeError")
        self.assertNotIn("Internal diagnostic", json.dumps(report))
        self.assertEqual(self.prices(), self.original_prices)

    def test_validation_failure_is_reported_as_rolled_back(self):
        with patch.object(MenuItem, "full_clean", side_effect=ValidationError("Invalid existing row")), patch.object(importer.Command, "_write_report") as write_report:
            with self.assertRaisesMessage(CommandError, "rolled back"):
                run_correction(apply=True)
        self.assertEqual(write_report.call_args.args[1]["status"], "rolled_back")
        self.assertEqual(write_report.call_args.args[1]["converted"], 0)
        self.assertEqual(self.prices(), self.original_prices)

    def test_overflowing_snapshot_is_refused_before_database_changes(self):
        data = snapshot()
        data["menu_items"][0]["price"] = (2**63 - 1) // 1000 + 1
        with tempfile.TemporaryDirectory(prefix="sinadia-price-input-") as directory:
            source = Path(directory) / "overflow.json"
            source.write_text(json.dumps(data), encoding="utf-8")
            with patch.object(importer, "SNAPSHOT_PATH", source):
                with self.assertRaisesMessage(CommandError, "Snapshot validation failed"):
                    run_correction(apply=True)
        self.assertEqual(self.prices(), self.original_prices)

    def test_unsafe_database_and_report_destination_are_refused_before_writes(self):
        with patch.dict(os.environ, {"DJANGO_SETTINGS_MODULE": "config.settings.production"}):
            with self.assertRaisesMessage(CommandError, "only with local or isolated test"):
                run_correction(apply=True)
        with self.assertRaisesMessage(CommandError, "source files cannot be overwritten"):
            run_correction(apply=True, report="backend/apps/catalog/models.py")
        self.assertEqual(self.prices(), self.original_prices)
