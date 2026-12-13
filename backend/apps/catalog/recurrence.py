from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from django.core.exceptions import ValidationError
from django.db import transaction

from .models import EventOccurrenceException, EventSchedule, EventSeries


MAX_QUERY_DAYS = 366
MAX_OCCURRENCES = 500
OCCURRENCE_OVERRIDE_FIELDS = frozenset(
    {"title", "description", "start_time", "end_on", "end_time", "image", "alt"}
)
SERIES_EDIT_FIELDS = frozenset(
    {"category", "title", "description", "start_time", "end_on", "end_time", "recurrence_end_on", "image", "alt"}
)


@dataclass(frozen=True)
class EventOccurrence:
    series_id: int
    schedule_id: int
    occurrence_on: date
    category_id: int
    title: str
    description: str
    start_time: time | None
    end_on: date | None
    end_time: time | None
    image: str
    alt: str
    cancelled: bool = False


def _dates_for_schedule(schedule: EventSchedule, starts_on: date, ends_on: date):
    if schedule.start_on is None or schedule.recurrence == EventSchedule.Recurrence.UNCONFIRMED:
        return
    if schedule.recurrence == EventSchedule.Recurrence.ONCE:
        if starts_on <= schedule.start_on <= ends_on:
            yield schedule.start_on
        return

    stop_on = min(ends_on, schedule.recurrence_end_on) if schedule.recurrence_end_on else ends_on
    if schedule.start_on > stop_on:
        return
    if starts_on <= schedule.start_on <= stop_on:
        yield schedule.start_on

    weekday = schedule.weekday
    if weekday is None:
        raise ValidationError("Weekly event schedule is missing its recurrence weekday.")
    days_after_anchor = (weekday - schedule.start_on.weekday()) % 7
    if days_after_anchor == 0:
        days_after_anchor = 7
    candidate = schedule.start_on + timedelta(days=days_after_anchor)
    if candidate < starts_on:
        weeks_to_skip = (starts_on - candidate).days // 7
        candidate += timedelta(days=weeks_to_skip * 7)
        if candidate < starts_on:
            candidate += timedelta(days=7)
    while candidate <= stop_on:
        yield candidate
        candidate += timedelta(days=7)


def _parse_override_value(field: str, value):
    if isinstance(value, (date, time, datetime)):
        return value.isoformat()
    return value


def _validate_effective_occurrence(
    schedule: EventSchedule,
    occurrence_on: date,
    overrides: dict,
) -> None:
    """Validate inherited schedule dates/times together with a single override."""

    effective = EventSchedule(
        start_on=occurrence_on,
        start_time=schedule.start_time,
        end_on=(occurrence_on + (schedule.end_on - schedule.start_on)) if schedule.end_on else None,
        end_time=schedule.end_time,
    )
    for field in ("start_time", "end_on", "end_time"):
        if field in overrides:
            value = overrides[field]
            if isinstance(value, str):
                try:
                    value = time.fromisoformat(value) if field.endswith("time") else date.fromisoformat(value)
                except ValueError as exc:
                    raise ValidationError({field: "Occurrence override has an invalid date or time."}) from exc
            setattr(effective, field, value)
    effective.clean()


def _validate_existing_exceptions(series: EventSeries, schedule: EventSchedule) -> None:
    """Check existing exceptions without generating unbounded future dates.

    A series-level edit must preserve individually edited occurrences. Reject
    an incompatible inherited time/date change rather than rewriting an override.
    The series lock held by callers serializes all supported recurrence edits.
    """

    if schedule.is_retired or schedule.start_on is None:
        return
    exceptions = series.occurrence_exceptions.select_for_update().filter(
        occurrence_on__gte=schedule.start_on
    )
    if schedule.recurrence_end_on is not None:
        exceptions = exceptions.filter(occurrence_on__lte=schedule.recurrence_end_on)
    if series.stopped_after is not None:
        exceptions = exceptions.filter(occurrence_on__lte=series.stopped_after)
    for exception in exceptions.iterator():
        selected = exception.occurrence_on
        if next(_dates_for_schedule(schedule, selected, selected), None) == selected:
            _validate_effective_occurrence(schedule, selected, exception.overrides)


def enumerate_occurrences(
    series: EventSeries,
    starts_on: date,
    ends_on: date,
    *,
    max_occurrences: int = MAX_OCCURRENCES,
    preloaded_schedules: list[EventSchedule] | None = None,
    preloaded_exceptions: dict[date, EventOccurrenceException] | None = None,
) -> list[EventOccurrence]:
    """Evaluate occurrences in a bounded window; never materialize future rows."""

    if starts_on > ends_on:
        raise ValidationError("Occurrence query start date must not follow its end date.")
    if (ends_on - starts_on).days > MAX_QUERY_DAYS:
        raise ValidationError(f"Occurrence queries are limited to {MAX_QUERY_DAYS} days.")
    if not 1 <= max_occurrences <= MAX_OCCURRENCES:
        raise ValidationError(f"max_occurrences must be between 1 and {MAX_OCCURRENCES}.")

    schedules = (
        list(preloaded_schedules)
        if preloaded_schedules is not None
        else list(series.schedules.filter(is_retired=False).select_related("category").order_by("revision"))
    )
    exceptions = (
        preloaded_exceptions
        if preloaded_exceptions is not None
        else {
            exception.occurrence_on: exception
            for exception in series.occurrence_exceptions.filter(occurrence_on__gte=starts_on, occurrence_on__lte=ends_on)
        }
    )
    occurrences: list[EventOccurrence] = []
    seen_dates: set[date] = set()
    for schedule in schedules:
        for occurrence_on in _dates_for_schedule(schedule, starts_on, ends_on):
            if series.stopped_after and occurrence_on > series.stopped_after:
                continue
            if occurrence_on in seen_dates:
                raise ValidationError(f"Overlapping schedule revisions produce {occurrence_on.isoformat()} twice.")
            seen_dates.add(occurrence_on)
            exception = exceptions.get(occurrence_on)
            overrides = exception.overrides if exception else {}
            title = overrides.get("title", schedule.title)
            description = overrides.get("description", schedule.description)
            image = overrides.get("image", schedule.image)
            alt = overrides.get("alt", schedule.alt)
            start_time_value = overrides.get("start_time", schedule.start_time)
            if isinstance(start_time_value, str):
                start_time_value = time.fromisoformat(start_time_value)
            duration = schedule.end_on - schedule.start_on if schedule.end_on else None
            default_end_on = occurrence_on + duration if duration is not None else None
            end_on_value = overrides.get("end_on", default_end_on)
            if isinstance(end_on_value, str):
                end_on_value = date.fromisoformat(end_on_value)
            end_time_value = overrides.get("end_time", schedule.end_time)
            if isinstance(end_time_value, str):
                end_time_value = time.fromisoformat(end_time_value)
            occurrences.append(
                EventOccurrence(
                    series_id=series.pk,
                    schedule_id=schedule.pk,
                    occurrence_on=occurrence_on,
                    category_id=schedule.category_id,
                    title=title or "",
                    description=description or "",
                    start_time=start_time_value,
                    end_on=end_on_value,
                    end_time=end_time_value,
                    image=image or "",
                    alt=alt or "",
                    cancelled=bool(exception and exception.is_cancelled),
                )
            )
            if len(occurrences) > max_occurrences:
                raise ValidationError(f"Occurrence query exceeded the {max_occurrences}-record limit.")
    return sorted(occurrences, key=lambda item: (item.occurrence_on, item.schedule_id))


def _schedule_for_date(series: EventSeries, occurrence_on: date) -> EventSchedule:
    if series.stopped_after and occurrence_on > series.stopped_after:
        raise ValidationError("The selected occurrence is after the series stop date.")
    for schedule in series.schedules.filter(is_retired=False).order_by("revision"):
        if next(_dates_for_schedule(schedule, occurrence_on, occurrence_on), None) == occurrence_on:
            return schedule
    raise ValidationError("The selected date is not an occurrence in this event series.")


def cancel_occurrence(series: EventSeries, occurrence_on: date) -> EventOccurrenceException:
    with transaction.atomic():
        locked_series = EventSeries.objects.select_for_update().get(pk=series.pk)
        _schedule_for_date(locked_series, occurrence_on)
        exception, _ = EventOccurrenceException.objects.get_or_create(
            series=locked_series, occurrence_on=occurrence_on
        )
        exception.is_cancelled = True
        exception.full_clean()
        exception.save(update_fields=("is_cancelled",))
        return exception


def edit_occurrence(
    series: EventSeries,
    occurrence_on: date,
    **overrides,
) -> EventOccurrenceException:
    unknown = set(overrides) - OCCURRENCE_OVERRIDE_FIELDS
    if unknown:
        raise ValidationError(f"Unsupported occurrence fields: {', '.join(sorted(unknown))}.")
    with transaction.atomic():
        locked_series = EventSeries.objects.select_for_update().get(pk=series.pk)
        schedule = _schedule_for_date(locked_series, occurrence_on)
        exception, _ = EventOccurrenceException.objects.get_or_create(
            series=locked_series, occurrence_on=occurrence_on
        )
        if exception.is_cancelled:
            raise ValidationError("A cancelled occurrence cannot be edited without an explicit restore decision.")
        exception.overrides = {
            **exception.overrides,
            **{field: _parse_override_value(field, value) for field, value in overrides.items()},
        }
        exception.full_clean()
        _validate_effective_occurrence(schedule, occurrence_on, exception.overrides)
        exception.save(update_fields=("overrides",))
        return exception


def _coerce_optional_date(field: str, value) -> date | None:
    if value is None:
        return None
    if isinstance(value, str):
        try:
            return date.fromisoformat(value)
        except ValueError as exc:
            raise ValidationError({field: "Enter a valid ISO date or null."}) from exc
    if type(value) is date:
        return value
    raise ValidationError({field: "Enter a valid date or null."})


def stop_future_occurrences(series: EventSeries, last_occurrence_on: date) -> EventSeries:
    with transaction.atomic():
        locked_series = EventSeries.objects.select_for_update().get(pk=series.pk)
        _schedule_for_date(locked_series, last_occurrence_on)
        locked_series.stopped_after = last_occurrence_on
        locked_series.full_clean()
        locked_series.save(update_fields=("stopped_after",))
        return locked_series


def unstop_future_occurrences(series: EventSeries) -> EventSeries:
    """Resume a stopped confirmed series without duplicating occurrences or losing history."""

    with transaction.atomic():
        locked_series = EventSeries.objects.select_for_update().get(pk=series.pk)
        active = list(
            locked_series.schedules.filter(is_retired=False)
            .select_related("category")
            .order_by("revision")
        )
        if not active or any(item.start_on is None or item.date_confirmation_required for item in active):
            raise ValidationError("An undated or unscheduled event series cannot be unstopped.")
        if locked_series.stopped_after is None:
            return locked_series
        locked_series.stopped_after = None
        locked_series.full_clean()
        locked_series.save(update_fields=("stopped_after",))
        for schedule in active:
            _validate_existing_exceptions(locked_series, schedule)
        return locked_series


def edit_selected_and_future(
    series: EventSeries,
    effective_on: date,
    **changes,
) -> EventSchedule:
    unknown = set(changes) - (OCCURRENCE_OVERRIDE_FIELDS | {"weekday", "recurrence_end_on"})
    if unknown:
        raise ValidationError(f"Unsupported schedule fields: {', '.join(sorted(unknown))}.")
    with transaction.atomic():
        locked_series = EventSeries.objects.select_for_update().get(pk=series.pk)
        current = _schedule_for_date(locked_series, effective_on)
        schedules = list(locked_series.schedules.select_for_update().order_by("revision"))
        # Keep the intended end of the active tail before cutting the old
        # revision. A previous split must not accidentally terminate this edit.
        active_tail = [
            item for item in schedules
            if not item.is_retired and item.start_on is not None
            and item.start_on >= current.start_on
        ]
        inherited_repeat_end = active_tail[-1].recurrence_end_on
        inherited_end_on = (
            effective_on + (current.end_on - current.start_on)
            if current.end_on is not None else None
        )
        if current.recurrence == EventSchedule.Recurrence.WEEKLY:
            previous_date = effective_on - timedelta(days=7)
            if previous_date < current.start_on:
                previous_date = current.start_on
            if effective_on == current.start_on:
                current.is_retired = True
                current.save(update_fields=("is_retired",))
            else:
                current.recurrence_end_on = previous_date
                current.full_clean()
                current.save(update_fields=("recurrence_end_on",))
        else:
            current.is_retired = True
            current.save(update_fields=("is_retired",))

        for schedule in schedules:
            if schedule.revision > current.revision and schedule.start_on and schedule.start_on >= effective_on:
                if not schedule.is_retired:
                    schedule.is_retired = True
                    schedule.save(update_fields=("is_retired",))

        values = {
            "series": locked_series,
            "category": current.category,
            "revision": max(item.revision for item in schedules) + 1,
            "title": current.title,
            "description": current.description,
            "start_on": effective_on,
            "start_time": current.start_time,
            "end_on": inherited_end_on,
            "end_time": current.end_time,
            "source_date_label": "",
            "source_exact_date_text": "",
            "source_time_text": "",
            "image": current.image,
            "alt": current.alt,
            "recurrence": current.recurrence,
            "weekday": current.weekday,
            "recurrence_end_on": inherited_repeat_end,
            "date_confirmation_required": False,
            "date_confirmation_reason": "",
        }
        for field, value in changes.items():
            if isinstance(value, str) and field in {"start_time", "end_on", "end_time"}:
                value = time.fromisoformat(value) if field.endswith("time") else date.fromisoformat(value)
            values[field] = value
        if values["recurrence"] == EventSchedule.Recurrence.WEEKLY and values["weekday"] is None:
            values["weekday"] = effective_on.weekday()
        new_schedule = EventSchedule(**values)
        new_schedule.full_clean()
        new_schedule.save()
        _validate_existing_exceptions(locked_series, new_schedule)
        return new_schedule


def edit_entire_series(series: EventSeries, **changes) -> list[EventSchedule]:
    """Apply explicit content/time/recurrence-end changes across versions atomically."""

    unknown = set(changes) - SERIES_EDIT_FIELDS
    if unknown:
        raise ValidationError(
            "Whole-series edits preserve historical date anchors; use selected-and-future editing for schedule changes."
        )
    if not changes:
        return list(series.schedules.order_by("revision"))
    with transaction.atomic():
        locked_series = EventSeries.objects.select_for_update().get(pk=series.pk)
        schedules = list(locked_series.schedules.select_for_update().order_by("revision"))
        active = [schedule for schedule in schedules if not schedule.is_retired]
        per_schedule_updates: dict[int, set[str]] = {
            schedule.pk: set() for schedule in schedules
        }
        common_changes = {
            key: value for key, value in changes.items() if key not in {"end_on", "recurrence_end_on"}
        }

        if "recurrence_end_on" in changes:
            requested_repeat_end = _coerce_optional_date("recurrence_end_on", changes["recurrence_end_on"])
            if any(
                schedule.start_on is None or schedule.recurrence != EventSchedule.Recurrence.WEEKLY
                for schedule in active
            ):
                raise ValidationError({
                    "recurrence_end_on": "Only confirmed weekly event series support updating a recurrence end date."
                })
            active_weekly = sorted(active, key=lambda item: (item.start_on, item.revision))
            if not active_weekly:
                raise ValidationError({"recurrence_end_on": "Event series has no active schedule revisions."})
            if requested_repeat_end is not None:
                if requested_repeat_end < active_weekly[0].start_on:
                    raise ValidationError({
                        "recurrence_end_on": "Repeat end date cannot precede the first occurrence."
                    })
                remaining: list[EventSchedule] = []
                for schedule in active_weekly:
                    if schedule.start_on > requested_repeat_end:
                        schedule.is_retired = True
                        per_schedule_updates[schedule.pk].add("is_retired")
                    else:
                        remaining.append(schedule)
                tail = remaining[-1]
                tail.recurrence_end_on = requested_repeat_end
                per_schedule_updates[tail.pk].add("recurrence_end_on")
            else:
                tail = active_weekly[-1]
                tail.recurrence_end_on = None
                per_schedule_updates[tail.pk].add("recurrence_end_on")
            # Recompute active revisions so a same-call end_on edit sees tails
            # retired by shortening rather than falsely rejecting multiple anchors.
            active = [schedule for schedule in schedules if not schedule.is_retired]

        if "end_on" in changes:
            requested_end_on = _coerce_optional_date("end_on", changes["end_on"])
            if requested_end_on is None:
                for schedule in schedules:
                    schedule.end_on = None
                    per_schedule_updates[schedule.pk].add("end_on")
            else:
                active_dated = [schedule for schedule in active if schedule.start_on is not None]
                if not active_dated:
                    raise ValidationError({"end_on": "An undated event schedule cannot have an end date."})
                anchors = {schedule.start_on for schedule in active_dated}
                if len(anchors) > 1:
                    raise ValidationError({
                        "end_on": (
                            "Whole-series edits cannot apply one fixed end_on across revisions with "
                            "different start dates; clear end_on or use selected-and-future editing."
                        )
                    })
                anchor = next(iter(anchors))
                if requested_end_on < anchor:
                    raise ValidationError({"end_on": "Event end date cannot precede its start date."})
                duration = requested_end_on - anchor
                for schedule in schedules:
                    if schedule.start_on is not None:
                        schedule.end_on = schedule.start_on + duration
                        per_schedule_updates[schedule.pk].add("end_on")

        for schedule in schedules:
            for field, value in common_changes.items():
                setattr(schedule, field, value)
                per_schedule_updates[schedule.pk].add(field)
            fields_to_save = tuple(sorted(per_schedule_updates[schedule.pk]))
            if not fields_to_save:
                continue
            schedule.full_clean()
            schedule.save(update_fields=fields_to_save)
            _validate_existing_exceptions(locked_series, schedule)
        return schedules
