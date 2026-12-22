"""DRF serializers for Sinadia café & event expenses (PR09)."""

from __future__ import annotations

from rest_framework import serializers

from apps.catalog.calendar import format_jalali_date, format_jalali_display_label
from apps.catalog.models import EventSeries
from apps.catalog.normalization import normalize_category_name
from .models import Expense, ExpenseAuditLog, ExpenseCategory
from .services import parse_expense_date


class JalaliOrISODateField(serializers.Field):
    """Accepts ISO YYYY-MM-DD or Jalali 13xx/14xx-MM-DD and returns canonical Gregorian date."""

    def to_internal_value(self, data):
        try:
            return parse_expense_date(data, field_name="incurred_on")
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def to_representation(self, value):
        return value.isoformat() if value else None


class StrictTomanIntField(serializers.IntegerField):
    """Rejects booleans and floats while requiring positive integer Toman."""

    def to_internal_value(self, data):
        if isinstance(data, bool) or isinstance(data, float):
            raise serializers.ValidationError("مبلغ هزینه باید عدد صحیح به تومان باشد.")
        if isinstance(data, str) and "." in data:
            raise serializers.ValidationError("مبلغ هزینه باید عدد صحیح بدون اعشار باشد.")
        return super().to_internal_value(data)


class ExpenseCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ExpenseCategory
        fields = (
            "id",
            "name",
            "normalized_name",
            "scope",
            "is_active",
            "position",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "normalized_name", "created_at", "updated_at")

    def validate_name(self, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("نام دسته‌بندی هزینه الزامی است.")
        normalized = normalize_category_name(cleaned)
        if not normalized:
            raise serializers.ValidationError("نام دسته‌بندی هزینه باید شامل حروف معتبر باشد.")
        qs = ExpenseCategory.objects.filter(normalized_name=normalized)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("دسته‌بندی هزینه با نام مشابه (فارسی/عربی) از قبل وجود دارد.")
        return cleaned

    def validate_position(self, value: int) -> int:
        if value < 1:
            raise serializers.ValidationError("ترتیب دسته‌بندی باید حداقل ۱ باشد.")
        return value


class ExpenseAuditLogSerializer(serializers.ModelSerializer):
    actor_username = serializers.CharField(source="actor.username", read_only=True)

    class Meta:
        model = ExpenseAuditLog
        fields = (
            "id",
            "action",
            "revision_number",
            "reason",
            "before_snapshot",
            "after_snapshot",
            "amount_delta_toman",
            "actor_username",
            "created_at",
        )
        read_only_fields = fields


class ExpenseSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    event_series_title = serializers.SerializerMethodField()
    incurred_on_jalali = serializers.SerializerMethodField()
    incurred_on_label = serializers.SerializerMethodField()
    created_by_username = serializers.CharField(source="created_by.username", read_only=True)
    updated_by_username = serializers.CharField(source="updated_by.username", read_only=True)
    audit_logs = ExpenseAuditLogSerializer(many=True, read_only=True)

    class Meta:
        model = Expense
        fields = (
            "id",
            "expense_number",
            "expense_code",
            "category",
            "category_name",
            "scope",
            "event_series",
            "event_series_title",
            "title",
            "amount_toman",
            "payment_method",
            "incurred_on",
            "incurred_on_jalali",
            "incurred_on_label",
            "vendor_name",
            "note",
            "status",
            "current_revision",
            "created_by_username",
            "updated_by_username",
            "created_at",
            "updated_at",
            "audit_logs",
        )
        read_only_fields = fields

    def get_event_series_title(self, obj: Expense) -> str:
        if not obj.event_series_id:
            return ""
        prefetched = getattr(obj.event_series, "latest_schedules", None)
        if prefetched:
            return prefetched[-1].title
        return str(obj.event_series)

    def get_incurred_on_jalali(self, obj: Expense) -> str:
        return format_jalali_date(obj.incurred_on, persian_digits=False)

    def get_incurred_on_label(self, obj: Expense) -> str:
        return format_jalali_display_label(obj.incurred_on)


class ExpenseCreateSerializer(serializers.Serializer):
    category = serializers.PrimaryKeyRelatedField(queryset=ExpenseCategory.objects.all())
    scope = serializers.ChoiceField(choices=Expense.Scope.choices)
    event_series = serializers.PrimaryKeyRelatedField(
        queryset=EventSeries.objects.all(),
        required=False,
        allow_null=True,
        default=None,
    )
    title = serializers.CharField(max_length=200)
    amount_toman = StrictTomanIntField(min_value=1)
    payment_method = serializers.ChoiceField(choices=Expense.PaymentMethod.choices)
    incurred_on = JalaliOrISODateField()
    vendor_name = serializers.CharField(max_length=160, required=False, allow_blank=True, default="")
    note = serializers.CharField(required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default="")

    def validate_title(self, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("عنوان هزینه الزامی است.")
        return cleaned

    def validate(self, attrs):
        scope = attrs["scope"]
        category = attrs["category"]
        event_series = attrs.get("event_series")

        if not category.is_active:
            raise serializers.ValidationError({"category": "این دسته‌بندی هزینه غیرفعال است."})
        if category.scope != ExpenseCategory.Scope.BOTH and category.scope != scope:
            raise serializers.ValidationError(
                {"category": "دسته‌بندی انتخاب‌شده با نوع هزینه (کافه/رویداد) سازگار نیست."}
            )
        if scope == Expense.Scope.CAFE and event_series is not None:
            raise serializers.ValidationError({"event_series": "هزینه کافه نمی‌تواند به رویداد متصل شود."})
        return attrs


class ExpenseUpdateSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)
    category = serializers.PrimaryKeyRelatedField(queryset=ExpenseCategory.objects.all(), required=False)
    scope = serializers.ChoiceField(choices=Expense.Scope.choices, required=False)
    event_series = serializers.PrimaryKeyRelatedField(
        queryset=EventSeries.objects.all(),
        required=False,
        allow_null=True,
    )
    title = serializers.CharField(max_length=200, required=False)
    amount_toman = StrictTomanIntField(min_value=1, required=False)
    payment_method = serializers.ChoiceField(choices=Expense.PaymentMethod.choices, required=False)
    incurred_on = JalaliOrISODateField(required=False)
    vendor_name = serializers.CharField(max_length=160, required=False, allow_blank=True)
    note = serializers.CharField(required=False, allow_blank=True)

    def validate_reason(self, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("ذکر دلیل برای ویرایش هزینه الزامی است.")
        return cleaned

    def validate_title(self, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("عنوان هزینه نمی‌تواند خالی باشد.")
        return cleaned


class ExpenseVoidSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)

    def validate_reason(self, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("ذکر دلیل برای ابطال هزینه الزامی است.")
        return cleaned
