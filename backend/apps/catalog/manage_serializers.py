from datetime import date, time

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .calendar import (
    format_jalali_date,
    format_jalali_display_label,
    format_persian_time,
    parse_jalali_date,
    parse_local_time,
)
from .models import (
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
from .serializers import format_instagram_url, format_phone_href, public_identifier


def raise_as_drf_validation_error(exc: DjangoValidationError) -> None:
    if hasattr(exc, "message_dict"):
        raise serializers.ValidationError(exc.message_dict) from exc
    raise serializers.ValidationError({"detail": exc.messages}) from exc


def parse_optional_date(raw_iso, raw_jalali, field_name: str) -> date | None:
    if raw_jalali not in (None, ""):
        try:
            return parse_jalali_date(raw_jalali)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({field_name: exc.messages}) from exc
    if raw_iso in (None, ""):
        return None
    if isinstance(raw_iso, date):
        return raw_iso
    try:
        return date.fromisoformat(str(raw_iso).strip())
    except ValueError as exc:
        raise serializers.ValidationError({field_name: "Enter a valid ISO date (YYYY-MM-DD)."}) from exc


def parse_optional_time(raw_value, field_name: str) -> time | None:
    if raw_value in (None, ""):
        return None
    if isinstance(raw_value, time):
        return raw_value
    try:
        return parse_local_time(str(raw_value))
    except DjangoValidationError as exc:
        raise serializers.ValidationError({field_name: exc.messages}) from exc


class ManageMenuCategorySerializer(serializers.ModelSerializer):
    public_id = serializers.SerializerMethodField()
    item_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = MenuCategory
        fields = ("id", "public_id", "legacy_id", "name", "position", "item_count")
        read_only_fields = ("id", "public_id", "legacy_id", "item_count")
        extra_kwargs = {"position": {"required": False}}

    def get_public_id(self, obj: MenuCategory) -> str:
        return public_identifier(obj)


class ManageMenuItemSerializer(serializers.ModelSerializer):
    public_id = serializers.SerializerMethodField()
    category_name = serializers.CharField(source="category.name", read_only=True)
    category_public_id = serializers.SerializerMethodField()
    category_id = serializers.PrimaryKeyRelatedField(
        source="category",
        queryset=MenuCategory.objects.all(),
    )

    class Meta:
        model = MenuItem
        fields = (
            "id",
            "public_id",
            "legacy_id",
            "category_id",
            "category_public_id",
            "category_name",
            "name",
            "description",
            "price_toman",
            "image",
            "is_available",
            "position",
        )
        read_only_fields = ("id", "public_id", "legacy_id", "category_public_id", "category_name")
        extra_kwargs = {"position": {"required": False}}

    def get_public_id(self, obj: MenuItem) -> str:
        return public_identifier(obj)

    def get_category_public_id(self, obj: MenuItem) -> str:
        return public_identifier(obj.category)

    def validate_price_toman(self, value: int) -> int:
        if isinstance(value, bool) or not isinstance(value, int):
            raise serializers.ValidationError("Price must be an integer number of Toman.")
        if value < 0:
            raise serializers.ValidationError("Toman amount must not be negative.")
        return value


class ReorderIdsSerializer(serializers.Serializer):
    ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
    )

    def validate_ids(self, value: list[int]) -> list[int]:
        if len(value) != len(set(value)):
            raise serializers.ValidationError("Duplicate IDs are not allowed in reorder payload.")
        return value


class GalleryReorderSerializer(ReorderIdsSerializer):
    audience = serializers.ChoiceField(choices=GalleryCollection.Audience.choices)


class ManageHomepageFavoritesUpdateSerializer(serializers.Serializer):
    coffee = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        default=list,
    )
    cold = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        default=list,
    )
    tea = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        required=False,
        default=list,
    )

    def validate(self, attrs):
        for group in HomepageFavorite.Group.values:
            ids = attrs.get(group, [])
            if len(ids) != len(set(ids)):
                raise serializers.ValidationError({group: "Duplicate menu item IDs in the same group."})
        return attrs


class ManageEventCategorySerializer(serializers.ModelSerializer):
    public_id = serializers.SerializerMethodField()
    schedule_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = EventCategory
        fields = ("id", "public_id", "legacy_id", "name", "position", "schedule_count")
        read_only_fields = ("id", "public_id", "legacy_id", "schedule_count")
        extra_kwargs = {"position": {"required": False}}

    def get_public_id(self, obj: EventCategory) -> str:
        return public_identifier(obj)


class ManageEventScheduleSerializer(serializers.ModelSerializer):
    category_id = serializers.IntegerField(read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    start_jalali = serializers.SerializerMethodField()
    end_jalali = serializers.SerializerMethodField()
    recurrence_end_jalali = serializers.SerializerMethodField()
    display_date_label = serializers.SerializerMethodField()
    display_time = serializers.SerializerMethodField()

    class Meta:
        model = EventSchedule
        fields = (
            "id",
            "revision",
            "category_id",
            "category_name",
            "title",
            "description",
            "start_on",
            "start_jalali",
            "start_time",
            "end_on",
            "end_jalali",
            "end_time",
            "source_date_label",
            "source_exact_date_text",
            "source_time_text",
            "display_date_label",
            "display_time",
            "image",
            "alt",
            "recurrence",
            "weekday",
            "recurrence_end_on",
            "recurrence_end_jalali",
            "date_confirmation_required",
            "date_confirmation_reason",
            "is_retired",
            "is_confirmed_schedule",
        )
        read_only_fields = fields

    def get_start_jalali(self, obj: EventSchedule) -> str | None:
        return format_jalali_date(obj.start_on, persian_digits=False) if obj.start_on else None

    def get_end_jalali(self, obj: EventSchedule) -> str | None:
        return format_jalali_date(obj.end_on, persian_digits=False) if obj.end_on else None

    def get_recurrence_end_jalali(self, obj: EventSchedule) -> str | None:
        return (
            format_jalali_date(obj.recurrence_end_on, persian_digits=False)
            if obj.recurrence_end_on
            else None
        )

    def get_display_date_label(self, obj: EventSchedule) -> str:
        if obj.start_on:
            return format_jalali_display_label(obj.start_on)
        return obj.source_date_label

    def get_display_time(self, obj: EventSchedule) -> str:
        if obj.start_time:
            return format_persian_time(obj.start_time)
        return obj.source_time_text


class ManageEventExceptionSerializer(serializers.ModelSerializer):
    occurrence_jalali = serializers.SerializerMethodField()

    class Meta:
        model = EventOccurrenceException
        fields = ("id", "occurrence_on", "occurrence_jalali", "is_cancelled", "overrides")
        read_only_fields = fields

    def get_occurrence_jalali(self, obj: EventOccurrenceException) -> str:
        return format_jalali_date(obj.occurrence_on, persian_digits=False)


class ManageEventSeriesReadSerializer(serializers.ModelSerializer):
    public_id = serializers.SerializerMethodField()
    is_publicly_visible = serializers.BooleanField(read_only=True)
    is_stopped = serializers.BooleanField(read_only=True)
    stopped_after_jalali = serializers.SerializerMethodField()
    active_schedule = serializers.SerializerMethodField()
    schedules = ManageEventScheduleSerializer(many=True, read_only=True)
    occurrence_exceptions = ManageEventExceptionSerializer(many=True, read_only=True)

    class Meta:
        model = EventSeries
        fields = (
            "id",
            "public_id",
            "legacy_id",
            "status",
            "stopped_after",
            "stopped_after_jalali",
            "is_stopped",
            "is_publicly_visible",
            "active_schedule",
            "schedules",
            "occurrence_exceptions",
        )
        read_only_fields = fields

    def get_public_id(self, obj: EventSeries) -> str:
        return public_identifier(obj)

    def get_stopped_after_jalali(self, obj: EventSeries) -> str | None:
        return format_jalali_date(obj.stopped_after, persian_digits=False) if obj.stopped_after else None

    def get_active_schedule(self, obj: EventSeries):
        active = [s for s in obj.schedules.all() if not s.is_retired]
        if not active:
            return None
        latest = sorted(active, key=lambda s: (s.revision, s.pk))[-1]
        return ManageEventScheduleSerializer(latest).data


class ManageEventSeriesCreateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=EventSeries.Status.choices, default=EventSeries.Status.DRAFT)
    category_id = serializers.PrimaryKeyRelatedField(
        source="category",
        queryset=EventCategory.objects.all(),
    )
    title = serializers.CharField(max_length=200)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    start_on = serializers.DateField(required=False, allow_null=True)
    start_jalali = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    start_time = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    end_on = serializers.DateField(required=False, allow_null=True)
    end_jalali = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    end_time = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    image = serializers.CharField(max_length=1024, required=False, allow_blank=True, default="")
    alt = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    recurrence = serializers.ChoiceField(
        choices=[
            (EventSchedule.Recurrence.ONCE, "Once"),
            (EventSchedule.Recurrence.WEEKLY, "Weekly"),
        ],
        default=EventSchedule.Recurrence.ONCE,
    )
    weekday = serializers.IntegerField(min_value=0, max_value=6, required=False, allow_null=True)
    recurrence_end_on = serializers.DateField(required=False, allow_null=True)
    recurrence_end_jalali = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    def validate(self, attrs):
        start_on = parse_optional_date(attrs.get("start_on"), attrs.get("start_jalali"), "start_on")
        if start_on is None:
            raise serializers.ValidationError({"start_on": "A confirmed Jalali or ISO start date is required."})
        attrs["start_on"] = start_on
        attrs["end_on"] = parse_optional_date(attrs.get("end_on"), attrs.get("end_jalali"), "end_on")
        attrs["recurrence_end_on"] = parse_optional_date(
            attrs.get("recurrence_end_on"),
            attrs.get("recurrence_end_jalali"),
            "recurrence_end_on",
        )
        attrs["start_time"] = parse_optional_time(attrs.get("start_time"), "start_time")
        attrs["end_time"] = parse_optional_time(attrs.get("end_time"), "end_time")
        if attrs["recurrence"] == EventSchedule.Recurrence.WEEKLY and attrs.get("weekday") is None:
            attrs["weekday"] = start_on.weekday()
        if attrs["recurrence"] == EventSchedule.Recurrence.ONCE:
            attrs["weekday"] = None
        return attrs


class ManageGalleryCollectionSerializer(serializers.ModelSerializer):
    public_id = serializers.SerializerMethodField()
    position = serializers.IntegerField(min_value=0, required=False)

    class Meta:
        model = GalleryCollection
        fields = (
            "id",
            "public_id",
            "legacy_id",
            "name",
            "title",
            "audience",
            "category_key",
            "description",
            "image",
            "alt",
            "image_width",
            "image_height",
            "focal_position",
            "status",
            "position",
        )
        read_only_fields = ("id", "public_id", "legacy_id")
        validators = []

    def get_public_id(self, obj: GalleryCollection) -> str:
        return public_identifier(obj)


class ManageEditorialBlockSerializer(serializers.ModelSerializer):
    public_id = serializers.SerializerMethodField()

    class Meta:
        model = EditorialBlock
        fields = ("id", "public_id", "legacy_id", "block_key", "title", "text")
        read_only_fields = ("id", "public_id", "legacy_id", "block_key")

    def get_public_id(self, obj: EditorialBlock) -> str:
        return public_identifier(obj)


class ManageSiteSettingsSerializer(serializers.ModelSerializer):
    phone_href = serializers.SerializerMethodField()
    instagram_url = serializers.SerializerMethodField()

    class Meta:
        model = PublicSiteSettings
        fields = (
            "id",
            "singleton_key",
            "name",
            "phone",
            "phone_href",
            "address",
            "hours",
            "instagram",
            "instagram_url",
        )
        read_only_fields = ("id", "singleton_key", "phone_href", "instagram_url")

    def get_phone_href(self, obj: PublicSiteSettings) -> str:
        return format_phone_href(obj.phone)

    def get_instagram_url(self, obj: PublicSiteSettings) -> str:
        return format_instagram_url(obj.instagram)
