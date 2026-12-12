from datetime import date

from django.db import IntegrityError, connection, transaction
from django.db.migrations.executor import MigrationExecutor
from django.test import TransactionTestCase


class CatalogMigrationTests(TransactionTestCase):
    """Exercise schema and data migrations on Django's disposable test PostgreSQL database."""

    def test_initial_forward_and_incremental_migration_preserve_existing_rows(self):
        target_02 = ("catalog", "0002_strict_prices_and_event_clock_constraints")
        target_03 = ("catalog", "0003_stabilize_constraints_normalization_and_visibility")
        executor = MigrationExecutor(connection)
        try:
            executor.migrate([("catalog", None)])
            self.assertNotIn("catalog_menuitem", connection.introspection.table_names())
            executor = MigrationExecutor(connection)
            executor.migrate([("catalog", "0001_initial")])
            apps = executor.loader.project_state([("catalog", "0001_initial")]).apps
            category = apps.get_model("catalog", "MenuCategory").objects.create(name="Preserved", position=0)
            item = apps.get_model("catalog", "MenuItem").objects.create(category=category, name="Exact Toman", price_toman=190000, position=0)
            item_pk = item.pk

            executor = MigrationExecutor(connection)
            executor.migrate([target_02])
            apps = executor.loader.project_state([target_02]).apps
            self.assertEqual(apps.get_model("catalog", "MenuItem").objects.get(pk=item_pk).price_toman, 190000)
            persian_menu_cat = apps.get_model("catalog", "MenuCategory").objects.create(name="چاي سبز", position=1)
            event_cat = apps.get_model("catalog", "EventCategory").objects.create(name="ایونت های هنری", position=0)
            legacy_series = apps.get_model("catalog", "EventSeries").objects.create(legacy_id="program-reading", status="published")
            legacy_schedule = apps.get_model("catalog", "EventSchedule").objects.create(
                series=legacy_series,
                category=event_cat,
                title="نمایشنامه خوانی",
                start_on=None,
                recurrence="once",
                source_date_label="۲۷ آبان",
                date_confirmation_required=True,
                date_confirmation_reason="No year",
            )
            bad_series = apps.get_model("catalog", "EventSeries").objects.create()
            with transaction.atomic(), self.assertRaises(IntegrityError):
                apps.get_model("catalog", "EventSchedule").objects.create(series=bad_series, category=event_cat, title="Invalid", start_on=date(2026, 12, 3), recurrence="weekly", weekday=None)

            executor = MigrationExecutor(connection)
            executor.migrate([target_03])
            apps = executor.loader.project_state([target_03]).apps
            upgraded_menu_cat = apps.get_model("catalog", "MenuCategory").objects.get(pk=persian_menu_cat.pk)
            self.assertEqual(upgraded_menu_cat.normalized_name, "چای سبز")
            upgraded_series = apps.get_model("catalog", "EventSeries").objects.get(pk=legacy_series.pk)
            upgraded_schedule = apps.get_model("catalog", "EventSchedule").objects.get(pk=legacy_schedule.pk)
            self.assertEqual(upgraded_series.status, "hidden")
            self.assertEqual(upgraded_schedule.recurrence, "unconfirmed")

            # Verify reverse 0003 -> 0002 restores pre-stabilization constraint shape cleanly.
            executor = MigrationExecutor(connection)
            executor.migrate([target_02])
            apps = executor.loader.project_state([target_02]).apps
            self.assertEqual(apps.get_model("catalog", "MenuItem").objects.get(pk=item_pk).price_toman, 190000)
        finally:
            # Restore latest schema even if an assertion fails, so other tests
            # never inherit the temporary migration state.
            executor = MigrationExecutor(connection)
            executor.migrate(executor.loader.graph.leaf_nodes())
