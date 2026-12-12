from datetime import date, time, timedelta

from django.core.exceptions import ValidationError
from django.test import TestCase

from apps.catalog.models import EventCategory, EventOccurrenceException, EventSchedule, EventSeries
from apps.catalog.recurrence import (
    cancel_occurrence,
    edit_entire_series,
    edit_occurrence,
    edit_selected_and_future,
    enumerate_occurrences,
    stop_future_occurrences,
    unstop_future_occurrences,
)


class RecurrenceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.category = EventCategory.objects.create(name="Music", position=0)

    def setUp(self):
        self.series = EventSeries.objects.create()
        self.anchor = date(2026, 12, 3)  # Thursday, Python weekday 3.
        self.schedule = EventSchedule.objects.create(
            series=self.series,
            category=self.category,
            title="Weekly music",
            start_on=self.anchor,
            recurrence="weekly",
            weekday=3,
        )

    def occurrences(self, weeks=4, **kwargs):
        self.series.refresh_from_db()
        return enumerate_occurrences(self.series, self.anchor, self.anchor + timedelta(weeks=weeks), **kwargs)

    def test_weekly_indefinite_evaluation_is_bounded_and_never_creates_rows(self):
        actual = self.occurrences()
        self.assertEqual([x.occurrence_on for x in actual], [self.anchor + timedelta(weeks=i) for i in range(5)])
        self.assertEqual(EventSchedule.objects.count(), 1)
        self.assertEqual(EventOccurrenceException.objects.count(), 0)
        with self.assertRaises(ValidationError):
            enumerate_occurrences(self.series, self.anchor, self.anchor + timedelta(days=367))
        with self.assertRaises(ValidationError):
            self.occurrences(max_occurrences=2)
        for limit in (0, 501):
            with self.subTest(limit=limit), self.assertRaises(ValidationError):
                self.occurrences(max_occurrences=limit)
        with self.assertRaises(ValidationError):
            enumerate_occurrences(self.series, self.anchor + timedelta(days=1), self.anchor)

    def test_query_far_in_future_keeps_weekday_and_has_no_materialization(self):
        starts_on = date(2100, 1, 1)
        actual = enumerate_occurrences(self.series, starts_on, starts_on + timedelta(days=20))
        self.assertTrue(actual)
        self.assertTrue(all(item.occurrence_on.weekday() == 3 for item in actual))
        self.assertEqual(EventSchedule.objects.count(), 1)

    def test_optional_recurrence_end_is_inclusive(self):
        self.schedule.recurrence_end_on = self.anchor + timedelta(weeks=2)
        self.schedule.save()
        self.assertEqual(len(self.occurrences()), 3)

    def test_stop_future_preserves_past_schedules_and_exceptions(self):
        cancel_occurrence(self.series, self.anchor)
        stop_future_occurrences(self.series, self.anchor + timedelta(weeks=2))
        actual = self.occurrences()
        self.assertEqual(len(actual), 3)
        self.assertTrue(actual[0].cancelled)
        self.assertEqual(EventSchedule.objects.count(), 1)
        self.assertEqual(EventOccurrenceException.objects.count(), 1)
        with self.assertRaises(ValidationError):
            cancel_occurrence(self.series, self.anchor + timedelta(weeks=3))

    def test_single_cancellation_does_not_cancel_following_weeks(self):
        target = self.anchor + timedelta(weeks=1)
        cancel_occurrence(self.series, target)
        cancel_occurrence(self.series, target)
        actual = self.occurrences()
        self.assertEqual([x.occurrence_on for x in actual if x.cancelled], [target])
        self.assertFalse(actual[2].cancelled)
        self.assertEqual(EventOccurrenceException.objects.count(), 1)

    def test_edit_one_changes_only_that_occurrence_and_keeps_optional_time(self):
        target = self.anchor + timedelta(weeks=1)
        edit_occurrence(self.series, target, title="One special", start_time=time(18, 30), end_on=target + timedelta(days=1))
        actual = self.occurrences()
        self.assertEqual(actual[1].title, "One special")
        self.assertEqual(actual[1].start_time, time(18, 30))
        self.assertEqual(actual[1].end_on, target + timedelta(days=1))
        self.assertEqual(actual[0].title, "Weekly music")
        self.assertIsNone(actual[0].start_time)
        self.assertEqual(actual[2].title, "Weekly music")

    def test_invalid_single_edit_is_atomic_and_off_schedule_is_rejected(self):
        with self.assertRaises(ValidationError):
            edit_occurrence(self.series, self.anchor, end_on="invalid")
        self.assertEqual(EventOccurrenceException.objects.count(), 0)
        with self.assertRaises(ValidationError):
            cancel_occurrence(self.series, self.anchor + timedelta(days=1))
        with self.assertRaises(ValidationError):
            edit_occurrence(self.series, self.anchor, weekday=4)
        for overrides in ({"title": ""}, {"title": None}, {"title": "x" * 201}, {"start_time": "20:00", "end_time": "19:00"}):
            with self.subTest(overrides=overrides), self.assertRaises(ValidationError):
                edit_occurrence(self.series, self.anchor, **overrides)
        self.assertEqual(EventOccurrenceException.objects.count(), 0)
        cancel_occurrence(self.series, self.anchor)
        with self.assertRaises(ValidationError):
            edit_occurrence(self.series, self.anchor, title="Must not restore silently")

    def test_selected_and_future_creates_revision_without_changing_history(self):
        target = self.anchor + timedelta(weeks=2)
        previous_cancel = self.anchor + timedelta(weeks=1)
        cancel_occurrence(self.series, previous_cancel)
        edit_selected_and_future(self.series, target, title="New future")
        actual = self.occurrences()
        self.assertEqual([x.title for x in actual], ["Weekly music", "Weekly music", "New future", "New future", "New future"])
        self.assertTrue(actual[1].cancelled)
        self.schedule.refresh_from_db()
        self.assertEqual(self.schedule.recurrence_end_on, self.anchor + timedelta(weeks=1))
        self.assertFalse(self.schedule.is_retired)
        self.assertEqual(EventSchedule.objects.count(), 2)

    def test_selected_future_preserves_original_optional_end(self):
        self.schedule.recurrence_end_on = self.anchor + timedelta(weeks=4)
        self.schedule.save()
        updated = edit_selected_and_future(self.series, self.anchor + timedelta(weeks=2), title="Remaining")
        self.assertEqual(updated.recurrence_end_on, self.anchor + timedelta(weeks=4))
        self.assertEqual(len(self.occurrences(weeks=8)), 5)

    def test_second_split_before_existing_revision_replaces_tail_without_loss(self):
        edit_selected_and_future(self.series, self.anchor + timedelta(weeks=3), title="First future")
        edit_selected_and_future(self.series, self.anchor + timedelta(weeks=1), title="Revised future")
        actual = self.occurrences()
        self.assertEqual([x.title for x in actual], ["Weekly music"] + ["Revised future"] * 4)
        self.assertEqual(EventSchedule.objects.filter(is_retired=True).count(), 1)

    def test_edit_at_first_occurrence_preserves_original_as_retired_history(self):
        edit_selected_and_future(self.series, self.anchor, title="New")
        self.schedule.refresh_from_db()
        self.assertTrue(self.schedule.is_retired)
        self.assertEqual(self.schedule.title, "Weekly music")
        self.assertTrue(all(x.title == "New" for x in self.occurrences()))

    def test_weekday_change_keeps_selected_occurrence_and_new_future_weekday(self):
        selected = self.anchor + timedelta(weeks=1)
        edit_selected_and_future(self.series, selected, weekday=4)
        actual = self.occurrences(weeks=3)
        self.assertEqual([x.occurrence_on for x in actual], [self.anchor, selected, selected + timedelta(days=1), selected + timedelta(days=8)])

    def test_entire_series_edit_updates_past_and_future_and_keeps_single_exceptions(self):
        selected = self.anchor + timedelta(weeks=2)
        edit_selected_and_future(self.series, selected, title="Future only")
        edit_occurrence(self.series, self.anchor, title="Explicit single override")
        edit_entire_series(self.series, title="Every version", start_time=time(19))
        actual = self.occurrences()
        self.assertEqual(actual[0].title, "Explicit single override")
        self.assertTrue(all(x.title == "Every version" for x in actual[1:]))
        self.assertTrue(all(x.start_time == time(19) for x in actual))
        self.assertEqual(set(EventSchedule.objects.values_list("title", flat=True)), {"Every version"})
        with self.assertRaises(ValidationError):
            edit_entire_series(self.series, weekday=4)

    def test_multi_day_duration_moves_with_each_week_and_selected_future_edit(self):
        self.schedule.end_on = self.anchor + timedelta(days=2)
        self.schedule.save()
        edit_selected_and_future(self.series, self.anchor + timedelta(weeks=2), title="New")
        actual = self.occurrences()
        self.assertTrue(all(x.end_on == x.occurrence_on + timedelta(days=2) for x in actual))

    def test_entire_series_rejects_conflicting_existing_override_atomically(self):
        self.schedule.start_time = time(18)
        self.schedule.end_time = time(20)
        self.schedule.save()
        selected = self.anchor + timedelta(weeks=2)
        edit_selected_and_future(self.series, selected, title="Future revision")
        exception = edit_occurrence(self.series, selected, start_time=time(19))
        cancellation = cancel_occurrence(self.series, self.anchor)
        before = list(EventSchedule.objects.order_by("pk").values())
        with self.assertRaises(ValidationError):
            edit_entire_series(self.series, end_time=time(18, 30), title="Must roll back")
        self.assertEqual(list(EventSchedule.objects.order_by("pk").values()), before)
        exception.refresh_from_db()
        cancellation.refresh_from_db()
        self.assertEqual(exception.overrides, {"start_time": "19:00:00"})
        self.assertTrue(cancellation.is_cancelled)
        self.assertEqual(self.occurrences()[2].end_time, time(20))

    def test_future_edit_rejects_conflicting_existing_override_and_restores_history(self):
        self.schedule.start_time = time(18)
        self.schedule.end_time = time(20)
        self.schedule.save()
        selected = self.anchor + timedelta(weeks=2)
        edit_occurrence(self.series, selected, start_time=time(19))
        # The conflict also exists on a later occurrence, not only at the split.
        edit_occurrence(self.series, selected + timedelta(weeks=1), start_time=time(19, 30))
        before = list(EventSchedule.objects.order_by("pk").values())
        overrides_before = list(EventOccurrenceException.objects.order_by("pk").values())
        with self.assertRaises(ValidationError):
            edit_selected_and_future(self.series, selected, end_time=time(18, 30))
        self.assertEqual(list(EventSchedule.objects.order_by("pk").values()), before)
        self.assertEqual(list(EventOccurrenceException.objects.order_by("pk").values()), overrides_before)
        self.assertEqual(self.occurrences()[2].end_time, time(20))

    def test_series_edits_keep_compatible_overrides_and_validate_multi_day_duration(self):
        self.schedule.start_time = time(18)
        self.schedule.end_time = time(20)
        self.schedule.end_on = self.anchor + timedelta(days=1)
        self.schedule.save()
        selected = self.anchor + timedelta(weeks=2)
        # Ending at 17:00 is valid only while the inherited duration spans a day.
        edit_occurrence(self.series, selected, end_time=time(17))
        edit_entire_series(self.series, title="Compatible")
        self.assertEqual(self.occurrences()[2].end_time, time(17))
        self.assertEqual(self.occurrences()[2].end_on, selected + timedelta(days=1))
        with self.assertRaises(ValidationError):
            edit_selected_and_future(self.series, selected, end_on=None)
        self.assertEqual(EventSchedule.objects.count(), 1)
        edit_selected_and_future(self.series, selected, title="Compatible future")
        self.assertEqual(self.occurrences()[2].end_time, time(17))
        self.assertEqual(EventOccurrenceException.objects.count(), 1)

    def test_invalid_future_edit_rolls_back_schedule_cut_and_retirement(self):
        with self.assertRaises(ValidationError):
            edit_selected_and_future(self.series, self.anchor + timedelta(weeks=2), recurrence_end_on=self.anchor)
        self.schedule.refresh_from_db()
        self.assertIsNone(self.schedule.recurrence_end_on)
        self.assertFalse(self.schedule.is_retired)
        self.assertEqual(EventSchedule.objects.count(), 1)

    def test_once_and_undated_legacy_behavior(self):
        self.schedule.recurrence = "once"
        self.schedule.weekday = None
        self.schedule.save()
        self.assertEqual(len(self.occurrences()), 1)
        edit_selected_and_future(self.series, self.anchor, title="One updated event")
        self.assertEqual([x.title for x in self.occurrences()], ["One updated event"])
        EventSchedule.objects.filter(series=self.series, is_retired=False).update(
            start_on=None,
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            date_confirmation_required=True,
            date_confirmation_reason="Year unknown",
        )
        self.assertEqual(self.occurrences(), [])

    def test_edit_entire_series_updates_series_end_date_shortening_and_extending_cleanly(self):
        # Single-revision multi-occurrence weekly series with an initial end date (4 weeks: Dec 3, 10, 17, 24).
        self.schedule.recurrence_end_on = self.anchor + timedelta(weeks=3)
        self.schedule.save(update_fields=("recurrence_end_on",))
        cancel_occurrence(self.series, self.anchor + timedelta(weeks=1))

        # Shortening removes future weeks while preserving earlier occurrences and cancellations.
        edit_entire_series(self.series, recurrence_end_on=self.anchor + timedelta(weeks=2))
        shortened = self.occurrences(weeks=6)
        self.assertEqual(
            [x.occurrence_on for x in shortened],
            [self.anchor + timedelta(weeks=i) for i in range(3)],
        )
        self.assertTrue(shortened[1].cancelled)

        # Extending adds future occurrences up to the updated inclusive end date (and supports indefinite None).
        edit_entire_series(self.series, recurrence_end_on=self.anchor + timedelta(weeks=4))
        extended = self.occurrences(weeks=6)
        self.assertEqual(len(extended), 5)
        edit_entire_series(self.series, recurrence_end_on=None)
        self.assertEqual(len(self.occurrences(weeks=6)), 7)

        # Multi-revision series split at week 2 (Jan-style Rev 1: weeks 0..1, Rev 2: weeks 2..4).
        edit_entire_series(self.series, recurrence_end_on=self.anchor + timedelta(weeks=4))
        edit_selected_and_future(self.series, self.anchor + timedelta(weeks=2), title="Split future")

        # Extending a multi-revision series updates only the active tail without causing Rev 1/Rev 2 overlap.
        edit_entire_series(self.series, recurrence_end_on=self.anchor + timedelta(weeks=6))
        extended_multi = self.occurrences(weeks=8)
        self.assertEqual([x.occurrence_on for x in extended_multi], [self.anchor + timedelta(weeks=i) for i in range(7)])
        self.assertEqual(extended_multi[1].title, "Weekly music")
        self.assertEqual(extended_multi[2].title, "Split future")
        self.schedule.refresh_from_db()
        self.assertEqual(self.schedule.recurrence_end_on, self.anchor + timedelta(weeks=1))

        # Shortening across an existing split retires future revisions past the cutoff and keeps earlier history.
        edit_entire_series(self.series, recurrence_end_on=self.anchor + timedelta(weeks=1))
        shortened_multi = self.occurrences(weeks=8)
        self.assertEqual([x.occurrence_on for x in shortened_multi], [self.anchor, self.anchor + timedelta(weeks=1)])
        retired_tails = EventSchedule.objects.filter(series=self.series, start_on=self.anchor + timedelta(weeks=2))
        self.assertTrue(all(item.is_retired for item in retired_tails))

    def test_edit_entire_series_simultaneous_repeat_shortening_and_end_on_and_stopped_after_preservation(self):
        # Split into Rev 1 (Dec 3) and Rev 2 (Dec 17) so two distinct active anchors initially exist.
        split_at = self.anchor + timedelta(weeks=2)
        edit_selected_and_future(self.series, split_at, title="Phase 2")

        # Shortening recurrence_end_on before Rev 2 retires Rev 2 in the same call,
        # allowing single-anchor end_on duration to apply atomically.
        edit_entire_series(
            self.series,
            recurrence_end_on=self.anchor + timedelta(weeks=1),
            end_on=self.anchor + timedelta(days=1),
        )
        occurrences = self.occurrences(weeks=4)
        self.assertEqual([x.occurrence_on for x in occurrences], [self.anchor, self.anchor + timedelta(weeks=1)])
        self.assertTrue(all(x.end_on == x.occurrence_on + timedelta(days=1) for x in occurrences))

        # Stopped series preserves its stop boundary when recurrence_end_on is shortened earlier
        # (pending explicit owner policy on whether shortening should clear stopped_after).
        edit_entire_series(self.series, recurrence_end_on=self.anchor + timedelta(weeks=4))
        stop_future_occurrences(self.series, self.anchor + timedelta(weeks=3))
        edit_entire_series(self.series, recurrence_end_on=self.anchor + timedelta(weeks=2))
        self.series.refresh_from_db()
        self.assertTrue(self.series.is_stopped)
        self.assertEqual(self.series.stopped_after, self.anchor + timedelta(weeks=3))
        self.assertEqual([x.occurrence_on for x in self.occurrences(weeks=6)], [self.anchor + timedelta(weeks=i) for i in range(3)])

    def test_edit_entire_series_end_on_prevents_multi_revision_corruption_and_rolls_back(self):
        # Single-anchor multi-day update works cleanly and scales retired prior revision at same duration.
        edit_selected_and_future(self.series, self.anchor, title="Single-anchor replacement")
        edit_entire_series(self.series, end_on=self.anchor + timedelta(days=2))
        self.assertTrue(all(x.end_on == x.occurrence_on + timedelta(days=2) for x in self.occurrences()))

        # Splitting into a second active revision at week 2 gives two distinct anchor dates.
        split_at = self.anchor + timedelta(weeks=2)
        edit_selected_and_future(self.series, split_at, title="Phase 2")
        before = list(EventSchedule.objects.order_by("pk").values())

        # Fixed non-null end_on across distinct revision anchors must fail atomically instead of creating a 15-day span.
        with self.assertRaises(ValidationError):
            edit_entire_series(self.series, end_on=split_at + timedelta(days=1), title="Must roll back")
        self.assertEqual(list(EventSchedule.objects.order_by("pk").values()), before)

        # Invalid recurrence_end_on before anchor or invalid type rolls back multi-field edits completely.
        for bad_repeat_end in (self.anchor - timedelta(days=1), "not-a-date", 123):
            with self.subTest(bad_repeat_end=bad_repeat_end), self.assertRaises(ValidationError):
                edit_entire_series(self.series, recurrence_end_on=bad_repeat_end, title="Must roll back")
        self.assertEqual(list(EventSchedule.objects.order_by("pk").values()), before)

        # Conflict between cleared end_on (same-day) and a single-occurrence clock override rolls back.
        edit_entire_series(self.series, start_time=time(18), end_time=time(20))
        edit_occurrence(self.series, split_at, end_time=time(17))
        with self.assertRaises(ValidationError):
            edit_entire_series(self.series, end_on=None, title="Must roll back override conflict")
        self.assertTrue(all(x.end_on == x.occurrence_on + timedelta(days=2) for x in self.occurrences()))
        self.assertEqual(self.occurrences()[2].title, "Phase 2")

    def test_edit_entire_series_rejects_recurrence_end_on_for_once_and_undated_events(self):
        once_series = EventSeries.objects.create(status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=once_series,
            category=self.category,
            title="One-time",
            start_on=self.anchor,
            recurrence=EventSchedule.Recurrence.ONCE,
        )
        with self.assertRaises(ValidationError):
            edit_entire_series(once_series, recurrence_end_on=self.anchor + timedelta(weeks=1))

        legacy_series = EventSeries.objects.create(legacy_id="legacy-no-date", status=EventSeries.Status.HIDDEN)
        EventSchedule.objects.create(
            series=legacy_series,
            category=self.category,
            title="Legacy undated",
            start_on=None,
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            source_date_label="۲۷ آبان",
            date_confirmation_required=True,
            date_confirmation_reason="Year unknown",
        )
        with self.assertRaises(ValidationError):
            edit_entire_series(legacy_series, recurrence_end_on=self.anchor)

    def test_unstop_resumes_stopped_series_idempotently_and_preserves_history(self):
        # Single-occurrence cancel never stops the series.
        single_cancel = self.anchor + timedelta(weeks=1)
        cancel_occurrence(self.series, single_cancel)
        self.series.refresh_from_db()
        self.assertFalse(self.series.is_stopped)
        self.assertIsNone(self.series.stopped_after)
        self.assertFalse(self.occurrences()[2].cancelled)

        # Stopping the series marks is_stopped=True and truncates later dates without losing exceptions.
        stop_at = self.anchor + timedelta(weeks=2)
        stopped = stop_future_occurrences(self.series, stop_at)
        self.assertTrue(stopped.is_stopped)
        self.assertEqual(stopped.stopped_after, stop_at)
        self.assertEqual(len(self.occurrences(weeks=5)), 3)

        # Unstopping resumes future occurrences cleanly without duplicating dates or restoring cancelled slots.
        resumed = unstop_future_occurrences(self.series)
        self.assertFalse(resumed.is_stopped)
        self.assertIsNone(resumed.stopped_after)
        resumed_occurrences = self.occurrences(weeks=5)
        self.assertEqual([x.occurrence_on for x in resumed_occurrences], [self.anchor + timedelta(weeks=i) for i in range(6)])
        self.assertTrue(resumed_occurrences[1].cancelled)
        self.assertEqual(EventOccurrenceException.objects.filter(series=self.series).count(), 1)

        # Idempotent repeat unstop leaves active state and counts intact.
        resumed_again = unstop_future_occurrences(self.series)
        self.assertFalse(resumed_again.is_stopped)
        self.assertEqual(len(self.occurrences(weeks=5)), 6)

        # If a schedule already had recurrence_end_on, unstopping still honors that schedule bound.
        self.schedule.recurrence_end_on = self.anchor + timedelta(weeks=3)
        self.schedule.save(update_fields=("recurrence_end_on",))
        stop_future_occurrences(self.series, self.anchor + timedelta(weeks=1))
        unstop_future_occurrences(self.series)
        self.assertEqual(len(self.occurrences(weeks=5)), 4)

        # Single cancelled occurrence still cannot be silently overwritten without owner decision on restore.
        with self.assertRaises(ValidationError):
            edit_occurrence(self.series, single_cancel, title="Must require explicit single restore")

        # Undated legacy series cannot be unstopped or stopped.
        legacy_series = EventSeries.objects.create(legacy_id="legacy-unstop", status=EventSeries.Status.HIDDEN)
        EventSchedule.objects.create(
            series=legacy_series,
            category=self.category,
            title="Legacy undated",
            start_on=None,
            recurrence=EventSchedule.Recurrence.UNCONFIRMED,
            source_date_label="۲۷ آبان",
            date_confirmation_required=True,
            date_confirmation_reason="Year unknown",
        )
        with self.assertRaises(ValidationError):
            unstop_future_occurrences(legacy_series)
