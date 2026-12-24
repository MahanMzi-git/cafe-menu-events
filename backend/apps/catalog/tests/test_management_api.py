from datetime import date, time
import json
import threading
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection, connections
from django.db.models.deletion import ProtectedError
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from apps.catalog.models import (
    EditorialBlock,
    EventCategory,
    EventOccurrenceException,
    EventSchedule,
    EventSeries,
    GalleryCollection,
    HomepageFavorite,
    MenuCategory,
    MenuItem,
    PublicSiteSettings,
)

User = get_user_model()


class ManagementAPITests(TestCase):
    def setUp(self):
        cache.clear()
        self.staff_password = "Sinadia-Manage-Pass-2026!"
        self.staff = User.objects.create_user(
            username="manager_staff",
            password=self.staff_password,
            is_staff=True,
            is_active=True,
        )
        self.superuser = User.objects.create_superuser(
            username="manager_owner",
            email="owner@sinadia.example",
            password=self.staff_password,
        )
        self.non_staff = User.objects.create_user(
            username="non_staff_user",
            password=self.staff_password,
            is_staff=False,
            is_active=True,
        )

        self.menu_cat_1 = MenuCategory.objects.create(legacy_id="coffee", name="قهوه", position=1)
        self.menu_cat_2 = MenuCategory.objects.create(legacy_id="tea", name="چای", position=2)
        self.item_1 = MenuItem.objects.create(
            legacy_id="espresso",
            category=self.menu_cat_1,
            name="اسپرسو",
            price_toman=190000,
            is_available=True,
            position=1,
        )
        self.item_2 = MenuItem.objects.create(
            legacy_id="latte",
            category=self.menu_cat_1,
            name="لاته",
            price_toman=240000,
            is_available=True,
            position=2,
        )
        HomepageFavorite.objects.create(group=HomepageFavorite.Group.COFFEE, item=self.item_1, position=1)

        self.event_cat = EventCategory.objects.create(legacy_id="music", name="موسیقی", position=1)
        self.legacy_series = EventSeries.objects.create(
            legacy_id="program-music",
            status=EventSeries.Status.HIDDEN,
        )
        EventSchedule.objects.create(
            series=self.legacy_series,
            category=self.event_cat,
            revision=1,
            title="موسیقی سنتی",
            source_date_label="۲۹ آبان · جمعه شب",
            start_time=time(20, 0),
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            date_confirmation_required=True,
            date_confirmation_reason="Legacy date lacks year.",
        )

        self.gallery_w1 = GalleryCollection.objects.create(
            legacy_id="women-scarf",
            name="شال",
            title="شال دست‌بافت",
            audience=GalleryCollection.Audience.WOMEN,
            category_key="scarf",
            status=GalleryCollection.Status.PUBLISHED,
            position=1,
        )
        self.gallery_w2 = GalleryCollection.objects.create(
            legacy_id="women-coat",
            name="مانتو",
            title="مانتو هنری",
            audience=GalleryCollection.Audience.WOMEN,
            category_key="coat",
            status=GalleryCollection.Status.PUBLISHED,
            position=2,
        )
        self.gallery_m1 = GalleryCollection.objects.create(
            legacy_id="men-shirt",
            name="پیراهن",
            title="پیراهن کتان",
            audience=GalleryCollection.Audience.MEN,
            category_key="shirt",
            status=GalleryCollection.Status.PUBLISHED,
            position=1,
        )

        self.editorial = EditorialBlock.objects.create(
            legacy_id="about-home",
            block_key="about_home",
            title="درباره سینادیا",
            text="متن معرفی",
        )
        self.site_settings = PublicSiteSettings.objects.create(
            singleton_key="site",
            name="سینادیا",
            phone="02188887777",
            address="تهران",
            hours="۹ تا ۲۲",
            instagram="sinadia.art",
        )

    def tearDown(self):
        cache.clear()

    def _staff_client(self, user=None) -> tuple[APIClient, str]:
        target = user or self.staff
        client = APIClient(enforce_csrf_checks=True)
        csrf_resp = client.get("/api/v1/auth/csrf/")
        token = csrf_resp.json()["csrfToken"]
        login_resp = client.post(
            "/api/v1/auth/login/",
            {"username": target.username, "password": self.staff_password},
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(login_resp.status_code, 200)
        return client, login_resp.json()["csrfToken"]

    def test_authorization_matrix_anonymous_and_non_staff_denied(self):
        endpoints = [
            "/api/v1/manage/menu-categories/",
            "/api/v1/manage/menu-items/",
            "/api/v1/manage/homepage-favorites/",
            "/api/v1/manage/event-categories/",
            "/api/v1/manage/events/",
            "/api/v1/manage/gallery-collections/",
            "/api/v1/manage/editorial-blocks/",
            "/api/v1/manage/site-settings/",
        ]
        anon = APIClient()
        non_staff_client = APIClient()
        non_staff_client.force_login(self.non_staff)
        staff_client, _ = self._staff_client(self.staff)
        super_client, _ = self._staff_client(self.superuser)

        for url in endpoints:
            with self.subTest(url=url):
                self.assertEqual(anon.get(url).status_code, 403)
                self.assertEqual(non_staff_client.get(url).status_code, 403)
                self.assertEqual(staff_client.get(url).status_code, 200)
                self.assertEqual(super_client.get(url).status_code, 200)

    def test_csrf_enforced_on_unsafe_management_requests(self):
        client, _ = self._staff_client()
        resp = client.post(
            "/api/v1/manage/menu-categories/",
            {"name": "کیک"},
            format="json",
        )
        self.assertEqual(resp.status_code, 403)

    def test_gallery_items_endpoint_does_not_exist_in_pr04(self):
        client, _ = self._staff_client()
        self.assertEqual(client.get("/api/v1/manage/gallery-items/").status_code, 404)
        self.assertEqual(client.get("/api/v1/public/gallery-items/").status_code, 404)

    def test_menu_category_crud_reorder_and_d07_referential_protection(self):
        client, csrf = self._staff_client()

        # Create category
        create_resp = client.post(
            "/api/v1/manage/menu-categories/",
            {"name": "کیک و شیرینی"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(create_resp.status_code, 201)
        new_cat_id = create_resp.json()["id"]

        # Duplicate Persian/Arabic normalized name rejected
        dup_resp = client.post(
            "/api/v1/manage/menu-categories/",
            {"name": "كيك و شيريني"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(dup_resp.status_code, 400)

        # Atomic reorder succeeds (even with immediate unique constraint on position)
        reorder_resp = client.post(
            "/api/v1/manage/menu-categories/reorder/",
            {"ids": [new_cat_id, self.menu_cat_2.pk, self.menu_cat_1.pk]},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(reorder_resp.status_code, 200)
        ordered_ids = [c["id"] for c in reorder_resp.json()["categories"]]
        self.assertEqual(ordered_ids, [new_cat_id, self.menu_cat_2.pk, self.menu_cat_1.pk])

        # Reorder rejects missing/duplicate IDs atomically
        bad_reorder = client.post(
            "/api/v1/manage/menu-categories/reorder/",
            {"ids": [new_cat_id, self.menu_cat_2.pk]},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(bad_reorder.status_code, 400)

        # D07: Cannot delete category still referenced by menu items
        conflict_del = client.delete(
            f"/api/v1/manage/menu-categories/{self.menu_cat_1.pk}/",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(conflict_del.status_code, 409)
        self.assertTrue(MenuCategory.objects.filter(pk=self.menu_cat_1.pk).exists())

        # Unreferenced category can be deleted safely
        ok_del = client.delete(
            f"/api/v1/manage/menu-categories/{new_cat_id}/",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(ok_del.status_code, 200)
        self.assertFalse(MenuCategory.objects.filter(pk=new_cat_id).exists())

    def test_menu_item_crud_price_validation_reorder_and_d07_archive(self):
        client, csrf = self._staff_client()

        # Negative price rejected
        bad_price = client.post(
            "/api/v1/manage/menu-items/",
            {"category_id": self.menu_cat_1.pk, "name": "بد", "price_toman": -1000},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(bad_price.status_code, 400)

        # Create item with integer toman price
        create_resp = client.post(
            "/api/v1/manage/menu-items/",
            {"category_id": self.menu_cat_2.pk, "name": "چای زعفران", "price_toman": 190000},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(create_resp.status_code, 201)
        new_id = create_resp.json()["id"]
        self.assertEqual(create_resp.json()["price_toman"], 190000)

        # Atomic reorder
        reorder_resp = client.post(
            "/api/v1/manage/menu-items/reorder/",
            {"ids": [new_id, self.item_2.pk, self.item_1.pk]},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(reorder_resp.status_code, 200)
        self.assertEqual([i["id"] for i in reorder_resp.json()["items"]], [new_id, self.item_2.pk, self.item_1.pk])

        # D07: DELETE archives (is_available=False) and preserves record + HomepageFavorite FK
        del_resp = client.delete(
            f"/api/v1/manage/menu-items/{self.item_1.pk}/",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(del_resp.status_code, 200)
        self.assertEqual(del_resp.json()["action"], "archived")
        self.assertFalse(del_resp.json()["item"]["is_available"])
        self.item_1.refresh_from_db()
        self.assertFalse(self.item_1.is_available)
        self.assertTrue(HomepageFavorite.objects.filter(item=self.item_1).exists())

        # Public menu excludes archived item while preserving integer price on active items
        pub = client.get("/api/v1/public/menu/").json()
        pub_ids = [i["id"] for i in pub["items"]]
        self.assertNotIn("espresso", pub_ids)
        self.assertIn("latte", pub_ids)

    def test_homepage_favorites_atomic_update(self):
        client, csrf = self._staff_client()
        resp = client.put(
            "/api/v1/manage/homepage-favorites/",
            {"coffee": [self.item_2.pk, self.item_1.pk], "cold": [], "tea": []},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(resp.status_code, 200)
        self.assertEqual(resp.json()["favorites"]["coffee"], [self.item_2.pk, self.item_1.pk])

        # Reject unknown ID
        bad = client.put(
            "/api/v1/manage/homepage-favorites/",
            {"coffee": [999999], "cold": [], "tea": []},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(bad.status_code, 400)

    def test_events_crud_jalali_recurrence_legacy_protection_and_d07_archive(self):
        client, csrf = self._staff_client()

        # Legacy unconfirmed event is visible in management API
        list_resp = client.get("/api/v1/manage/events/")
        self.assertEqual(list_resp.status_code, 200)
        legacy_ids = [e["legacy_id"] for e in list_resp.json()["events"]]
        self.assertIn("program-music", legacy_ids)

        # Legacy unconfirmed event CANNOT be published publicly (D03/D04)
        bad_pub = client.patch(
            f"/api/v1/manage/events/{self.legacy_series.pk}/",
            {"status": "published"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(bad_pub.status_code, 400)

        # Create a confirmed weekly event using Jalali date (1405-09-25 = 2026-12-16)
        create_resp = client.post(
            "/api/v1/manage/events/",
            {
                "status": "published",
                "category_id": self.event_cat.pk,
                "title": "شب شعر هفتگی",
                "description": "دورهمی ادبی",
                "start_jalali": "1405-09-25",
                "start_time": "18:30",
                "recurrence": "weekly",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(create_resp.status_code, 201)
        series_id = create_resp.json()["id"]
        first_iso = create_resp.json()["active_schedule"]["start_on"]
        self.assertEqual(first_iso, "2026-12-16")
        self.assertTrue(create_resp.json()["is_publicly_visible"])

        # Cancel single occurrence (2026-12-23)
        cancel_resp = client.post(
            f"/api/v1/manage/events/{series_id}/occurrences/cancel/",
            {"occurrence_on": "2026-12-23"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(cancel_resp.status_code, 200)
        self.assertTrue(
            EventOccurrenceException.objects.filter(
                series_id=series_id, occurrence_on=date(2026, 12, 23), is_cancelled=True
            ).exists()
        )

        # Edit single occurrence (2026-12-30)
        edit_occ = client.post(
            f"/api/v1/manage/events/{series_id}/occurrences/edit/",
            {"occurrence_on": "2026-12-30", "overrides": {"title": "ویژه شب یلدا"}},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(edit_occ.status_code, 200)

        # Edit selected and future (from 2027-01-06)
        edit_future = client.post(
            f"/api/v1/manage/events/{series_id}/edit-future/",
            {"effective_on": "2027-01-06", "changes": {"title": "شب شعر فصل زمستان"}},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(edit_future.status_code, 200)
        self.assertEqual(len(edit_future.json()["schedules"]), 2)

        # Stop and unstop series
        stop_resp = client.post(
            f"/api/v1/manage/events/{series_id}/stop/",
            {"last_occurrence_on": "2027-01-13"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(stop_resp.status_code, 200)
        self.assertEqual(stop_resp.json()["stopped_after"], "2027-01-13")

        unstop_resp = client.post(
            f"/api/v1/manage/events/{series_id}/unstop/",
            {},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(unstop_resp.status_code, 200)
        self.assertIsNone(unstop_resp.json()["stopped_after"])

        # D07: DELETE archives to hidden while preserving all schedules & exceptions
        del_resp = client.delete(
            f"/api/v1/manage/events/{series_id}/",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(del_resp.status_code, 200)
        self.assertEqual(del_resp.json()["action"], "archived")
        self.assertEqual(del_resp.json()["event"]["status"], "hidden")
        self.assertEqual(EventSchedule.objects.filter(series_id=series_id).count(), 2)
        self.assertEqual(EventOccurrenceException.objects.filter(series_id=series_id).count(), 2)

        # Event category cannot be deleted while referenced by schedules
        cat_del = client.delete(
            f"/api/v1/manage/event-categories/{self.event_cat.pk}/",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(cat_del.status_code, 409)

    def test_gallery_collection_reorder_scope_and_d07_archive(self):
        client, csrf = self._staff_client()

        # Cross-audience ID rejected
        bad_reorder = client.post(
            "/api/v1/manage/gallery-collections/reorder/",
            {"audience": "women", "ids": [self.gallery_w1.pk, self.gallery_m1.pk]},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(bad_reorder.status_code, 400)

        # Same-audience reorder succeeds
        ok_reorder = client.post(
            "/api/v1/manage/gallery-collections/reorder/",
            {"audience": "women", "ids": [self.gallery_w2.pk, self.gallery_w1.pk]},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(ok_reorder.status_code, 200)
        self.assertEqual(
            [c["id"] for c in ok_reorder.json()["collections"]],
            [self.gallery_w2.pk, self.gallery_w1.pk],
        )

        # D07: DELETE archives to draft
        del_resp = client.delete(
            f"/api/v1/manage/gallery-collections/{self.gallery_w1.pk}/",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(del_resp.status_code, 200)
        self.assertEqual(del_resp.json()["action"], "archived")
        self.gallery_w1.refresh_from_db()
        self.assertEqual(self.gallery_w1.status, GalleryCollection.Status.DRAFT)

    def test_editorial_blocks_and_singleton_site_settings(self):
        client, csrf = self._staff_client()

        # Editorial block update succeeds, delete is 405
        patch_block = client.patch(
            "/api/v1/manage/editorial-blocks/about_home/",
            {"title": "درباره گالری سینادیا"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(patch_block.status_code, 200)
        self.assertEqual(patch_block.json()["title"], "درباره گالری سینادیا")
        self.assertEqual(
            client.delete("/api/v1/manage/editorial-blocks/about_home/", HTTP_X_CSRFTOKEN=csrf).status_code,
            405,
        )

        # Allowlisted website editorial block can be initialized via PATCH without migrations
        patch_allowlisted = client.patch(
            "/api/v1/manage/editorial-blocks/home-hero-tagline/",
            {"text": "کافه، فرهنگ و گالری زیورآلات در مشهد"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(patch_allowlisted.status_code, 200)
        self.assertEqual(patch_allowlisted.json()["block_key"], "home-hero-tagline")
        self.assertEqual(patch_allowlisted.json()["text"], "کافه، فرهنگ و گالری زیورآلات در مشهد")

        # Unknown non-allowlisted editorial block key still returns 404
        patch_unknown = client.patch(
            "/api/v1/manage/editorial-blocks/not-in-allowlist-key/",
            {"text": "باید رد شود"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(patch_unknown.status_code, 404)

        # Real server-persisted Draft/Publish workflow: draft does NOT leak to public API
        draft_resp = client.patch(
            "/api/v1/manage/editorial-blocks/home-hero-title/",
            {"mode": "draft", "text": "پیش‌نویس تیتر جدید هیرو"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(draft_resp.status_code, 200)
        self.assertTrue(draft_resp.json()["has_draft"])
        self.assertEqual(draft_resp.json()["draft_text"], "پیش‌نویس تیتر جدید هیرو")

        pub_before = client.get("/api/v1/public/site/").json()
        self.assertNotIn("draft:home-hero-title", pub_before["editorial_blocks"])
        self.assertNotEqual(
            pub_before["editorial_blocks"].get("home-hero-title", {}).get("text"),
            "پیش‌نویس تیتر جدید هیرو",
        )

        # Publish promotes draft to public API and clears draft flag
        pub_resp = client.patch(
            "/api/v1/manage/editorial-blocks/home-hero-title/",
            {"mode": "publish"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(pub_resp.status_code, 200)
        self.assertFalse(pub_resp.json()["has_draft"])
        self.assertEqual(pub_resp.json()["text"], "پیش‌نویس تیتر جدید هیرو")
        pub_after = client.get("/api/v1/public/site/").json()
        self.assertEqual(pub_after["editorial_blocks"]["home-hero-title"]["text"], "پیش‌نویس تیتر جدید هیرو")

        # Video upload + Media Library + safe deletion reference check
        from django.core.files.uploadedfile import SimpleUploadedFile

        spoofed_video = SimpleUploadedFile("fake.mp4", b"NOT_A_REAL_VIDEO_HEADER", content_type="video/mp4")
        bad_vid = client.post(
            "/api/v1/manage/media/video-upload/",
            {"file": spoofed_video},
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(bad_vid.status_code, 400)

        valid_mp4 = SimpleUploadedFile(
            "hero-test.mp4",
            b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2mp41",
            content_type="video/mp4",
        )
        ok_vid = client.post(
            "/api/v1/manage/media/video-upload/",
            {"file": valid_mp4},
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(ok_vid.status_code, 201)
        vid_data = ok_vid.json()
        self.assertEqual(vid_data["media_type"], "video")

        # Assign video to home-hero-video and verify library reports usage & blocks unforced delete
        assign_resp = client.patch(
            "/api/v1/manage/editorial-blocks/home-hero-video/",
            {"mode": "publish", "text": vid_data["url"]},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(assign_resp.status_code, 200)

        lib_resp = client.get("/api/v1/manage/media/library/?type=video")
        self.assertEqual(lib_resp.status_code, 200)
        uploaded_entry = next(
            (a for a in lib_resp.json()["assets"] if a["storage_path"] == vid_data["storage_path"]),
            None,
        )
        self.assertIsNotNone(uploaded_entry)
        self.assertTrue(len(uploaded_entry["usages"]) >= 1)

        del_conflict = client.delete(
            f"/api/v1/manage/media/library/?storage_path={vid_data['storage_path']}",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(del_conflict.status_code, 409)
        self.assertTrue(del_conflict.json()["in_use"])

        del_forced = client.delete(
            f"/api/v1/manage/media/library/?storage_path={vid_data['storage_path']}&force=true",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(del_forced.status_code, 200)

        # Path boundary & traversal rejection on media library delete
        for bad_path in (
            "uploads/",
            "../outside.mp4",
            "uploads/../outside.mp4",
            "uploads/bad\x00.mp4",
            "/assets/cafe/media/cinadia-hero.mp4",
        ):
            bad_del = client.delete(
                "/api/v1/manage/media/library/",
                {"storage_path": bad_path},
                format="json",
                HTTP_X_CSRFTOKEN=csrf,
            )
            self.assertEqual(bad_del.status_code, 400)

        # Unauthenticated client cannot delete even with force=true
        anon_del = APIClient().delete(
            "/api/v1/manage/media/library/?storage_path=uploads/videos/any.mp4&force=true"
        )
        self.assertIn(anon_del.status_code, (401, 403))

        # Symlink inside MEDIA_ROOT/uploads pointing outside must neither be listed nor deleted
        import os
        import tempfile
        from pathlib import Path
        from django.conf import settings as django_settings

        uploads_dir = Path(django_settings.MEDIA_ROOT) / "uploads" / "videos"
        uploads_dir.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as ext_file:
            ext_file.write(b"\x00\x00\x00\x18ftypisom")
            ext_path = Path(ext_file.name)
        link_path = uploads_dir / "escape_link.mp4"
        try:
            try:
                os.symlink(ext_path, link_path)
            except OSError:
                link_path = None
            if link_path is not None:
                lib_with_link = client.get("/api/v1/manage/media/library/?type=video")
                self.assertEqual(lib_with_link.status_code, 200)
                listed_paths = [a["storage_path"] for a in lib_with_link.json()["assets"]]
                self.assertNotIn("uploads/videos/escape_link.mp4", listed_paths)

                del_link = client.delete(
                    "/api/v1/manage/media/library/?storage_path=uploads/videos/escape_link.mp4&force=true",
                    HTTP_X_CSRFTOKEN=csrf,
                )
                self.assertEqual(del_link.status_code, 400)
                self.assertTrue(ext_path.exists())
        finally:
            if link_path is not None and link_path.is_symlink():
                link_path.unlink()
            if ext_path.exists():
                ext_path.unlink()

        # Failed publish must NOT overwrite published content or discard pending draft
        draft_guard = client.patch(
            "/api/v1/manage/editorial-blocks/home-hero-title/",
            {"mode": "draft", "text": "پیش‌نویس محافظت‌شده"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(draft_guard.status_code, 200)
        bad_pub = client.patch(
            "/api/v1/manage/editorial-blocks/home-hero-title/",
            {"mode": "publish", "title": ""},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(bad_pub.status_code, 400)
        after_bad_pub = client.get("/api/v1/manage/editorial-blocks/home-hero-title/").json()
        self.assertTrue(after_bad_pub["has_draft"])
        self.assertEqual(after_bad_pub["draft_text"], "پیش‌نویس محافظت‌شده")
        self.assertEqual(after_bad_pub["text"], "پیش‌نویس تیتر جدید هیرو")

        # Ordinary staff can read site settings, but cannot mutate them (SEC-02)
        self.assertEqual(client.get("/api/v1/manage/site-settings/").status_code, 200)
        self.assertEqual(
            client.patch(
                "/api/v1/manage/site-settings/",
                {"name": "تلاش کارمند عادی"},
                format="json",
                HTTP_X_CSRFTOKEN=csrf,
            ).status_code,
            403,
        )
        self.assertEqual(
            client.put(
                "/api/v1/manage/site-settings/",
                {
                    "name": "تلاش کارمند عادی",
                    "phone": "021-88887777",
                    "address": "تهران",
                    "hours": "۹ تا ۲۲",
                    "instagram": "sinadia",
                },
                format="json",
                HTTP_X_CSRFTOKEN=csrf,
            ).status_code,
            403,
        )

        # Unauthenticated requests are denied
        anon = APIClient()
        self.assertEqual(anon.get("/api/v1/manage/site-settings/").status_code, 403)
        self.assertEqual(anon.patch("/api/v1/manage/site-settings/", {"name": "x"}, format="json").status_code, 403)

        # Authorized non-superuser sales manager can PATCH and PUT site settings; DELETE is 405
        from django.contrib.auth.models import Group

        mgr_user = User.objects.create_user(
            username="site_mgr_user",
            password=self.staff_password,
            is_staff=True,
            is_superuser=False,
        )
        mgr_group, _ = Group.objects.get_or_create(name="sales_manager")
        mgr_user.groups.add(mgr_group)
        mgr_client, mgr_csrf = self._staff_client(mgr_user)

        patch_site = mgr_client.patch(
            "/api/v1/manage/site-settings/",
            {"name": "کافه گالری سینادیا", "phone": "021-88887777", "instagram": "@sinadia.gallery"},
            format="json",
            HTTP_X_CSRFTOKEN=mgr_csrf,
        )
        self.assertEqual(patch_site.status_code, 200)
        self.assertEqual(PublicSiteSettings.objects.count(), 1)
        self.assertEqual(patch_site.json()["settings"]["phone_href"], "tel:+982188887777")
        self.assertEqual(
            patch_site.json()["settings"]["instagram_url"],
            "https://www.instagram.com/sinadia.gallery/",
        )
        put_site = mgr_client.put(
            "/api/v1/manage/site-settings/",
            {
                "name": "کافه گالری سینادیا",
                "phone": "021-88887777",
                "address": "مشهد، بلوار احمدآباد",
                "hours": "۹ تا ۲۳",
                "instagram": "@sinadia.gallery",
            },
            format="json",
            HTTP_X_CSRFTOKEN=mgr_csrf,
        )
        self.assertEqual(put_site.status_code, 200)
        self.assertEqual(
            mgr_client.delete("/api/v1/manage/site-settings/", HTTP_X_CSRFTOKEN=mgr_csrf).status_code,
            405,
        )

        # Public site endpoint reflects updates backward-compatibly
        pub_site = client.get("/api/v1/public/site/").json()
        self.assertEqual(pub_site["settings"]["name"], "کافه گالری سینادیا")
        self.assertEqual(pub_site["editorial_blocks"]["about_home"]["title"], "درباره گالری سینادیا")

    def test_med01_event_action_views_reject_non_object_json_with_400(self):
        client, csrf = self._staff_client()
        create_resp = client.post(
            "/api/v1/manage/events/",
            {
                "status": "published",
                "category_id": self.event_cat.pk,
                "title": "رویداد تست",
                "start_jalali": "1405-09-25",
                "recurrence": "weekly",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(create_resp.status_code, 201)
        series_id = create_resp.json()["id"]

        action_urls = [
            f"/api/v1/manage/events/{series_id}/occurrences/cancel/",
            f"/api/v1/manage/events/{series_id}/occurrences/edit/",
            f"/api/v1/manage/events/{series_id}/edit-future/",
            f"/api/v1/manage/events/{series_id}/stop/",
        ]
        invalid_bodies = ["[]", '"not-an-object"', "null", "123"]
        for url in action_urls:
            for raw_body in invalid_bodies:
                with self.subTest(url=url, body=raw_body):
                    resp = client.post(
                        url,
                        data=raw_body,
                        content_type="application/json",
                        HTTP_X_CSRFTOKEN=csrf,
                    )
                    self.assertEqual(resp.status_code, 400)

    def test_med04_category_delete_protected_error_race_returns_409(self):
        client, csrf = self._staff_client()
        empty_menu_cat = MenuCategory.objects.create(name="دسته موقت منو", position=99)
        empty_event_cat = EventCategory.objects.create(name="دسته موقت رویداد", position=99)

        with patch.object(MenuCategory, "delete", side_effect=ProtectedError("race", set())):
            resp = client.delete(
                f"/api/v1/manage/menu-categories/{empty_menu_cat.pk}/",
                HTTP_X_CSRFTOKEN=csrf,
            )
            self.assertEqual(resp.status_code, 409)
        self.assertTrue(MenuCategory.objects.filter(pk=empty_menu_cat.pk).exists())

        with patch.object(EventCategory, "delete", side_effect=ProtectedError("race", set())):
            resp = client.delete(
                f"/api/v1/manage/event-categories/{empty_event_cat.pk}/",
                HTTP_X_CSRFTOKEN=csrf,
            )
            self.assertEqual(resp.status_code, 409)
        self.assertTrue(EventCategory.objects.filter(pk=empty_event_cat.pk).exists())


class ManagementPostgreSQLConcurrencyTests(TransactionTestCase):
    """Real multi-connection PostgreSQL concurrency tests for MED-02, MED-03, MED-04."""

    def setUp(self):
        cache.clear()
        self.staff_password = "Sinadia-Concurrency-Pass-2026!"
        self.staff = User.objects.create_user(
            username="concurrent_staff",
            password=self.staff_password,
            is_staff=True,
            is_active=True,
        )

    def tearDown(self):
        cache.clear()

    def _run_two_concurrent(self, fn_a, fn_b):
        barrier = threading.Barrier(2)
        results = [None, None]
        errors = [None, None]
        backend_pids = [None, None]

        def worker(idx, fn):
            try:
                connections.close_all()
                client = APIClient()
                client.force_login(self.staff)
                if connection.vendor == "postgresql":
                    with connection.cursor() as cursor:
                        cursor.execute("SELECT pg_backend_pid()")
                        backend_pids[idx] = cursor.fetchone()[0]
                barrier.wait(timeout=10)
                results[idx] = fn(client)
            except BaseException as exc:  # pragma: no cover
                errors[idx] = exc
            finally:
                connections.close_all()

        t1 = threading.Thread(target=worker, args=(0, fn_a))
        t2 = threading.Thread(target=worker, args=(1, fn_b))
        t1.start()
        t2.start()
        t1.join(timeout=20)
        t2.join(timeout=20)
        self.assertFalse(t1.is_alive(), "Worker 0 timed out (possible deadlock)")
        self.assertFalse(t2.is_alive(), "Worker 1 timed out (possible deadlock)")
        self.assertIsNone(errors[0], f"Worker 0 raised: {errors[0]!r}")
        self.assertIsNone(errors[1], f"Worker 1 raised: {errors[1]!r}")
        if connection.vendor == "postgresql":
            self.assertIsNotNone(backend_pids[0])
            self.assertIsNotNone(backend_pids[1])
            self.assertNotEqual(
                backend_pids[0],
                backend_pids[1],
                f"Workers unexpectedly shared PostgreSQL backend PID {backend_pids[0]}",
            )
        return results[0], results[1]

    def test_med02_concurrent_auto_position_on_empty_table(self):
        self.assertEqual(MenuCategory.objects.count(), 0)
        r1, r2 = self._run_two_concurrent(
            lambda c: c.post("/api/v1/manage/menu-categories/", {"name": "دسته اول"}, format="json"),
            lambda c: c.post("/api/v1/manage/menu-categories/", {"name": "دسته دوم"}, format="json"),
        )
        self.assertEqual(r1.status_code, 201, r1.content)
        self.assertEqual(r2.status_code, 201, r2.content)
        positions = sorted(MenuCategory.objects.values_list("position", flat=True))
        self.assertEqual(positions, [1, 2])

    def test_med02_concurrent_auto_position_same_scope_non_empty(self):
        cat = MenuCategory.objects.create(name="قهوه", position=1)
        MenuItem.objects.create(category=cat, name="اسپرسو", price_toman=190000, position=1)
        r1, r2 = self._run_two_concurrent(
            lambda c: c.post(
                "/api/v1/manage/menu-items/",
                {"category_id": cat.pk, "name": "لاته", "price_toman": 210000},
                format="json",
            ),
            lambda c: c.post(
                "/api/v1/manage/menu-items/",
                {"category_id": cat.pk, "name": "موکا", "price_toman": 220000},
                format="json",
            ),
        )
        self.assertEqual(r1.status_code, 201, r1.content)
        self.assertEqual(r2.status_code, 201, r2.content)
        positions = sorted(MenuItem.objects.values_list("position", flat=True))
        self.assertEqual(positions, [1, 2, 3])

    def test_med02_concurrent_auto_position_independent_scopes(self):
        r1, r2 = self._run_two_concurrent(
            lambda c: c.post(
                "/api/v1/manage/gallery-collections/",
                {
                    "name": "شال",
                    "title": "شال زنانه",
                    "audience": "women",
                    "category_key": "scarf",
                    "status": "published",
                },
                format="json",
            ),
            lambda c: c.post(
                "/api/v1/manage/gallery-collections/",
                {
                    "name": "پیراهن",
                    "title": "پیراهن مردانه",
                    "audience": "men",
                    "category_key": "shirt",
                    "status": "published",
                },
                format="json",
            ),
        )
        self.assertEqual(r1.status_code, 201, r1.content)
        self.assertEqual(r2.status_code, 201, r2.content)
        self.assertEqual(r1.json()["position"], 1)
        self.assertEqual(r2.json()["position"], 1)

    def test_med03_concurrent_homepage_favorites_put_empty_and_non_empty(self):
        cat = MenuCategory.objects.create(name="قهوه", position=1)
        i1 = MenuItem.objects.create(category=cat, name="آیتم ۱", price_toman=190000, position=1)
        i2 = MenuItem.objects.create(category=cat, name="آیتم ۲", price_toman=200000, position=2)
        i3 = MenuItem.objects.create(category=cat, name="آیتم ۳", price_toman=210000, position=3)

        payload_a = {"coffee": [i1.pk, i2.pk], "cold": [i3.pk], "tea": []}
        payload_b = {"coffee": [i3.pk], "cold": [], "tea": [i2.pk, i1.pk]}

        # 1) Empty initial table
        self.assertEqual(HomepageFavorite.objects.count(), 0)
        r1, r2 = self._run_two_concurrent(
            lambda c: c.put("/api/v1/manage/homepage-favorites/", payload_a, format="json"),
            lambda c: c.put("/api/v1/manage/homepage-favorites/", payload_b, format="json"),
        )
        self.assertEqual(r1.status_code, 200, r1.content)
        self.assertEqual(r2.status_code, 200, r2.content)

        final_empty = {g: list(HomepageFavorite.objects.filter(group=g).order_by("position").values_list("item_id", flat=True)) for g in ("coffee", "cold", "tea")}
        self.assertIn(final_empty, [payload_a, payload_b])

        # 2) Non-empty initial table
        r3, r4 = self._run_two_concurrent(
            lambda c: c.put("/api/v1/manage/homepage-favorites/", payload_a, format="json"),
            lambda c: c.put("/api/v1/manage/homepage-favorites/", payload_b, format="json"),
        )
        self.assertEqual(r3.status_code, 200, r3.content)
        self.assertEqual(r4.status_code, 200, r4.content)
        final_non_empty = {g: list(HomepageFavorite.objects.filter(group=g).order_by("position").values_list("item_id", flat=True)) for g in ("coffee", "cold", "tea")}
        self.assertIn(final_non_empty, [payload_a, payload_b])

    def test_med04_concurrent_child_insert_vs_category_delete(self):
        cat = MenuCategory.objects.create(name="دسته هم‌زمان", position=1)
        r_del, r_ins = self._run_two_concurrent(
            lambda c: c.delete(f"/api/v1/manage/menu-categories/{cat.pk}/"),
            lambda c: c.post(
                "/api/v1/manage/menu-items/",
                {"category_id": cat.pk, "name": "آیتم هم‌زمان", "price_toman": 190000},
                format="json",
            ),
        )
        self.assertNotEqual(r_del.status_code, 500)
        self.assertNotEqual(r_ins.status_code, 500)
        if r_del.status_code == 200:
            self.assertEqual(r_ins.status_code, 400)
            self.assertFalse(MenuCategory.objects.filter(pk=cat.pk).exists())
            self.assertEqual(MenuItem.objects.count(), 0)
        else:
            self.assertEqual(r_del.status_code, 409)
            self.assertEqual(r_ins.status_code, 201)
            self.assertTrue(MenuCategory.objects.filter(pk=cat.pk).exists())
            self.assertEqual(MenuItem.objects.filter(category_id=cat.pk).count(), 1)

    def test_patch_menu_item_category_vs_target_category_delete(self):
        cat_old = MenuCategory.objects.create(name="دسته قدیم", position=1)
        cat_target = MenuCategory.objects.create(name="دسته مقصد", position=2)
        item = MenuItem.objects.create(category=cat_old, name="آیتم جابه‌جایی", price_toman=190000, position=1)

        r_patch, r_del = self._run_two_concurrent(
            lambda c: c.patch(
                f"/api/v1/manage/menu-items/{item.pk}/",
                {"category_id": cat_target.pk},
                format="json",
            ),
            lambda c: c.delete(f"/api/v1/manage/menu-categories/{cat_target.pk}/"),
        )
        self.assertNotEqual(r_patch.status_code, 500)
        self.assertNotEqual(r_del.status_code, 500)
        item.refresh_from_db()
        # No orphaned FK: item's category always exists
        self.assertTrue(MenuCategory.objects.filter(pk=item.category_id).exists())
        if r_del.status_code == 200:
            self.assertEqual(r_patch.status_code, 400)
            self.assertEqual(item.category_id, cat_old.pk)
            self.assertFalse(MenuCategory.objects.filter(pk=cat_target.pk).exists())
        else:
            self.assertEqual(r_del.status_code, 409)
            self.assertEqual(r_patch.status_code, 200)
            self.assertEqual(item.category_id, cat_target.pk)
            self.assertTrue(MenuCategory.objects.filter(pk=cat_target.pk).exists())

    def test_patch_menu_item_position_vs_concurrent_reorder_and_create(self):
        cat = MenuCategory.objects.create(name="قهوه", position=1)
        i1 = MenuItem.objects.create(category=cat, name="آیتم اول", price_toman=190000, position=1)
        i2 = MenuItem.objects.create(category=cat, name="آیتم دوم", price_toman=200000, position=2)

        # PATCH position vs concurrent reorder
        r_patch, r_reorder = self._run_two_concurrent(
            lambda c: c.patch(f"/api/v1/manage/menu-items/{i1.pk}/", {"position": 10}, format="json"),
            lambda c: c.post("/api/v1/manage/menu-items/reorder/", {"ids": [i2.pk, i1.pk]}, format="json"),
        )
        self.assertNotEqual(r_patch.status_code, 500)
        self.assertNotEqual(r_reorder.status_code, 500)
        positions = list(MenuItem.objects.values_list("position", flat=True))
        self.assertEqual(len(positions), len(set(positions)))

        # PATCH position to next slot vs concurrent auto-position POST create
        max_pos = max(positions)
        r_patch2, r_create = self._run_two_concurrent(
            lambda c: c.patch(f"/api/v1/manage/menu-items/{i2.pk}/", {"position": max_pos + 1}, format="json"),
            lambda c: c.post(
                "/api/v1/manage/menu-items/",
                {"category_id": cat.pk, "name": "آیتم جدید", "price_toman": 210000},
                format="json",
            ),
        )
        self.assertNotEqual(r_patch2.status_code, 500)
        self.assertNotEqual(r_create.status_code, 500)
        self.assertIn(r_patch2.status_code, {200, 400})
        self.assertEqual(r_create.status_code, 201)
        final_positions = list(MenuItem.objects.values_list("position", flat=True))
        self.assertEqual(len(final_positions), len(set(final_positions)))

    def test_patch_event_series_category_vs_target_category_delete(self):
        cat_old = EventCategory.objects.create(name="موسیقی", position=1)
        cat_target = EventCategory.objects.create(name="تئاتر", position=2)
        series = EventSeries.objects.create(status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=series,
            category=cat_old,
            revision=1,
            title="شب هنر",
            start_on=date(2026, 12, 20),
            recurrence=EventSchedule.Recurrence.ONCE,
        )

        r_patch, r_del = self._run_two_concurrent(
            lambda c: c.patch(
                f"/api/v1/manage/events/{series.pk}/",
                {"category_id": cat_target.pk},
                format="json",
            ),
            lambda c: c.delete(f"/api/v1/manage/event-categories/{cat_target.pk}/"),
        )
        self.assertNotEqual(r_patch.status_code, 500)
        self.assertNotEqual(r_del.status_code, 500)
        sched = EventSchedule.objects.get(series=series, revision=1)
        self.assertTrue(EventCategory.objects.filter(pk=sched.category_id).exists())
        if r_del.status_code == 200:
            self.assertEqual(r_patch.status_code, 400)
            self.assertEqual(sched.category_id, cat_old.pk)
            self.assertFalse(EventCategory.objects.filter(pk=cat_target.pk).exists())
        else:
            self.assertEqual(r_del.status_code, 409)
            self.assertEqual(r_patch.status_code, 200)
            self.assertEqual(sched.category_id, cat_target.pk)
            self.assertTrue(EventCategory.objects.filter(pk=cat_target.pk).exists())

    def test_patch_menu_category_position_vs_reorder(self):
        c1 = MenuCategory.objects.create(name="دسته ۱", position=1)
        c2 = MenuCategory.objects.create(name="دسته ۲", position=2)

        r_patch, r_reorder = self._run_two_concurrent(
            lambda c: c.patch(f"/api/v1/manage/menu-categories/{c1.pk}/", {"position": 5}, format="json"),
            lambda c: c.post("/api/v1/manage/menu-categories/reorder/", {"ids": [c2.pk, c1.pk]}, format="json"),
        )
        self.assertNotEqual(r_patch.status_code, 500)
        self.assertNotEqual(r_reorder.status_code, 500)
        self.assertEqual(r_patch.status_code, 200)
        self.assertEqual(r_reorder.status_code, 200)
        positions = list(MenuCategory.objects.values_list("position", flat=True))
        self.assertEqual(len(positions), len(set(positions)))

    def test_patch_event_category_position_vs_reorder(self):
        c1 = EventCategory.objects.create(name="دسته رویداد ۱", position=1)
        c2 = EventCategory.objects.create(name="دسته رویداد ۲", position=2)

        r_patch, r_reorder = self._run_two_concurrent(
            lambda c: c.patch(f"/api/v1/manage/event-categories/{c1.pk}/", {"position": 5}, format="json"),
            lambda c: c.post("/api/v1/manage/event-categories/reorder/", {"ids": [c2.pk, c1.pk]}, format="json"),
        )
        self.assertNotEqual(r_patch.status_code, 500)
        self.assertNotEqual(r_reorder.status_code, 500)
        self.assertEqual(r_patch.status_code, 200)
        self.assertEqual(r_reorder.status_code, 200)
        positions = list(EventCategory.objects.values_list("position", flat=True))
        self.assertEqual(len(positions), len(set(positions)))

    def test_patch_gallery_collection_audience_vs_reorder_and_audience_change(self):
        w1 = GalleryCollection.objects.create(
            name="شال", title="شال", audience=GalleryCollection.Audience.WOMEN,
            category_key="scarf", status=GalleryCollection.Status.PUBLISHED, position=1,
        )
        w2 = GalleryCollection.objects.create(
            name="مانتو", title="مانتو", audience=GalleryCollection.Audience.WOMEN,
            category_key="coat", status=GalleryCollection.Status.PUBLISHED, position=2,
        )
        m1 = GalleryCollection.objects.create(
            name="پیراهن", title="پیراهن", audience=GalleryCollection.Audience.MEN,
            category_key="shirt", status=GalleryCollection.Status.PUBLISHED, position=1,
        )

        # Audience move (women -> men) vs concurrent reorder on women
        r_move, r_reorder = self._run_two_concurrent(
            lambda c: c.patch(
                f"/api/v1/manage/gallery-collections/{w1.pk}/",
                {"audience": GalleryCollection.Audience.MEN},
                format="json",
            ),
            lambda c: c.post(
                "/api/v1/manage/gallery-collections/reorder/",
                {"audience": GalleryCollection.Audience.WOMEN, "ids": [w2.pk, w1.pk]},
                format="json",
            ),
        )
        self.assertNotEqual(r_move.status_code, 500)
        self.assertNotEqual(r_reorder.status_code, 500)
        self.assertEqual(r_move.status_code, 200)
        self.assertIn(r_reorder.status_code, {200, 400})

        # Concurrent audience change of two collections into opposite buckets
        r_a, r_b = self._run_two_concurrent(
            lambda c: c.patch(
                f"/api/v1/manage/gallery-collections/{w2.pk}/",
                {"audience": GalleryCollection.Audience.MEN},
                format="json",
            ),
            lambda c: c.patch(
                f"/api/v1/manage/gallery-collections/{m1.pk}/",
                {"audience": GalleryCollection.Audience.WOMEN},
                format="json",
            ),
        )
        self.assertEqual(r_a.status_code, 200)
        self.assertEqual(r_b.status_code, 200)
        for aud in GalleryCollection.Audience.values:
            pos_list = list(GalleryCollection.objects.filter(audience=aud).values_list("position", flat=True))
            self.assertEqual(len(pos_list), len(set(pos_list)))
