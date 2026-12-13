from datetime import date, time, timedelta

from django.core.management import call_command
from django.test import TestCase
from rest_framework.test import APIClient

from apps.catalog.calendar import format_jalali_display_label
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
from apps.catalog.recurrence import (
    cancel_occurrence,
    edit_occurrence,
    stop_future_occurrences,
)
from apps.catalog.serializers import format_instagram_url, format_phone_href


class PublicCatalogEmptyDatabaseTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    def test_all_public_endpoints_handle_empty_database_cleanly(self):
        menu = self.client.get("/api/v1/public/menu/")
        self.assertEqual(menu.status_code, 200)
        self.assertEqual(
            menu.json(),
            {
                "currency": "toman",
                "categories": [],
                "items": [],
                "favorites": {"coffee": [], "cold": [], "tea": []},
            },
        )

        events = self.client.get("/api/v1/public/events/")
        self.assertEqual(events.status_code, 200)
        events_data = events.json()
        self.assertEqual(events_data["timezone"], "Asia/Tehran")
        self.assertEqual(events_data["window"]["days"], 90)
        self.assertEqual(events_data["categories"], [])
        self.assertEqual(events_data["events"], [])

        gallery = self.client.get("/api/v1/public/gallery/")
        self.assertEqual(gallery.status_code, 200)
        self.assertEqual(gallery.json(), {"collections": []})

        site = self.client.get("/api/v1/public/site/")
        self.assertEqual(site.status_code, 200)
        self.assertEqual(site.json(), {"settings": None, "editorial_blocks": {}})


class PublicCatalogAPITests(TestCase):
    PUBLIC_PATHS = (
        "/api/v1/public/menu/",
        "/api/v1/public/events/",
        "/api/v1/public/gallery/",
        "/api/v1/public/site/",
    )

    def setUp(self):
        self.client = APIClient()

    def test_public_endpoints_allow_get_head_options_and_reject_mutating_methods(self):
        for path in self.PUBLIC_PATHS:
            with self.subTest(path=path):
                self.assertEqual(self.client.get(path).status_code, 200)
                self.assertEqual(self.client.head(path).status_code, 200)
                self.assertEqual(self.client.options(path).status_code, 200)
                for method in ("post", "put", "patch", "delete"):
                    response = getattr(self.client, method)(path, {}, format="json")
                    self.assertEqual(response.status_code, 405, f"{method.upper()} {path}")

    def test_public_menu_returns_exact_toman_prices_ordering_favorites_and_excludes_unavailable(self):
        cat_tea = MenuCategory.objects.create(legacy_id="tea", name="چای", position=1)
        cat_coffee = MenuCategory.objects.create(legacy_id="coffee", name="اسپرسو", position=0)

        item_latte = MenuItem.objects.create(
            legacy_id="coffee-2",
            category=cat_coffee,
            name="لاته",
            description="اسپرسو، شیر",
            price_toman=255000,
            image="/assets/images/menu/hot-coffee/latte-opt-320.webp",
            is_available=True,
            position=2,
        )
        item_espresso = MenuItem.objects.create(
            legacy_id="coffee-0",
            category=cat_coffee,
            name="اسپرسو",
            price_toman=190000,
            image="/assets/images/menu/hot-coffee/espresso-opt-320.webp",
            is_available=True,
            position=0,
        )
        item_hidden = MenuItem.objects.create(
            legacy_id="tea-hidden",
            category=cat_tea,
            name="چای ناموجود",
            price_toman=150000,
            is_available=False,
            position=1,
        )
        HomepageFavorite.objects.create(group="coffee", item=item_latte, position=1)
        HomepageFavorite.objects.create(group="coffee", item=item_espresso, position=0)
        HomepageFavorite.objects.create(group="tea", item=item_hidden, position=0)

        with self.assertNumQueries(3):
            response = self.client.get("/api/v1/public/menu/")
        self.assertEqual(response.status_code, 200)
        payload = response.json()

        self.assertEqual(payload["currency"], "toman")
        self.assertEqual([c["id"] for c in payload["categories"]], ["coffee", "tea"])
        self.assertEqual([i["id"] for i in payload["items"]], ["coffee-0", "coffee-2"])
        espresso_row = payload["items"][0]
        self.assertIs(type(espresso_row["price_toman"]), int)
        self.assertEqual(espresso_row["price_toman"], 190000)
        self.assertEqual(payload["favorites"]["coffee"], ["coffee-0", "coffee-2"])
        self.assertEqual(payload["favorites"]["tea"], [])

    def test_public_events_enforces_visibility_recurrence_exceptions_and_query_bounds(self):
        cat_arts = EventCategory.objects.create(legacy_id="arts", name="رویدادهای هنری", position=1)
        cat_music = EventCategory.objects.create(legacy_id="music", name="رویدادهای موسیقی", position=0)

        # Hidden legacy unconfirmed series — must never appear publicly.
        legacy_series = EventSeries.objects.create(legacy_id="program-reading", status=EventSeries.Status.HIDDEN)
        EventSchedule.objects.create(
            series=legacy_series,
            category=cat_arts,
            title="نمایشنامه خوانی",
            start_on=None,
            start_time=time(17, 0),
            source_date_label="۲۷ آبان · عصر چهارشنبه",
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            date_confirmation_required=True,
            date_confirmation_reason="Imported source has no exact Jalali date.",
        )

        # Draft confirmed series — must not appear publicly.
        draft_series = EventSeries.objects.create(legacy_id="draft-event", status=EventSeries.Status.DRAFT)
        EventSchedule.objects.create(
            series=draft_series,
            category=cat_arts,
            title="پیش‌نویس",
            start_on=date(2026, 12, 20),
            recurrence=EventSchedule.Recurrence.ONCE,
        )

        # Published one-time event without start_time (optional time preserved as "").
        once_series = EventSeries.objects.create(legacy_id="confirmed-once", status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=once_series,
            category=cat_arts,
            title="نشست تاییدشده",
            description="توضیح نشست",
            start_on=date(2026, 12, 18),
            start_time=None,
            recurrence=EventSchedule.Recurrence.ONCE,
        )

        # Published weekly series with 1 cancelled occurrence, 1 overridden occurrence, and stopped_after.
        anchor = date(2026, 12, 17)  # Thursday (weekday=3)
        weekly_series = EventSeries.objects.create(legacy_id="weekly-music", status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=weekly_series,
            category=cat_music,
            title="موسیقی هفتگی",
            description="برنامهٔ منظم",
            start_on=anchor,
            start_time=time(20, 0),
            recurrence=EventSchedule.Recurrence.WEEKLY,
            weekday=anchor.weekday(),
        )
        cancel_occurrence(weekly_series, anchor + timedelta(weeks=1))
        edit_occurrence(weekly_series, anchor + timedelta(weeks=2), title="ویژه‌برنامهٔ موسیقی", start_time=time(21, 30))
        stop_future_occurrences(weekly_series, anchor + timedelta(weeks=2))

        response = self.client.get("/api/v1/public/events/", {"from": "2026-12-15", "days": "30"})
        self.assertEqual(response.status_code, 200)
        payload = response.json()

        self.assertEqual([c["id"] for c in payload["categories"]], ["music", "arts"])
        self.assertEqual(
            [e["id"] for e in payload["events"]],
            [
                "weekly-music-2026-12-17",
                "confirmed-once",
                "weekly-music-2026-12-31",
            ],
        )
        first, second, third = payload["events"]
        self.assertEqual(first["time"], "۲۰:۰۰")
        self.assertEqual(first["date_label"], format_jalali_display_label(date(2026, 12, 17)))
        self.assertEqual(second["time"], "")
        self.assertIsNone(second["start_time"])
        self.assertEqual(third["title"], "ویژه‌برنامهٔ موسیقی")
        self.assertEqual(third["time"], "۲۱:۳۰")

        # Category filter returns only matching category occurrences.
        music_only = self.client.get("/api/v1/public/events/", {"from": "2026-12-15", "days": "30", "category": "music"})
        self.assertEqual(music_only.status_code, 200)
        self.assertEqual([e["series_id"] for e in music_only.json()["events"]], ["weekly-music", "weekly-music"])

        # Query bounds: 366 allowed, 0 / 367 / invalid rejected with HTTP 400.
        self.assertEqual(self.client.get("/api/v1/public/events/", {"from": "2026-12-15", "days": "366"}).status_code, 200)
        for bad_params in (
            {"days": "0"},
            {"days": "-1"},
            {"days": "367"},
            {"days": "abc"},
            {"from": "not-a-date"},
        ):
            with self.subTest(bad_params=bad_params):
                self.assertEqual(self.client.get("/api/v1/public/events/", bad_params).status_code, 400)

    def test_public_gallery_returns_only_published_collections_and_never_exposes_gallery_items(self):
        published_women = GalleryCollection.objects.create(
            legacy_id="women-rings",
            name="انگشتر",
            title="انگشترهای سینادیا",
            audience=GalleryCollection.Audience.WOMEN,
            category_key="rings",
            image="/assets/jewelry/rings-wood.webp",
            alt="انگشتر",
            image_width=800,
            image_height=635,
            focal_position="50% 58%",
            status=GalleryCollection.Status.PUBLISHED,
            position=1,
        )
        GalleryCollection.objects.create(
            legacy_id="men-draft",
            name="پیش‌نویس",
            title="پیش‌نویس",
            audience=GalleryCollection.Audience.MEN,
            category_key="rings",
            status=GalleryCollection.Status.DRAFT,
            position=0,
        )
        # Even a published GalleryItem must NOT be exposed in PR03 (D06).
        GalleryItem.objects.create(
            legacy_id="child-1",
            collection=published_women,
            name="آیتم کودک",
            status=GalleryItem.Status.PUBLISHED,
            position=0,
        )

        with self.assertNumQueries(1):
            response = self.client.get("/api/v1/public/gallery/")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(list(payload.keys()), ["collections"])
        self.assertEqual(len(payload["collections"]), 1)
        row = payload["collections"][0]
        self.assertEqual(row["id"], "women-rings")
        self.assertEqual(row["category"], "rings")
        self.assertEqual(row["position"], "50% 58%")
        self.assertNotIn("items", row)

    def test_public_site_returns_settings_and_editorial_blocks(self):
        PublicSiteSettings.objects.create(
            singleton_key="site",
            name="خانه سینادیا",
            phone="۰۹۱۵۸۵۸۵۴۴۳",
            address="مشهد",
            hours="۹ تا ۲۳:۱۵",
            instagram="sinadia_artgallery",
        )
        EditorialBlock.objects.create(block_key="home-story", title="داستان خانه", text="متن داستان")
        EditorialBlock.objects.create(block_key="menu-intro", title="معرفی منو", text="متن منو")

        with self.assertNumQueries(2):
            response = self.client.get("/api/v1/public/site/")
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["settings"]["phone_href"], "tel:+989158585443")
        self.assertEqual(payload["settings"]["instagram_url"], "https://www.instagram.com/sinadia_artgallery/")
        self.assertEqual(set(payload["editorial_blocks"].keys()), {"home-story", "menu-intro"})

    def test_imported_legacy_snapshot_matches_public_api_contracts(self):
        call_command("import_legacy_content")

        menu_data = self.client.get("/api/v1/public/menu/").json()
        self.assertEqual(len(menu_data["categories"]), 9)
        self.assertEqual(len(menu_data["items"]), 54)
        self.assertEqual(sum(len(v) for v in menu_data["favorites"].values()), 14)
        espresso = next(item for item in menu_data["items"] if item["id"] == "coffee-0")
        self.assertEqual(espresso["price_toman"], 190000)

        events_data = self.client.get("/api/v1/public/events/").json()
        self.assertEqual(len(events_data["categories"]), 3)
        self.assertEqual(events_data["events"], [])

        gallery_data = self.client.get("/api/v1/public/gallery/").json()
        self.assertEqual(len(gallery_data["collections"]), 7)

        site_data = self.client.get("/api/v1/public/site/").json()
        self.assertEqual(site_data["settings"]["name"], "خانه سینادیا")
        self.assertEqual(len(site_data["editorial_blocks"]), 6)

    def test_public_events_query_window_exact_inclusive_boundaries(self):
        cat = EventCategory.objects.create(legacy_id="arts", name="هنری", position=0)
        base = date(2026, 12, 13)
        # Create one-time events at day 0, day 1, day 89, day 90, day 365, day 366.
        for offset in (0, 1, 89, 90, 365, 366):
            series = EventSeries.objects.create(
                legacy_id=f"ev-day-{offset}",
                status=EventSeries.Status.PUBLISHED,
            )
            EventSchedule.objects.create(
                series=series,
                category=cat,
                title=f"رویداد روز {offset}",
                start_on=base + timedelta(days=offset),
                recurrence=EventSchedule.Recurrence.ONCE,
            )

        # days=1 -> strictly day 0 only (ends_on == starts_on)
        r1 = self.client.get("/api/v1/public/events/", {"from": base.isoformat(), "days": "1"})
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.json()["window"]["ends_on"], base.isoformat())
        self.assertEqual([e["id"] for e in r1.json()["events"]], ["ev-day-0"])

        # days=90 -> day 0..89 included, day 90 excluded
        r90 = self.client.get("/api/v1/public/events/", {"from": base.isoformat(), "days": "90"})
        self.assertEqual(r90.status_code, 200)
        self.assertEqual(r90.json()["window"]["ends_on"], (base + timedelta(days=89)).isoformat())
        self.assertEqual([e["id"] for e in r90.json()["events"]], ["ev-day-0", "ev-day-1", "ev-day-89"])

        # days=366 -> day 0..365 included, day 366 excluded
        r366 = self.client.get("/api/v1/public/events/", {"from": base.isoformat(), "days": "366"})
        self.assertEqual(r366.status_code, 200)
        self.assertEqual(r366.json()["window"]["ends_on"], (base + timedelta(days=365)).isoformat())
        self.assertEqual(
            [e["id"] for e in r366.json()["events"]],
            ["ev-day-0", "ev-day-1", "ev-day-89", "ev-day-90", "ev-day-365"],
        )

    def test_public_events_query_count_stays_bounded_for_1_5_and_10_series(self):
        cat = EventCategory.objects.create(legacy_id="music", name="موسیقی", position=0)
        anchor = date(2026, 12, 17)
        for target_n in (1, 5, 10):
            while EventSeries.objects.count() < target_n:
                idx = EventSeries.objects.count() + 1
                series = EventSeries.objects.create(
                    legacy_id=f"perf-series-{idx}",
                    status=EventSeries.Status.PUBLISHED,
                )
                EventSchedule.objects.create(
                    series=series,
                    category=cat,
                    title=f"برنامه {idx}",
                    start_on=anchor,
                    start_time=time(19, 0),
                    recurrence=EventSchedule.Recurrence.WEEKLY,
                    weekday=anchor.weekday(),
                )
                cancel_occurrence(series, anchor + timedelta(weeks=1))
                edit_occurrence(series, anchor + timedelta(weeks=2), title=f"ویژه {idx}")

            with self.subTest(series_count=target_n), self.assertNumQueries(4):
                resp = self.client.get("/api/v1/public/events/", {"from": "2026-12-15", "days": "30"})
            self.assertEqual(resp.status_code, 200)
            # 30 inclusive days (Dec 15 .. Jan 13): Dec 17, Dec 31, Jan 7 (Dec 24 cancelled; Jan 14 is day 31).
            self.assertEqual(len(resp.json()["events"]), target_n * 3)

    def test_phone_and_instagram_serializer_validation_rejects_malformed_inputs(self):
        self.assertEqual(format_phone_href("۰۹۱۵۸۵۸۵۴۴۳"), "tel:+989158585443")
        self.assertEqual(format_phone_href("+98 915-858-5443"), "tel:+989158585443")
        self.assertEqual(format_phone_href("051-3845-1234"), "tel:+985138451234")
        for bad_phone in ("+++", "0915+8585443", "++989158585443", "abc", "123", ""):
            with self.subTest(bad_phone=bad_phone):
                self.assertEqual(format_phone_href(bad_phone), "")

        self.assertEqual(format_instagram_url("sinadia_artgallery"), "https://www.instagram.com/sinadia_artgallery/")
        self.assertEqual(format_instagram_url("@sinadia.cafe_1"), "https://www.instagram.com/sinadia.cafe_1/")
        for bad_ig in (
            "https://www.instagram.com/sinadia_artgallery/",
            "bad/path?x=1",
            "javascript:alert(1)",
            "@@double_at",
            "a" * 31,
            "",
        ):
            with self.subTest(bad_ig=bad_ig):
                self.assertEqual(format_instagram_url(bad_ig), "")

    def test_corrupted_overlapping_series_is_logged_and_skipped_without_breaking_valid_events(self):
        cat = EventCategory.objects.create(legacy_id="arts", name="هنری", position=0)
        valid_series = EventSeries.objects.create(legacy_id="valid-event", status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=valid_series,
            category=cat,
            title="برنامهٔ سالم",
            start_on=date(2026, 12, 18),
            recurrence=EventSchedule.Recurrence.ONCE,
        )

        # Simulate corrupted DB state: two active non-retired revisions producing the same date.
        corrupt_series = EventSeries.objects.create(legacy_id="corrupt-event", status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=corrupt_series,
            category=cat,
            revision=1,
            title="نسخه ۱",
            start_on=date(2026, 12, 19),
            recurrence=EventSchedule.Recurrence.ONCE,
        )
        EventSchedule.objects.create(
            series=corrupt_series,
            category=cat,
            revision=2,
            title="نسخه ۲ هم‌پوشان",
            start_on=date(2026, 12, 19),
            recurrence=EventSchedule.Recurrence.ONCE,
        )

        with self.assertLogs("apps.catalog.views", level="ERROR") as logs:
            resp = self.client.get("/api/v1/public/events/", {"from": "2026-12-15", "days": "10"})
        self.assertEqual(resp.status_code, 200)
        self.assertEqual([e["id"] for e in resp.json()["events"]], ["valid-event"])
        self.assertTrue(any("corrupt-event" in entry for entry in logs.output))
