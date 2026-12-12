from datetime import date, time, timezone
from decimal import Decimal

from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.db.models.deletion import ProtectedError
from django.test import TestCase, TransactionTestCase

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
from apps.catalog.normalization import normalize_category_name


class CatalogModelTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.menu_category = MenuCategory.objects.create(name="Coffee", position=0, legacy_id="coffee")
        cls.event_category = EventCategory.objects.create(name="Music", position=0)
        cls.series = EventSeries.objects.create()

    def item(self, **values):
        return MenuItem(category=self.menu_category, name="Espresso", price_toman=190000, position=0, **values)

    def schedule(self, **values):
        defaults = dict(series=self.series, category=self.event_category, title="Music", start_on=date(2026, 12, 3))
        defaults.update(values)
        return EventSchedule(**defaults)

    def test_price_is_exact_toman_and_zero_is_retained(self):
        for position, amount in enumerate((190000, 0, 9223372036854775807)):
            item = MenuItem(category=self.menu_category, name="Coffee", price_toman=amount, position=position)
            item.full_clean()
            item.save()
            item.refresh_from_db()
            self.assertEqual(item.price_toman, amount)
            self.assertIs(type(item.price_toman), int)

    def test_price_rejects_fractional_non_numeric_boolean_and_negative_values(self):
        for amount in (-1, 1.1, 1.0, Decimal("1.1"), Decimal("1"), True, False, "1.5", "۱۹۰٬۰۰۰", "190,000", "NaN", None):
            with self.subTest(amount=amount), self.assertRaises(ValidationError):
                item = self.item()
                item.price_toman = amount
                item.full_clean()

    def test_price_save_and_update_cannot_bypass_exact_integer_validation(self):
        item = self.item()
        item.save()
        with self.assertRaises(ValidationError), transaction.atomic():
            MenuItem.objects.filter(pk=item.pk).update(price_toman=190.5)
        item.price_toman = Decimal("5.5")
        with self.assertRaises(ValidationError), transaction.atomic():
            item.save()
        with transaction.atomic(), self.assertRaises(IntegrityError):
            MenuItem.objects.filter(pk=item.pk).update(price_toman=-1)
        item.refresh_from_db()
        self.assertEqual(item.price_toman, 190000)

    def test_required_name_category_price_position_and_unique_identifiers(self):
        with self.assertRaises(ValidationError):
            MenuItem().full_clean()
        self.item(legacy_id="coffee-1").save()
        with self.assertRaises(ValidationError):
            MenuCategory(name="Another", legacy_id="coffee", position=1).full_clean()
        with self.assertRaises(ValidationError):
            MenuItem(category=self.menu_category, name="Other", price_toman=1, position=1, legacy_id="coffee-1").full_clean()

    def test_menu_order_and_protected_favorite_relationships(self):
        second = MenuItem.objects.create(category=self.menu_category, name="Second", price_toman=1, position=2)
        first = self.item()
        first.save()
        self.assertEqual(list(self.menu_category.items.all()), [first, second])
        HomepageFavorite.objects.create(group="coffee", item=first, position=0)
        with self.assertRaises(ProtectedError):
            first.delete()
        with self.assertRaises(ProtectedError):
            self.menu_category.delete()
        with self.assertRaises(ValidationError):
            HomepageFavorite(group="coffee", item=second, position=0).full_clean()
        with self.assertRaises(ValidationError):
            HomepageFavorite(group="coffee", item=first, position=1).full_clean()

    def test_event_start_required_but_no_time_and_multi_day_are_valid(self):
        with self.assertRaises(ValidationError):
            self.schedule(start_on=None).full_clean()
        for end_on in (None, date(2026, 12, 3), date(2026, 12, 5)):
            with self.subTest(end_on=end_on):
                schedule = self.schedule(end_on=end_on)
                schedule.full_clean()
                self.assertIsNone(schedule.start_time)
                self.assertIsNone(schedule.end_time)
        with self.assertRaises(ValidationError):
            self.schedule(end_on=date(2026, 12, 2)).full_clean()
        for values in ({"start_on": "invalid"}, {"start_time": "invalid"}, {"weekday": "invalid", "recurrence": "weekly"}):
            with self.subTest(values=values), self.assertRaises(ValidationError):
                self.schedule(**values).full_clean()

    def test_undated_legacy_records_preserve_evidence_without_inventing_year(self):
        self.series.legacy_id = "legacy-event-with-yearless-label"
        self.series.status = EventSeries.Status.HIDDEN
        self.series.save(update_fields=("legacy_id", "status"))
        schedule = self.schedule(
            start_on=None,
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            source_date_label="پنجشنبه ۸ اسفند",
            date_confirmation_required=True,
            date_confirmation_reason="No year in source",
        )
        schedule.full_clean()
        schedule.save()
        schedule.refresh_from_db()
        self.assertIsNone(schedule.start_on)
        self.assertEqual(schedule.recurrence, EventSchedule.Recurrence.UNCONFIRMED)
        self.assertFalse(schedule.is_confirmed_schedule)
        self.assertEqual(schedule.source_date_label, "پنجشنبه ۸ اسفند")
        # Confirmed one-time or weekly schedules must reject missing start dates.
        for wrong_recurrence in (EventSchedule.Recurrence.ONCE, EventSchedule.Recurrence.WEEKLY):
            with self.subTest(recurrence=wrong_recurrence), self.assertRaises(ValidationError):
                self.schedule(
                    start_on=None,
                    recurrence=wrong_recurrence,
                    source_date_label="پنجشنبه ۸ اسفند",
                    date_confirmation_required=True,
                    date_confirmation_reason="No year in source",
                ).full_clean()
        # A dated schedule cannot stay marked unconfirmed or be published without confirmation.
        with self.assertRaises(ValidationError):
            self.schedule(recurrence=EventSchedule.Recurrence.UNCONFIRMED).full_clean()
        with self.assertRaises(ValidationError):
            self.schedule(
                start_on=None,
                recurrence=EventSchedule.Recurrence.UNCONFIRMED,
                source_date_label="پنجشنبه ۸ اسفند",
                date_confirmation_required=True,
                date_confirmation_reason=" ",
            ).full_clean()
        with self.assertRaises(ValidationError):
            self.schedule(date_confirmation_required=True, date_confirmation_reason="Ambiguous").full_clean()

    def test_new_undated_event_cannot_claim_legacy_allowance_without_source_provenance(self):
        unresolved = dict(
            start_on=None,
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            date_confirmation_required=True,
            date_confirmation_reason="Owner has not chosen a date",
        )
        for source_label in ("", "پنجشنبه ۸ اسفند"):
            with self.subTest(source_label=source_label), self.assertRaises(ValidationError):
                self.schedule(source_date_label=source_label, **unresolved).full_clean()
        self.series.legacy_id = "legacy-event-id"
        self.series.status = EventSeries.Status.HIDDEN
        self.series.save(update_fields=("legacy_id", "status"))
        for source_label in ("", " "):
            with self.subTest(legacy_id=self.series.legacy_id, source_label=source_label), self.assertRaises(ValidationError):
                self.schedule(source_date_label=source_label, **unresolved).full_clean()

    def test_public_queryset_excludes_hidden_or_unconfirmed_legacy_events(self):
        legacy_series = EventSeries.objects.create(legacy_id="legacy-hidden", status=EventSeries.Status.HIDDEN)
        EventSchedule.objects.create(
            series=legacy_series,
            category=self.event_category,
            title="Legacy unconfirmed",
            start_on=None,
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            source_date_label="۲۷ آبان",
            date_confirmation_required=True,
            date_confirmation_reason="Year unknown",
        )
        # Even attempting to force status=published on an unconfirmed legacy series is rejected by validation.
        legacy_series.status = EventSeries.Status.PUBLISHED
        with self.assertRaises(ValidationError):
            legacy_series.full_clean()
        legacy_series.refresh_from_db()

        # Draft confirmed series stays non-public too, while an eligible published dated series is public.
        draft_series = EventSeries.objects.create(status=EventSeries.Status.DRAFT)
        EventSchedule.objects.create(
            series=draft_series,
            category=self.event_category,
            title="Draft confirmed",
            start_on=date(2026, 12, 10),
            recurrence=EventSchedule.Recurrence.ONCE,
        )
        public_series = EventSeries.objects.create(status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=public_series,
            category=self.event_category,
            title="Public workshop",
            start_on=date(2026, 12, 12),
            recurrence=EventSchedule.Recurrence.ONCE,
        )

        self.assertEqual(list(EventSeries.objects.public()), [public_series])
        admin_ids = set(EventSeries.objects.administrative().values_list("pk", flat=True))
        self.assertTrue({legacy_series.pk, draft_series.pk, public_series.pk}.issubset(admin_ids))
        self.assertFalse(legacy_series.is_publicly_visible)
        self.assertTrue(public_series.is_publicly_visible)

        # Defense in depth (M-01): direct save()/bulk_create() writing an active unconfirmed revision
        # alongside an active confirmed revision must NOT leak the series into public() or is_publicly_visible.
        mixed_series = EventSeries.objects.create(legacy_id="mixed-active-series", status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.bulk_create([
            EventSchedule(
                series=mixed_series,
                category=self.event_category,
                revision=1,
                title="Confirmed sibling",
                start_on=date(2026, 12, 15),
                recurrence=EventSchedule.Recurrence.ONCE,
            ),
            EventSchedule(
                series=mixed_series,
                category=self.event_category,
                revision=2,
                title="Unconfirmed active sibling",
                start_on=None,
                recurrence=EventSchedule.Recurrence.UNCONFIRMED,
                source_date_label="۲۷ آبان",
                date_confirmation_required=True,
                date_confirmation_reason="Pending",
            ),
        ])
        self.assertNotIn(mixed_series, list(EventSeries.objects.public()))
        self.assertFalse(mixed_series.is_publicly_visible)

        # Retired unconfirmed historical revision must NOT hide a confirmed active public revision.
        confirmed_from_legacy = EventSeries.objects.create(
            legacy_id="promoted-legacy", status=EventSeries.Status.PUBLISHED
        )
        EventSchedule.objects.create(
            series=confirmed_from_legacy,
            category=self.event_category,
            revision=1,
            title="Retired unconfirmed",
            start_on=None,
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            source_date_label="۲۷ آبان",
            date_confirmation_required=True,
            date_confirmation_reason="Legacy source",
            is_retired=True,
        )
        EventSchedule.objects.create(
            series=confirmed_from_legacy,
            category=self.event_category,
            revision=2,
            title="Confirmed schedule",
            start_on=date(2026, 12, 22),
            recurrence=EventSchedule.Recurrence.ONCE,
        )
        self.assertIn(confirmed_from_legacy, list(EventSeries.objects.public()))
        self.assertTrue(confirmed_from_legacy.is_publicly_visible)

    def test_database_rejects_missing_date_and_invalid_weekly_weekday(self):
        for values in (
            dict(start_on=None),
            dict(recurrence="weekly", weekday=None),
            dict(recurrence="weekly", weekday=7),
            dict(recurrence="monthly", weekday=None),
        ):
            with self.subTest(values=values), transaction.atomic(), self.assertRaises(IntegrityError):
                self.schedule(**values).save()

    def test_event_same_day_time_order_and_tehran_wall_times(self):
        for end_on in (None, date(2026, 12, 3)):
            with self.subTest(end_on=end_on), self.assertRaises(ValidationError):
                self.schedule(start_time=time(20), end_time=time(19), end_on=end_on).full_clean()
            with self.subTest(end_on=end_on), transaction.atomic(), self.assertRaises(IntegrityError):
                self.schedule(start_time=time(20), end_time=time(19), end_on=end_on).save()
        self.schedule(start_time=time(20), end_time=time(19), end_on=date(2026, 12, 4)).full_clean()
        with self.assertRaises(ValidationError):
            self.schedule(start_time=time(20, tzinfo=timezone.utc)).full_clean()

    def test_weekly_requires_date_and_weekday_and_valid_end(self):
        for values in (
            dict(recurrence="weekly"),
            dict(recurrence="weekly", weekday=8),
            dict(recurrence="weekly", weekday=3, recurrence_end_on=date(2026, 12, 2)),
            dict(recurrence="monthly"),
            dict(recurrence="once", weekday=3),
            dict(recurrence="once", recurrence_end_on=date(2026, 12, 30)),
        ):
            with self.subTest(values=values), self.assertRaises(ValidationError):
                self.schedule(**values).full_clean()
        self.schedule(recurrence="weekly", weekday=3).full_clean()

    def test_unique_schedule_revision_exception_day_and_reference_protection(self):
        self.schedule().save()
        with self.assertRaises(ValidationError):
            self.schedule().full_clean()
        EventOccurrenceException.objects.create(series=self.series, occurrence_on=date(2026, 12, 3))
        with self.assertRaises(ValidationError):
            EventOccurrenceException(series=self.series, occurrence_on=date(2026, 12, 3)).full_clean()
        for target in (self.series, self.event_category):
            with self.subTest(target=type(target)), self.assertRaises(ProtectedError):
                target.delete()

    def test_occurrence_override_rejects_unknown_invalid_dates_and_aware_times(self):
        for overrides in ([], {"price": 20}, {"title": 20}, {"start_time": "25:00"}, {"start_time": "20:00+03:30"}, {"end_on": "2026-12-02"}, {"end_on": "not-a-date"}):
            with self.subTest(overrides=overrides), self.assertRaises(ValidationError):
                EventOccurrenceException(series=self.series, occurrence_on=date(2026, 12, 3), overrides=overrides).full_clean()

    def test_gallery_parent_child_order_protection_and_singleton_settings(self):
        collection = GalleryCollection.objects.create(name="Collection", title="Gallery", audience="women", category_key="rings", position=0)
        child = GalleryItem.objects.create(collection=collection, name="First", position=0)
        self.assertEqual(list(collection.items.all()), [child])
        with self.assertRaises(ProtectedError):
            collection.delete()
        with self.assertRaises(ValidationError):
            GalleryItem(collection=collection, name="Other", position=0).full_clean()
        PublicSiteSettings.objects.create(name="Sinadia")
        with self.assertRaises(ValidationError):
            PublicSiteSettings(name="Duplicate").full_clean()
        with transaction.atomic(), self.assertRaises(IntegrityError):
            PublicSiteSettings.objects.create(singleton_key="other", name="Wrong")
        EditorialBlock.objects.create(block_key="intro", title="About")
        with self.assertRaises(ValidationError):
            EditorialBlock(block_key="intro", title="Duplicate").full_clean()

    def test_persian_arabic_category_normalization_enforces_uniqueness_and_preserves_display(self):
        self.assertEqual(normalize_category_name("  چاي   سبز  "), normalize_category_name("چای سبز"))
        self.assertEqual(normalize_category_name("خانۀ سینادیا"), normalize_category_name("خانهٔ سینادیا"))
        self.assertNotEqual(normalize_category_name("شیر عسل"), normalize_category_name("شیرین عسل"))
        self.assertNotEqual(normalize_category_name("آب"), normalize_category_name("آبی"))

        # Mark-only / ZWNJ-only strings and >200-char case-folded expansions fail cleanly with ValidationError.
        for bad_name in ("\u200c\u0640", "\u064e\u200d", "ß" * 150):
            with self.subTest(bad_name=repr(bad_name)), self.assertRaises(ValidationError):
                MenuCategory(name=bad_name, position=99).full_clean()
            with self.subTest(save_bad=repr(bad_name)), self.assertRaises(ValidationError), transaction.atomic():
                MenuCategory(name=bad_name, position=99).save()
            with self.subTest(update_bad=repr(bad_name)), self.assertRaises(ValidationError):
                MenuCategory.objects.filter(pk=self.menu_category.pk).update(name=bad_name)

        for model, base_pos in ((MenuCategory, 10), (EventCategory, 10)):
            with self.subTest(model=model.__name__):
                created = model.objects.create(name="نوشیدنی‌های   سرد" if model is MenuCategory else "ایونت‌های هنری", position=base_pos)
                created.refresh_from_db()
                # Display text stays untouched while normalized key maps variants.
                self.assertEqual(created.name, "نوشیدنی‌های   سرد" if model is MenuCategory else "ایونت‌های هنری")
                equivalent = "نوشيدني هاي سرد" if model is MenuCategory else "ايونت های هنری"
                for variant in (
                    equivalent,
                    equivalent.replace("سرد", "سَرد") if model is MenuCategory else equivalent.replace("ی", "ي"),
                    equivalent.replace("ی", "ي").replace("ک", "ك"),
                ):
                    candidate = model(name=variant, position=base_pos + 1)
                    with self.assertRaises(ValidationError):
                        candidate.full_clean()
                    with transaction.atomic(), self.assertRaises(IntegrityError):
                        candidate.save()

                # Variant Kaf/Yeh also collides on create and update.
                cake = model.objects.create(name="کیک زعفرانی", position=base_pos + 2)
                with self.assertRaises(ValidationError):
                    model(name="كیك زعفرانی", position=base_pos + 3).full_clean()
                # Updating the same record cleanly (e.g., Arabic -> Persian display spelling) succeeds.
                cake.name = "کیک   زعفرانی"
                cake.full_clean()
                cake.save(update_fields=("name",))
                cake.refresh_from_db()
                self.assertEqual(cake.name, "کیک   زعفرانی")

                # Bulk update must synchronize normalized_name and still block duplicates.
                other = model.objects.create(name="دسر", position=base_pos + 4)
                with transaction.atomic(), self.assertRaises(IntegrityError):
                    model.objects.filter(pk=other.pk).update(name="كيك زعفراني")
                distinct = model.objects.create(name="شیرین عسل", position=base_pos + 5)
                model.objects.create(name="شیر عسل", position=base_pos + 6)
                distinct.full_clean()


class PostgreSQLDeferrableMenuOrderTests(TransactionTestCase):
    """Exercise PostgreSQL DEFERRABLE INITIALLY DEFERRED position swaps at commit."""

    def test_deferrable_menu_item_position_allows_atomic_reordering_and_rejects_commit_collisions(self):
        with connection.cursor() as cursor:
            cursor.execute(
                """
                SELECT condeferrable, condeferred
                FROM pg_constraint
                WHERE conname = 'menu_item_position_uniq'
                """
            )
            row = cursor.fetchone()
        self.assertEqual(row, (True, True))

        coffee = MenuCategory.objects.create(name="قهوه", position=0)
        tea = MenuCategory.objects.create(name="چای", position=1)
        espresso = MenuItem.objects.create(category=coffee, name="اسپرسو", price_toman=190000, position=0)
        latte = MenuItem.objects.create(category=coffee, name="لاته", price_toman=255000, position=1)
        mocha = MenuItem.objects.create(category=coffee, name="موکا", price_toman=305000, position=2)
        green_tea = MenuItem.objects.create(category=tea, name="چای سبز", price_toman=200000, position=3)

        # Direct intra-category rotation in a transaction without temporary sentinel offsets.
        with transaction.atomic():
            espresso.position = 2
            espresso.save(update_fields=("position",))
            latte.position = 0
            latte.save(update_fields=("position",))
            mocha.position = 1
            mocha.save(update_fields=("position",))

        self.assertEqual(list(coffee.items.values_list("name", "position")), [("لاته", 0), ("موکا", 1), ("اسپرسو", 2)])
        green_tea.refresh_from_db()
        self.assertEqual(green_tea.position, 3)

        # Unresolved duplicate within or across categories still fails at commit and rolls back.
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                latte.position = 2
                latte.save(update_fields=("position",))
        latte.refresh_from_db()
        self.assertEqual(latte.position, 0)

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                green_tea.position = 0
                green_tea.save(update_fields=("position",))
        green_tea.refresh_from_db()
        self.assertEqual(green_tea.position, 3)
