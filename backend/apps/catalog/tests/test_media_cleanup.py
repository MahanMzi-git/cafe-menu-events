"""Comprehensive PostgreSQL tests for quarantine-first abandoned media cleanup (PR06 / D10)."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone as dt_timezone
import io
import json
import os
from pathlib import Path
import tempfile
from unittest.mock import patch

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import DatabaseError
from django.test import TestCase, override_settings

from apps.catalog.media_cleanup import (
    MANIFEST_FILENAME,
    MediaCleanupConfigError,
    MediaCleanupDatabaseError,
    MediaCleanupSafetyError,
    run_purge_quarantine,
    run_quarantine_cleanup,
)
from apps.catalog.models import (
    EventCategory,
    EventOccurrenceException,
    EventSchedule,
    EventSeries,
    GalleryCollection,
    GalleryItem,
    MenuCategory,
    MenuItem,
)


class MediaCleanupTests(TestCase):
    def setUp(self):
        self.base_tmp = tempfile.TemporaryDirectory(prefix="sinadia_pr06_cleanup_")
        self.root = Path(self.base_tmp.name).resolve()
        self.media_root = self.root / "media"
        self.quarantine_root = self.root / "quarantine"
        self.media_root.mkdir(parents=True, exist_ok=True)
        self.quarantine_root.mkdir(parents=True, exist_ok=True)

        self.settings_override = override_settings(
            MEDIA_ROOT=self.media_root,
            MEDIA_URL="/media/",
            MEDIA_QUARANTINE_ROOT=None,
        )
        self.settings_override.enable()

        self.now = datetime(2026, 12, 15, 12, 0, 0, tzinfo=dt_timezone.utc)
        self.menu_cat = MenuCategory.objects.create(legacy_id="coffee", name="قهوه", position=1)
        self.event_cat = EventCategory.objects.create(legacy_id="reading", name="رویداد", position=1)

    def tearDown(self):
        self.settings_override.disable()
        self.base_tmp.cleanup()

    def _write_upload(self, rel_path: str, *, age_hours: float, content: bytes = b"fake-jpeg-bytes") -> Path:
        full_path = self.media_root / rel_path
        full_path.parent.mkdir(parents=True, exist_ok=True)
        full_path.write_bytes(content)
        mtime = (self.now - timedelta(hours=age_hours)).timestamp()
        os.utime(full_path, (mtime, mtime))
        return full_path

    # ------------------------------------------------------------------
    # 1. All 5 DB Reference Locations & 72h Grace Protection
    # ------------------------------------------------------------------

    def test_preserves_all_five_database_reference_locations_and_recent_uploads(self):
        p_menu = "uploads/2026/12/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg"
        p_sched_active = "uploads/2026/12/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.png"
        p_sched_retired = "uploads/2026/12/cccccccccccccccccccccccccccccccc.webp"
        p_override = "uploads/2026/12/dddddddddddddddddddddddddddddddd.jpg"
        p_gallery_col = "uploads/2026/12/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee.webp"
        p_gallery_item = "uploads/2026/12/ffffffffffffffffffffffffffffffff.png"
        p_recent_unused = "uploads/2026/12/11111111111111111111111111111111.jpg"
        p_abandoned_old = "uploads/2026/12/22222222222222222222222222222222.jpg"

        for rel in (
            p_menu,
            p_sched_active,
            p_sched_retired,
            p_override,
            p_gallery_col,
            p_gallery_item,
            p_abandoned_old,
        ):
            self._write_upload(rel, age_hours=100, content=f"bytes:{rel}".encode())
        self._write_upload(p_recent_unused, age_hours=48, content=b"recent-upload")

        # 1. MenuItem.image
        MenuItem.objects.create(
            category=self.menu_cat,
            name="اسپرسو",
            price_toman=190000,
            image=f"/media/{p_menu}",
            position=1,
        )

        # 2. EventSchedule.image (both active AND retired revisions on hidden/published series)
        series = EventSeries.objects.create(status=EventSeries.Status.HIDDEN)
        EventSchedule.objects.create(
            series=series,
            category=self.event_cat,
            revision=1,
            title="نسخه آرشیوشده",
            start_on=date(2026, 11, 1),
            recurrence=EventSchedule.Recurrence.WEEKLY,
            weekday=date(2026, 11, 1).weekday(),
            image=f"/media/{p_sched_retired}",
            is_retired=True,
        )
        EventSchedule.objects.create(
            series=series,
            category=self.event_cat,
            revision=2,
            title="نسخه فعال",
            start_on=date(2026, 12, 1),
            recurrence=EventSchedule.Recurrence.WEEKLY,
            weekday=date(2026, 12, 1).weekday(),
            image=f"/media/{p_sched_active}",
            is_retired=False,
        )

        # 3. EventOccurrenceException.overrides["image"]
        EventOccurrenceException.objects.create(
            series=series,
            occurrence_on=date(2026, 12, 8),
            is_cancelled=False,
            overrides={"image": f"/media/{p_override}"},
        )

        # 4. GalleryCollection.image & 5. GalleryItem.image
        collection = GalleryCollection.objects.create(
            audience=GalleryCollection.Audience.WOMEN,
            category_key="necklace",
            name="گردنبند",
            title="گردنبند نقره",
            image=f"/media/{p_gallery_col}",
            status=GalleryCollection.Status.DRAFT,
            position=1,
        )
        GalleryItem.objects.create(
            collection=collection,
            name="آویز دست‌ساز",
            image=f"/media/{p_gallery_item}",
            status=GalleryItem.Status.DRAFT,
            position=1,
        )

        report = run_quarantine_cleanup(
            apply=True,
            require_quarantine=True,
            quarantine_dir=self.quarantine_root,
            min_age_hours=72,
            now=self.now,
        )

        self.assertEqual(report.scanned_files, 8)
        self.assertEqual(report.referenced_files, 6)
        self.assertEqual(report.grace_protected_files, 1)
        self.assertEqual(report.eligible_count, 1)
        self.assertEqual(report.moved_count, 1)
        self.assertEqual(
            report.db_reference_counts,
            {
                "MenuItem.image": 1,
                "EventSchedule.image": 2,
                "EventOccurrenceException.overrides.image": 1,
                "GalleryCollection.image": 1,
                "GalleryItem.image": 1,
            },
        )

        # Every DB-referenced file and the 48h grace-protected file stay intact in MEDIA_ROOT
        for protected_rel in (
            p_menu,
            p_sched_active,
            p_sched_retired,
            p_override,
            p_gallery_col,
            p_gallery_item,
            p_recent_unused,
        ):
            self.assertTrue((self.media_root / protected_rel).exists(), f"Missing protected {protected_rel}")

        # Only the 100h abandoned file moved to external quarantine with manifest
        self.assertFalse((self.media_root / p_abandoned_old).exists())
        self.assertIsNotNone(report.manifest_path)
        manifest = json.loads(Path(report.manifest_path).read_text(encoding="utf-8"))
        self.assertEqual(len(manifest["entries"]), 1)
        self.assertEqual(manifest["entries"][0]["relative_path"], p_abandoned_old)

    # ------------------------------------------------------------------
    # 2. Dry-Run Default & Explicit --apply Gate
    # ------------------------------------------------------------------

    def test_dry_run_is_default_and_apply_requires_explicit_stage(self):
        rel = "uploads/2026/12/33333333333333333333333333333333.jpg"
        upload_file = self._write_upload(rel, age_hours=96)

        # Bare command -> dry-run only
        stdout = io.StringIO()
        call_command("cleanup_abandoned_media", "--json", stdout=stdout)
        dry_payload = json.loads(stdout.getvalue())
        self.assertFalse(dry_payload["apply"])
        self.assertEqual(dry_payload["eligible_count"], 1)
        self.assertEqual(dry_payload["moved_count"], 0)
        self.assertTrue(upload_file.exists())

        # --quarantine without --apply -> still dry-run only
        stdout2 = io.StringIO()
        call_command(
            "cleanup_abandoned_media",
            "--quarantine",
            "--quarantine-dir",
            str(self.quarantine_root),
            "--json",
            stdout=stdout2,
        )
        dry_q = json.loads(stdout2.getvalue())
        self.assertFalse(dry_q["apply"])
        self.assertEqual(dry_q["moved_count"], 0)
        self.assertTrue(upload_file.exists())

        # --apply without --quarantine or --purge-quarantine fails closed
        with self.assertRaises(CommandError):
            call_command("cleanup_abandoned_media", "--apply")

    # ------------------------------------------------------------------
    # 3. External Quarantine Storage & Overlap / Symlink Safety
    # ------------------------------------------------------------------

    def test_refuses_missing_relative_overlapping_or_symlinked_quarantine_directories(self):
        rel = "uploads/2026/12/44444444444444444444444444444444.jpg"
        upload_file = self._write_upload(rel, age_hours=96)
        backend_dir = Path(settings.BASE_DIR).resolve()

        unsafe_targets = [
            ("missing_none", None, MediaCleanupConfigError),
            ("empty_string", "   ", MediaCleanupConfigError),
            ("relative_path", "quarantine-rel", MediaCleanupConfigError),
            ("media_root_dot_quarantine", self.media_root / ".quarantine", MediaCleanupSafetyError),
            ("inside_media_uploads", self.media_root / "uploads" / "q", MediaCleanupSafetyError),
            ("equal_media_root", self.media_root, MediaCleanupSafetyError),
            ("parent_containing_media_root", self.root, MediaCleanupSafetyError),
            ("equal_base_dir", backend_dir, MediaCleanupSafetyError),
            ("inside_base_dir", backend_dir / "quarantine", MediaCleanupSafetyError),
        ]

        for label, bad_dir, expected_exc in unsafe_targets:
            with self.subTest(case=label):
                with self.assertRaises(expected_exc):
                    run_quarantine_cleanup(
                        apply=True,
                        require_quarantine=True,
                        quarantine_dir=bad_dir,
                        now=self.now,
                    )
                self.assertTrue(upload_file.exists(), f"File unexpectedly moved for {label}")

        # Symlinked quarantine directory is rejected even when targeting an external dir
        with patch.object(Path, "is_symlink", autospec=True) as mock_is_symlink:
            mock_is_symlink.side_effect = lambda p: p == self.quarantine_root
            with self.assertRaises(MediaCleanupSafetyError):
                run_quarantine_cleanup(
                    apply=True,
                    require_quarantine=True,
                    quarantine_dir=self.quarantine_root,
                    now=self.now,
                )
        self.assertTrue(upload_file.exists())

    # ------------------------------------------------------------------
    # 4. 72h Unused + 72h Quarantine Retention & Separate Purge Stage
    # ------------------------------------------------------------------

    def test_two_stage_72h_plus_72h_retention_and_separate_purge(self):
        rel = "uploads/2026/12/55555555555555555555555555555555.webp"
        self._write_upload(rel, age_hours=80, content=b"abandoned-webp-payload")

        # Hard minimums <72h are refused
        with self.assertRaises(MediaCleanupConfigError):
            run_quarantine_cleanup(
                apply=False,
                quarantine_dir=self.quarantine_root,
                min_age_hours=71,
                now=self.now,
            )
        with self.assertRaises(MediaCleanupConfigError):
            run_purge_quarantine(
                apply=False,
                quarantine_dir=self.quarantine_root,
                quarantine_age_hours=71,
                now=self.now,
            )

        # Stage 1: Quarantine after >=72h unused
        q_report = run_quarantine_cleanup(
            apply=True,
            require_quarantine=True,
            quarantine_dir=self.quarantine_root,
            min_age_hours=72,
            now=self.now,
        )
        self.assertEqual(q_report.moved_count, 1)
        self.assertFalse((self.media_root / rel).exists())
        batch_dir = self.quarantine_root / q_report.batch_id
        quarantined_file = batch_dir / rel
        self.assertTrue(quarantined_file.exists())

        # Stage 2 at +48h in quarantine -> still protected (<72h)
        purge_too_early = run_purge_quarantine(
            apply=True,
            quarantine_dir=self.quarantine_root,
            quarantine_age_hours=72,
            now=self.now + timedelta(hours=48),
        )
        self.assertEqual(purge_too_early.grace_protected_files, 1)
        self.assertEqual(purge_too_early.deleted_count, 0)
        self.assertTrue(quarantined_file.exists())

        # Stage 2 dry-run at +73h -> reports eligible, deletes 0
        purge_dry = run_purge_quarantine(
            apply=False,
            quarantine_dir=self.quarantine_root,
            quarantine_age_hours=72,
            now=self.now + timedelta(hours=73),
        )
        self.assertEqual(purge_dry.eligible_count, 1)
        self.assertEqual(purge_dry.deleted_count, 0)
        self.assertTrue(quarantined_file.exists())

        # Stage 2 explicit apply at +73h -> permanently deletes file and empty batch dir
        purge_apply = run_purge_quarantine(
            apply=True,
            quarantine_dir=self.quarantine_root,
            quarantine_age_hours=72,
            now=self.now + timedelta(hours=73),
        )
        self.assertEqual(purge_apply.deleted_count, 1)
        self.assertFalse(quarantined_file.exists())
        self.assertFalse(batch_dir.exists())

    # ------------------------------------------------------------------
    # 5. Mandatory Second Complete 5-Location DB Check Before Purge
    # ------------------------------------------------------------------

    def test_purge_repeats_five_location_db_check_and_refuses_re_referenced_files(self):
        rels = [
            "uploads/2026/12/a1111111111111111111111111111111.jpg",
            "uploads/2026/12/b2222222222222222222222222222222.png",
            "uploads/2026/12/c3333333333333333333333333333333.webp",
            "uploads/2026/12/d4444444444444444444444444444444.jpg",
            "uploads/2026/12/e5555555555555555555555555555555.png",
        ]
        for rel in rels:
            self._write_upload(rel, age_hours=90)

        q_report = run_quarantine_cleanup(
            apply=True,
            require_quarantine=True,
            quarantine_dir=self.quarantine_root,
            now=self.now,
        )
        self.assertEqual(q_report.moved_count, 5)
        batch_dir = self.quarantine_root / q_report.batch_id

        # Simulate DB restore / re-reference across ALL FIVE catalog locations
        MenuItem.objects.create(
            category=self.menu_cat,
            name="آیتم بازیابی‌شده",
            price_toman=190000,
            image=f"/media/{rels[0]}",
            position=1,
        )
        series = EventSeries.objects.create(status=EventSeries.Status.HIDDEN)
        EventSchedule.objects.create(
            series=series,
            category=self.event_cat,
            revision=1,
            title="برنامه بازیابی‌شده",
            start_on=date(2026, 12, 1),
            recurrence=EventSchedule.Recurrence.ONCE,
            image=f"/media/{rels[1]}",
            is_retired=True,
        )
        EventOccurrenceException.objects.create(
            series=series,
            occurrence_on=date(2026, 12, 1),
            overrides={"image": f"/media/{rels[2]}"},
        )
        col = GalleryCollection.objects.create(
            audience=GalleryCollection.Audience.MEN,
            category_key="ring",
            name="انگشتر",
            title="انگشتر نقره",
            image=f"/media/{rels[3]}",
            position=1,
        )
        GalleryItem.objects.create(
            collection=col,
            name="انگشتر بازیابی‌شده",
            image=f"/media/{rels[4]}",
            position=1,
        )

        # Even after 100h in quarantine, second DB check refuses to delete ANY of the 5 files
        purge_report = run_purge_quarantine(
            apply=True,
            quarantine_dir=self.quarantine_root,
            quarantine_age_hours=72,
            now=self.now + timedelta(hours=100),
        )
        self.assertEqual(purge_report.deleted_count, 0)
        self.assertEqual(sorted(purge_report.skipped_referenced), sorted(rels))
        for rel in rels:
            self.assertTrue((batch_dir / rel).exists(), f"Re-referenced file deleted unexpectedly: {rel}")

    # ------------------------------------------------------------------
    # 6. DB Failure Abort, Circuit Breaker, Manifest Traversal & Setting Support
    # ------------------------------------------------------------------

    def test_database_failure_aborts_quarantine_and_purge_with_zero_mutations(self):
        rel = "uploads/2026/12/66666666666666666666666666666666.jpg"
        upload_file = self._write_upload(rel, age_hours=96)

        with patch.object(MenuItem.objects, "exclude", side_effect=DatabaseError("db unavailable")):
            with self.assertRaises(MediaCleanupDatabaseError):
                run_quarantine_cleanup(
                    apply=True,
                    require_quarantine=True,
                    quarantine_dir=self.quarantine_root,
                    now=self.now,
                )
        self.assertTrue(upload_file.exists())

        # Move normally, then fail DB during purge -> quarantined file remains untouched
        q_report = run_quarantine_cleanup(
            apply=True,
            require_quarantine=True,
            quarantine_dir=self.quarantine_root,
            now=self.now,
        )
        q_file = self.quarantine_root / q_report.batch_id / rel
        with patch.object(GalleryItem.objects, "exclude", side_effect=DatabaseError("db unavailable")):
            with self.assertRaises(MediaCleanupDatabaseError):
                run_purge_quarantine(
                    apply=True,
                    quarantine_dir=self.quarantine_root,
                    now=self.now + timedelta(hours=80),
                )
        self.assertTrue(q_file.exists())

    def test_circuit_breaker_blocks_large_batches_until_explicitly_overridden(self):
        rels = [
            f"uploads/2026/12/{idx:032x}.jpg"
            for idx in (10, 11, 12)
        ]
        for rel in rels:
            self._write_upload(rel, age_hours=96)

        # Dry-run succeeds with circuit-breaker warning and 0 moves
        dry = run_quarantine_cleanup(
            apply=False,
            require_quarantine=True,
            quarantine_dir=self.quarantine_root,
            max_files=2,
            now=self.now,
        )
        self.assertEqual(dry.eligible_count, 3)
        self.assertEqual(dry.moved_count, 0)
        self.assertTrue(any("Circuit breaker" in w for w in dry.warnings))

        # Apply aborts with 0 files moved
        with self.assertRaises(MediaCleanupSafetyError):
            run_quarantine_cleanup(
                apply=True,
                require_quarantine=True,
                quarantine_dir=self.quarantine_root,
                max_files=2,
                now=self.now,
            )
        for rel in rels:
            self.assertTrue((self.media_root / rel).exists())

        # Explicit allow_large_batch proceeds
        moved = run_quarantine_cleanup(
            apply=True,
            require_quarantine=True,
            quarantine_dir=self.quarantine_root,
            max_files=2,
            allow_large_batch=True,
            now=self.now,
        )
        self.assertEqual(moved.moved_count, 3)

        # Same circuit breaker guards permanent purge
        with self.assertRaises(MediaCleanupSafetyError):
            run_purge_quarantine(
                apply=True,
                quarantine_dir=self.quarantine_root,
                max_files=2,
                now=self.now + timedelta(hours=80),
            )
        batch_dir = self.quarantine_root / moved.batch_id
        for rel in rels:
            self.assertTrue((batch_dir / rel).exists())

    def test_tampered_manifest_path_traversal_refuses_purge(self):
        outside_file = self.root / "do-not-delete.txt"
        outside_file.write_text("precious", encoding="utf-8")

        bad_batch = self.quarantine_root / "20261201T000000Z-badbatch"
        bad_batch.mkdir(parents=True, exist_ok=True)
        (bad_batch / MANIFEST_FILENAME).write_text(
            json.dumps(
                {
                    "version": 1,
                    "batch_id": bad_batch.name,
                    "entries": [
                        {
                            "relative_path": "uploads/2026/12/../../do-not-delete.txt",
                            "quarantined_relpath": "../../do-not-delete.txt",
                            "quarantined_at_utc": (self.now - timedelta(hours=100)).isoformat(),
                        }
                    ],
                }
            ),
            encoding="utf-8",
        )

        with self.assertRaises(MediaCleanupSafetyError):
            run_purge_quarantine(
                apply=True,
                quarantine_dir=self.quarantine_root,
                now=self.now,
            )
        self.assertTrue(outside_file.exists())

    def test_management_command_reads_django_media_quarantine_root_setting(self):
        rel = "uploads/2026/12/77777777777777777777777777777777.jpg"
        upload_file = self._write_upload(rel, age_hours=96)
        with override_settings(MEDIA_QUARANTINE_ROOT=self.quarantine_root):
            stdout = io.StringIO()
            call_command(
                "cleanup_abandoned_media",
                "--quarantine",
                "--apply",
                "--json",
                stdout=stdout,
            )
            payload = json.loads(stdout.getvalue())
            self.assertTrue(payload["apply"])
            self.assertEqual(payload["moved_count"], 1)
            self.assertEqual(payload["quarantine_root"], str(self.quarantine_root))
            self.assertFalse(upload_file.exists())

    # ------------------------------------------------------------------
    # 7. PR06-AUD-MED-01: Per-File Final 5-Location DB Recheck Before Unlink
    # ------------------------------------------------------------------

    def test_pr06_aud_med_01_reference_created_after_initial_scan_skips_file_and_purges_others(self):
        from apps.catalog import media_cleanup as mc

        rel_1 = "uploads/2026/12/aa000000000000000000000000000001.jpg"
        rel_2 = "uploads/2026/12/aa000000000000000000000000000002.jpg"
        rel_3 = "uploads/2026/12/aa000000000000000000000000000003.jpg"
        for rel in (rel_1, rel_2, rel_3):
            self._write_upload(rel, age_hours=96)

        q_report = run_quarantine_cleanup(
            apply=True,
            require_quarantine=True,
            quarantine_dir=self.quarantine_root,
            now=self.now,
        )
        self.assertEqual(q_report.moved_count, 3)
        batch_dir = self.quarantine_root / q_report.batch_id

        # Simulate a DB reference to rel_2 being created AFTER the initial purge scan (call #1)
        # and AFTER rel_1's per-file check (call #2), right before rel_2's per-file check (call #3).
        real_collect = mc.collect_referenced_upload_paths
        call_count = {"n": 0}

        def _collect_with_mid_run_reference(media_url=None):
            call_count["n"] += 1
            if call_count["n"] == 3:
                MenuItem.objects.create(
                    category=self.menu_cat,
                    name="آیتم ایجادشده حین پاک‌سازی",
                    price_toman=190000,
                    image=f"/media/{rel_2}",
                    position=1,
                )
            return real_collect(media_url)

        with patch.object(mc, "collect_referenced_upload_paths", side_effect=_collect_with_mid_run_reference):
            purge_report = run_purge_quarantine(
                apply=True,
                quarantine_dir=self.quarantine_root,
                quarantine_age_hours=72,
                now=self.now + timedelta(hours=80),
            )

        # 1 initial scan + 3 per-file checks = 4 complete five-location DB checks
        self.assertEqual(call_count["n"], 4)
        self.assertEqual(purge_report.deleted_count, 2)
        self.assertEqual(purge_report.skipped_referenced, [rel_2])
        self.assertTrue(any(rel_2 in w for w in purge_report.warnings))

        # Unreferenced rel_1 and rel_3 are purged; newly referenced rel_2 stays intact in quarantine & manifest
        self.assertFalse((batch_dir / rel_1).exists())
        self.assertTrue((batch_dir / rel_2).exists())
        self.assertFalse((batch_dir / rel_3).exists())
        remaining_manifest = json.loads((batch_dir / MANIFEST_FILENAME).read_text(encoding="utf-8"))
        self.assertEqual([e["relative_path"] for e in remaining_manifest["entries"]], [rel_2])

    def test_pr06_aud_med_01_db_failure_during_final_per_file_check_aborts_unverified_candidates(self):
        from apps.catalog import media_cleanup as mc

        rel_1 = "uploads/2026/12/bb000000000000000000000000000001.jpg"
        rel_2 = "uploads/2026/12/bb000000000000000000000000000002.jpg"
        rel_3 = "uploads/2026/12/bb000000000000000000000000000003.jpg"
        for rel in (rel_1, rel_2, rel_3):
            self._write_upload(rel, age_hours=96)

        q_report = run_quarantine_cleanup(
            apply=True,
            require_quarantine=True,
            quarantine_dir=self.quarantine_root,
            now=self.now,
        )
        batch_dir = self.quarantine_root / q_report.batch_id

        # Initial scan (call #1) and rel_1 per-file check (call #2) succeed;
        # rel_2's per-file check (call #3) hits a DB failure -> must abort without deleting rel_2 or rel_3.
        real_collect = mc.collect_referenced_upload_paths
        call_count = {"n": 0}

        def _collect_with_db_failure_on_second_file(media_url=None):
            call_count["n"] += 1
            if call_count["n"] == 3:
                raise MediaCleanupDatabaseError("Simulated DB outage during final pre-delete check.")
            return real_collect(media_url)

        with patch.object(mc, "collect_referenced_upload_paths", side_effect=_collect_with_db_failure_on_second_file):
            with self.assertRaises(MediaCleanupDatabaseError):
                run_purge_quarantine(
                    apply=True,
                    quarantine_dir=self.quarantine_root,
                    quarantine_age_hours=72,
                    now=self.now + timedelta(hours=80),
                )

        # rel_1 was verified and deleted; rel_2 (failed check) and rel_3 (unverified) remain untouched!
        self.assertFalse((batch_dir / rel_1).exists())
        self.assertTrue((batch_dir / rel_2).exists())
        self.assertTrue((batch_dir / rel_3).exists())
        # Manifest was flushed in finally: still tracks exact remaining files [rel_2, rel_3]
        remaining_manifest = json.loads((batch_dir / MANIFEST_FILENAME).read_text(encoding="utf-8"))
        self.assertEqual([e["relative_path"] for e in remaining_manifest["entries"]], [rel_2, rel_3])
