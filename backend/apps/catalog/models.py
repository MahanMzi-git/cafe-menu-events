from datetime import date, time

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import F, Q

from .fields import TomanAmountField
from .normalization import normalize_category_name


class LegacyIdentifiedModel(models.Model):
    """Optional immutable source identifier retained for imports and deep links."""

    legacy_id = models.CharField(max_length=120, blank=True, null=True, unique=True)

    class Meta:
        abstract = True


def _validate_normalized_category_name(model_cls, raw_name) -> str:
    """Validate raw category input and compute its bounded normalized lookup key."""

    if not isinstance(raw_name, str) or not raw_name.strip():
        raise ValidationError({"name": "Category name is required."})
    normalized = normalize_category_name(raw_name)
    if not normalized:
        raise ValidationError({"name": "Category name must contain searchable characters."})
    max_length = model_cls._meta.get_field("normalized_name").max_length
    if len(normalized) > max_length:
        raise ValidationError({"name": f"Normalized category name must not exceed {max_length} characters."})
    return normalized


class NormalizedCategoryQuerySet(models.QuerySet):
    """Keep normalized category keys synchronized on bulk `.update()` calls.

    Note: `bulk_create()` and `bulk_update()` bypass model `save()` and
    `QuerySet.update()`, so they remain intentionally unsupported for category
    creation or renaming unless callers explicitly populate `normalized_name`.
    """

    def update(self, **kwargs):
        if "name" in kwargs:
            kwargs["normalized_name"] = _validate_normalized_category_name(self.model, kwargs["name"])
        return super().update(**kwargs)


class NormalizedNamedCategory(LegacyIdentifiedModel):
    """Shared category uniqueness checking Persian and Arabic character variants.

    `clean()`, `save()`, and `objects.update()` keep `normalized_name` in sync.
    `bulk_create()` / `bulk_update()` are intentionally unsupported for category
    writes because Django bulk hooks skip per-row model normalization.
    """

    name = models.CharField(max_length=200, unique=True)
    normalized_name = models.CharField(max_length=200, unique=True, editable=False)
    position = models.PositiveIntegerField()

    objects = NormalizedCategoryQuerySet.as_manager()

    class Meta:
        abstract = True

    def clean(self) -> None:
        super().clean()
        normalized = _validate_normalized_category_name(type(self), self.name)
        self.normalized_name = normalized
        if type(self).objects.filter(normalized_name=normalized).exclude(pk=self.pk).exists():
            raise ValidationError({"name": "A category with an equivalent Persian/Arabic name already exists."})

    def save(self, *args, **kwargs) -> None:
        self.normalized_name = _validate_normalized_category_name(type(self), self.name)
        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            fields = set(update_fields)
            if "name" in fields:
                fields.add("normalized_name")
            kwargs["update_fields"] = tuple(fields)
        super().save(*args, **kwargs)


class MenuCategory(NormalizedNamedCategory):
    class Meta:
        ordering = ("position", "pk")
        constraints = [
            models.UniqueConstraint(fields=("position",), name="menu_category_position_uniq"),
        ]

    def __str__(self) -> str:
        return self.name


class MenuItem(LegacyIdentifiedModel):
    category = models.ForeignKey(MenuCategory, on_delete=models.PROTECT, related_name="items")
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True, default="")
    # Amount is the exact integer number of Toman, with no rial conversion.
    # Zero is retained as a valid numeric amount; its business interpretation
    # remains an owner decision if it occurs in future source data.
    price_toman = TomanAmountField()
    image = models.CharField(max_length=1024, blank=True, default="")
    is_available = models.BooleanField(default=True)
    position = models.PositiveIntegerField()

    class Meta:
        ordering = ("position", "pk")
        indexes = [models.Index(fields=("category", "position"), name="menu_item_category_pos_idx")]
        constraints = [
            models.UniqueConstraint(
                fields=("position",),
                name="menu_item_position_uniq",
                deferrable=models.Deferrable.DEFERRED,
            ),
            models.CheckConstraint(condition=Q(price_toman__gte=0), name="menu_price_toman_nonnegative"),
        ]

    def clean(self) -> None:
        super().clean()
        if isinstance(self.price_toman, int) and self.price_toman < 0:
            raise ValidationError({"price_toman": "Toman amount must not be negative."})

    def __str__(self) -> str:
        return self.name


class HomepageFavorite(models.Model):
    class Group(models.TextChoices):
        COFFEE = "coffee", "Coffee"
        COLD = "cold", "Cold and sweet"
        TEA = "tea", "Tea and herbal"

    group = models.CharField(max_length=16, choices=Group.choices)
    item = models.ForeignKey(MenuItem, on_delete=models.PROTECT, related_name="homepage_favorites")
    position = models.PositiveSmallIntegerField()

    class Meta:
        ordering = ("group", "position", "pk")
        constraints = [
            models.UniqueConstraint(fields=("group", "position"), name="home_favorite_group_pos_uniq"),
            models.UniqueConstraint(fields=("group", "item"), name="home_favorite_group_item_uniq"),
        ]


class EventCategory(NormalizedNamedCategory):
    class Meta:
        ordering = ("position", "pk")
        constraints = [
            models.UniqueConstraint(fields=("position",), name="event_category_position_uniq"),
        ]

    def __str__(self) -> str:
        return self.name


_INVALID_ACTIVE_SCHEDULE_FILTER = Q(is_retired=False) & (
    Q(start_on__isnull=True)
    | Q(date_confirmation_required=True)
    | ~Q(recurrence__in=("once", "weekly"))
    | (Q(recurrence="weekly") & (Q(weekday__isnull=True) | Q(weekday__lt=0) | Q(weekday__gt=6)))
)


class EventSeriesQuerySet(models.QuerySet):
    """Separate administrative records from publicly eligible scheduled events."""

    def administrative(self):
        return self.all()

    def public(self):
        confirmed_active = EventSchedule.objects.filter(
            Q(recurrence=EventSchedule.Recurrence.ONCE)
            | Q(recurrence=EventSchedule.Recurrence.WEEKLY, weekday__gte=0, weekday__lte=6),
            series_id=models.OuterRef("pk"),
            is_retired=False,
            date_confirmation_required=False,
            start_on__isnull=False,
        )
        invalid_active = EventSchedule.objects.filter(
            _INVALID_ACTIVE_SCHEDULE_FILTER,
            series_id=models.OuterRef("pk"),
        )
        return self.filter(
            models.Exists(confirmed_active),
            ~models.Exists(invalid_active),
            status=EventSeries.Status.PUBLISHED,
        )


class EventSeries(LegacyIdentifiedModel):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        HIDDEN = "hidden", "Hidden"
        PUBLISHED = "published", "Published"

    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    # This is an inclusive final occurrence date. Leaving it empty allows a
    # weekly series to continue indefinitely without creating future rows.
    stopped_after = models.DateField(null=True, blank=True)

    objects = EventSeriesQuerySet.as_manager()

    class Meta:
        ordering = ("legacy_id", "pk")
        indexes = [models.Index(fields=("status",), name="event_series_status_idx")]

    @property
    def is_stopped(self) -> bool:
        return self.stopped_after is not None

    @property
    def is_publicly_visible(self) -> bool:
        if self.status != self.Status.PUBLISHED or self.pk is None:
            return False
        return type(self).objects.public().filter(pk=self.pk).exists()

    def clean(self) -> None:
        super().clean()
        if self.status == self.Status.PUBLISHED and self.pk is not None:
            if self.schedules.filter(_INVALID_ACTIVE_SCHEDULE_FILTER).exists():
                raise ValidationError(
                    {"status": "An event series with an unconfirmed legacy schedule cannot be published publicly."}
                )

    def __str__(self) -> str:
        schedule = self.schedules.order_by("revision").last()
        return schedule.title if schedule else self.legacy_id or str(self.pk)


class EventSchedule(models.Model):
    class Recurrence(models.TextChoices):
        ONCE = "once", "Once"
        WEEKLY = "weekly", "Weekly"
        UNCONFIRMED = "unconfirmed", "Unconfirmed (legacy)"

    series = models.ForeignKey(EventSeries, on_delete=models.PROTECT, related_name="schedules")
    category = models.ForeignKey(EventCategory, on_delete=models.PROTECT, related_name="schedules")
    revision = models.PositiveSmallIntegerField(default=1)
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True, default="")
    start_on = models.DateField(null=True, blank=True)
    start_time = models.TimeField(null=True, blank=True)
    end_on = models.DateField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    source_date_label = models.CharField(max_length=200, blank=True, default="")
    source_exact_date_text = models.CharField(max_length=32, blank=True, default="")
    source_time_text = models.CharField(max_length=32, blank=True, default="")
    image = models.CharField(max_length=1024, blank=True, default="")
    alt = models.CharField(max_length=500, blank=True, default="")
    recurrence = models.CharField(max_length=16, choices=Recurrence.choices, default=Recurrence.ONCE)
    # Python weekday: Monday=0 through Sunday=6. The first date remains the
    # explicit selected occurrence even when a later revision changes weekday.
    weekday = models.PositiveSmallIntegerField(null=True, blank=True)
    recurrence_end_on = models.DateField(null=True, blank=True)
    date_confirmation_required = models.BooleanField(default=False)
    date_confirmation_reason = models.CharField(max_length=240, blank=True, default="")
    is_retired = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    @property
    def is_confirmed_schedule(self) -> bool:
        return (
            self.start_on is not None
            and not self.date_confirmation_required
            and self.recurrence in {self.Recurrence.ONCE, self.Recurrence.WEEKLY}
        )

    class Meta:
        ordering = ("series_id", "revision", "pk")
        constraints = [
            models.UniqueConstraint(fields=("series", "revision"), name="event_schedule_revision_uniq"),
            models.CheckConstraint(
                condition=Q(start_on__isnull=False)
                | Q(date_confirmation_required=True, date_confirmation_reason__gt=""),
                name="event_schedule_date_required_or_legacy",
            ),
            models.CheckConstraint(
                condition=Q(date_confirmation_required=False) | Q(start_on__isnull=True),
                name="event_legacy_confirmation_is_undated",
            ),
            models.CheckConstraint(
                condition=Q(start_on__isnull=False) | Q(end_on__isnull=True),
                name="event_end_date_requires_start",
            ),
            models.CheckConstraint(
                condition=Q(end_on__isnull=True) | Q(start_on__isnull=True) | Q(end_on__gte=F("start_on")),
                name="event_end_date_not_before_start",
            ),
            models.CheckConstraint(
                condition=Q(
                    recurrence="weekly",
                    start_on__isnull=False,
                    date_confirmation_required=False,
                    weekday__gte=0,
                    weekday__lte=6,
                    weekday__isnull=False,
                )
                | Q(
                    recurrence="once",
                    start_on__isnull=False,
                    date_confirmation_required=False,
                    recurrence_end_on__isnull=True,
                    weekday__isnull=True,
                )
                | Q(
                    recurrence="unconfirmed",
                    start_on__isnull=True,
                    date_confirmation_required=True,
                    recurrence_end_on__isnull=True,
                    weekday__isnull=True,
                ),
                name="event_recurrence_requires_date",
            ),
            models.CheckConstraint(
                condition=Q(recurrence_end_on__isnull=True)
                | Q(start_on__isnull=True)
                | Q(recurrence_end_on__gte=F("start_on")),
                name="event_repeat_end_not_before_start",
            ),
            models.CheckConstraint(
                condition=Q(start_time__isnull=True)
                | Q(end_time__isnull=True)
                | Q(end_on__isnull=False, end_on__gt=F("start_on"))
                | Q(end_time__gte=F("start_time")),
                name="event_same_day_clock_order",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        # full_clean() still invokes model.clean() after a field conversion
        # error. Leave those errors to clean_fields() instead of crashing here.
        for field in ("start_on", "end_on", "recurrence_end_on"):
            value = getattr(self, field)
            if value is not None and not isinstance(value, date):
                return
        for field in ("start_time", "end_time"):
            value = getattr(self, field)
            if value is not None and not isinstance(value, time):
                return
        if self.weekday is not None and not isinstance(self.weekday, int):
            return
        if self.start_on is None:
            if not self.date_confirmation_required or not (self.date_confirmation_reason or "").strip():
                raise ValidationError({"start_on": "A Jalali event start date is required."})
            if self.recurrence == self.Recurrence.WEEKLY:
                raise ValidationError({"recurrence": "An undated legacy event cannot recur."})
            if self.recurrence != self.Recurrence.UNCONFIRMED:
                raise ValidationError({"recurrence": "An undated legacy event must use the unconfirmed schedule type."})
            # Only preserved legacy records can use the unresolved-date escape
            # hatch. A new owner-created event must supply its actual start date.
            # The related provenance check belongs to full_clean(); SQL CHECK
            # constraints cannot inspect another table, and save()/raw SQL do
            # not run Django model validation automatically.
            legacy_id = None
            series_obj = None
            if self.series_id is not None:
                try:
                    series_obj = self.series
                    legacy_id = series_obj.legacy_id
                except EventSeries.DoesNotExist:
                    pass  # clean_fields() reports the invalid series reference.
            if not (legacy_id or "").strip() or not (self.source_date_label or "").strip():
                raise ValidationError({
                    "start_on": "Only imported events with a legacy identifier and original date label may await date confirmation."
                })
            if series_obj is not None and series_obj.status == EventSeries.Status.PUBLISHED and not self.is_retired:
                raise ValidationError({
                    "series": "An unconfirmed legacy schedule cannot belong to a publicly published event series."
                })
        else:
            if self.recurrence == self.Recurrence.UNCONFIRMED:
                raise ValidationError({"recurrence": "A scheduled event with a start date must be once or weekly."})
            if self.date_confirmation_required:
                raise ValidationError({"date_confirmation_required": "Confirm the date or leave it unresolved, not both."})
        if self.end_on and self.start_on and self.end_on < self.start_on:
            raise ValidationError({"end_on": "Event end date cannot precede its start date."})
        for field in ("start_time", "end_time"):
            value = getattr(self, field)
            if value is not None and value.tzinfo is not None:
                raise ValidationError({field: "Event times are Tehran wall times without a separate timezone."})
        if (
            self.start_time is not None and self.end_time is not None
            and (self.end_on is None or self.end_on == self.start_on)
            and self.end_time < self.start_time
        ):
            raise ValidationError({"end_time": "A same-day event cannot end before its start time."})
        if self.recurrence == self.Recurrence.WEEKLY and self.recurrence_end_on and self.start_on:
            if self.recurrence_end_on < self.start_on:
                raise ValidationError({"recurrence_end_on": "Repeat end date cannot precede the first occurrence."})
        if self.recurrence == self.Recurrence.ONCE and self.recurrence_end_on is not None:
            raise ValidationError({"recurrence_end_on": "A one-time event cannot have a repeat end date."})
        if self.recurrence == self.Recurrence.WEEKLY:
            if self.weekday is None or not 0 <= self.weekday <= 6:
                raise ValidationError({"weekday": "Weekly events require a weekday from Monday (0) through Sunday (6)."})
        elif self.weekday is not None:
            raise ValidationError({"weekday": "One-time events do not have a repeat weekday."})

    def __str__(self) -> str:
        return self.title


class EventOccurrenceException(models.Model):
    """A cancellation or content override for one scheduled local date."""

    series = models.ForeignKey(EventSeries, on_delete=models.PROTECT, related_name="occurrence_exceptions")
    occurrence_on = models.DateField()
    is_cancelled = models.BooleanField(default=False)
    overrides = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("occurrence_on", "pk")
        constraints = [models.UniqueConstraint(fields=("series", "occurrence_on"), name="event_exception_day_uniq")]

    def clean(self) -> None:
        super().clean()
        if not isinstance(self.overrides, dict):
            raise ValidationError({"overrides": "Occurrence overrides must be an object."})
        allowed = {"title", "description", "start_time", "end_on", "end_time", "image", "alt"}
        unexpected = set(self.overrides) - allowed
        if unexpected:
            raise ValidationError({"overrides": f"Unsupported occurrence fields: {', '.join(sorted(unexpected))}."})
        for field in ("title", "description", "image", "alt"):
            value = self.overrides.get(field)
            if value is not None and not isinstance(value, str):
                raise ValidationError({"overrides": f"Occurrence {field} override must be text or null."})
            if field in self.overrides:
                EventSchedule._meta.get_field(field).clean(value, self)
        for field in ("start_time", "end_time"):
            value = self.overrides.get(field)
            if value is not None:
                if not isinstance(value, str):
                    raise ValidationError({"overrides": f"Occurrence {field} override must be ISO time text or null."})
                try:
                    from datetime import time

                    if time.fromisoformat(value).tzinfo is not None:
                        raise ValueError("Occurrence times must be Tehran wall times.")
                except ValueError as exc:
                    raise ValidationError({"overrides": f"Occurrence {field} override must be valid ISO time."}) from exc
        value = self.overrides.get("end_on")
        if value is not None:
            if not isinstance(value, str):
                raise ValidationError({"overrides": "Occurrence end_on override must be an ISO date or null."})
            try:
                from datetime import date

                if isinstance(self.occurrence_on, date) and date.fromisoformat(value) < self.occurrence_on:
                    raise ValidationError({"overrides": "Occurrence end_on cannot precede its scheduled date."})
            except ValueError as exc:
                raise ValidationError({"overrides": "Occurrence end_on override must be a valid ISO date."}) from exc


class GalleryCollection(LegacyIdentifiedModel):
    class Audience(models.TextChoices):
        WOMEN = "women", "Women"
        MEN = "men", "Men"

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"

    name = models.CharField(max_length=200)
    title = models.CharField(max_length=240)
    audience = models.CharField(max_length=8, choices=Audience.choices)
    category_key = models.CharField(max_length=64)
    description = models.TextField(blank=True, default="")
    image = models.CharField(max_length=1024, blank=True, default="")
    alt = models.CharField(max_length=500, blank=True, default="")
    image_width = models.PositiveIntegerField(null=True, blank=True)
    image_height = models.PositiveIntegerField(null=True, blank=True)
    focal_position = models.CharField(max_length=32, blank=True, default="50% 50%")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    position = models.PositiveIntegerField()

    class Meta:
        ordering = ("audience", "position", "pk")
        constraints = [
            models.UniqueConstraint(fields=("audience", "position"), name="gallery_collection_audience_pos_uniq"),
        ]


class GalleryItem(LegacyIdentifiedModel):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        PUBLISHED = "published", "Published"

    collection = models.ForeignKey(GalleryCollection, on_delete=models.PROTECT, related_name="items")
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True, default="")
    image = models.CharField(max_length=1024, blank=True, default="")
    alt = models.CharField(max_length=500, blank=True, default="")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    position = models.PositiveIntegerField()

    class Meta:
        ordering = ("collection_id", "position", "pk")
        indexes = [models.Index(fields=("collection", "status", "position"), name="gallery_child_parent_stat_idx")]
        constraints = [
            models.UniqueConstraint(fields=("collection", "position"), name="gallery_item_parent_position_uniq"),
        ]


class EditorialBlock(LegacyIdentifiedModel):
    block_key = models.CharField(max_length=64, unique=True)
    title = models.CharField(max_length=200)
    text = models.TextField(blank=True, default="")

    class Meta:
        ordering = ("block_key",)


class PublicSiteSettings(models.Model):
    # A fixed key gives this one-business settings record a database-enforced singleton.
    singleton_key = models.CharField(max_length=16, unique=True, default="site")
    name = models.CharField(max_length=200)
    phone = models.CharField(max_length=40, blank=True, default="")
    address = models.TextField(blank=True, default="")
    hours = models.CharField(max_length=200, blank=True, default="")
    instagram = models.CharField(max_length=64, blank=True, default="")

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(singleton_key="site"), name="public_settings_singleton_key_site"),
        ]
