"""Café and event expense models with integer Toman storage and immutable audit logs (PR09)."""

from __future__ import annotations

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q

from apps.catalog.fields import TomanAmountField
from apps.catalog.models import EventSeries
from apps.catalog.normalization import normalize_category_name


def _validate_expense_category_name(raw_name: str) -> str:
    if not isinstance(raw_name, str) or not raw_name.strip():
        raise ValidationError({"name": "نام دسته‌بندی هزینه الزامی است."})
    normalized = normalize_category_name(raw_name)
    if not normalized:
        raise ValidationError({"name": "نام دسته‌بندی هزینه باید شامل حروف معتبر باشد."})
    if len(normalized) > 160:
        raise ValidationError({"name": "نام دسته‌بندی هزینه نباید بیشتر از ۱۶۰ کاراکتر باشد."})
    return normalized


class ExpenseCategoryQuerySet(models.QuerySet):
    def update(self, **kwargs):
        if "name" in kwargs:
            kwargs["normalized_name"] = _validate_expense_category_name(kwargs["name"])
        return super().update(**kwargs)


class ExpenseCategory(models.Model):
    """Normalized expense category restricted to café, event, or both scopes."""

    class Scope(models.TextChoices):
        CAFE = "cafe", "کافه"
        EVENT = "event", "رویداد"
        BOTH = "both", "کافه و رویداد"

    name = models.CharField(max_length=160, unique=True)
    normalized_name = models.CharField(max_length=160, unique=True, editable=False)
    scope = models.CharField(max_length=16, choices=Scope.choices, default=Scope.BOTH, db_index=True)
    is_active = models.BooleanField(default=True, db_index=True)
    position = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = ExpenseCategoryQuerySet.as_manager()

    class Meta:
        ordering = ("position", "pk")
        constraints = [
            models.CheckConstraint(
                condition=Q(scope__in=("cafe", "event", "both")),
                name="expenses_cat_scope_valid",
            ),
            models.CheckConstraint(
                condition=Q(position__gte=1),
                name="expenses_cat_position_positive",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.name = (self.name or "").strip()
        normalized = _validate_expense_category_name(self.name)
        self.normalized_name = normalized
        if ExpenseCategory.objects.filter(normalized_name=normalized).exclude(pk=self.pk).exists():
            raise ValidationError({"name": "دسته‌بندی هزینه با نام مشابه (فارسی/عربی) از قبل وجود دارد."})

    def save(self, *args, **kwargs) -> None:
        self.name = (self.name or "").strip()
        self.normalized_name = _validate_expense_category_name(self.name)
        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            fields = set(update_fields)
            if "name" in fields:
                fields.add("normalized_name")
            kwargs["update_fields"] = tuple(fields)
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return self.name


class NonDeletableExpenseQuerySet(models.QuerySet):
    def delete(self):
        raise ValidationError("هزینه‌ها قابل حذف فیزیکی نیستند؛ از عملیات ابطال (void) استفاده کنید.")


class Expense(models.Model):
    """Audited café or event expense record stored in integer Toman."""

    class Scope(models.TextChoices):
        CAFE = "cafe", "کافه"
        EVENT = "event", "رویداد"

    class PaymentMethod(models.TextChoices):
        CASH = "cash", "نقدی"
        POS_TERMINAL = "pos_terminal", "کارت‌خوان"
        CARD_TO_CARD = "card_to_card", "کارت‌به‌کارت"
        BANK_TRANSFER = "bank_transfer", "انتقال بانکی"

    class Status(models.TextChoices):
        ACTIVE = "active", "فعال"
        VOIDED = "voided", "باطل‌شده"

    expense_number = models.PositiveIntegerField(unique=True)
    expense_code = models.CharField(max_length=32, unique=True, db_index=True)
    category = models.ForeignKey(ExpenseCategory, on_delete=models.PROTECT, related_name="expenses")
    scope = models.CharField(max_length=16, choices=Scope.choices, db_index=True)
    event_series = models.ForeignKey(
        EventSeries,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="expenses",
    )
    title = models.CharField(max_length=200)
    amount_toman = TomanAmountField()
    payment_method = models.CharField(max_length=24, choices=PaymentMethod.choices, db_index=True)
    incurred_on = models.DateField(db_index=True)
    vendor_name = models.CharField(max_length=160, blank=True, default="")
    note = models.TextField(blank=True, default="")
    status = models.CharField(max_length=16, choices=Status.choices, default=Status.ACTIVE, db_index=True)
    current_revision = models.PositiveIntegerField(default=1)

    idempotency_key = models.CharField(max_length=128, null=True, blank=True, unique=True)
    idempotency_payload_hash = models.CharField(max_length=64, blank=True, default="")

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="expenses_created",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="expenses_updated",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True, db_index=True)

    objects = NonDeletableExpenseQuerySet.as_manager()

    class Meta:
        ordering = ("-incurred_on", "-created_at", "-pk")
        permissions = [
            (
                "manage_expenses",
                "Can create, edit, and void Sinadia cafe and event expenses",
            ),
        ]
        indexes = [
            models.Index(fields=("scope", "incurred_on"), name="expenses_scope_incurred_idx"),
            models.Index(fields=("status", "incurred_on"), name="expenses_status_incurred_idx"),
            models.Index(fields=("category", "incurred_on"), name="expenses_cat_incurred_idx"),
        ]
        constraints = [
            models.CheckConstraint(condition=Q(amount_toman__gte=1), name="expenses_amount_positive"),
            models.CheckConstraint(condition=Q(scope__in=("cafe", "event")), name="expenses_scope_valid"),
            models.CheckConstraint(
                condition=Q(payment_method__in=("cash", "pos_terminal", "card_to_card", "bank_transfer")),
                name="expenses_payment_method_valid",
            ),
            models.CheckConstraint(condition=Q(status__in=("active", "voided")), name="expenses_status_valid"),
            models.CheckConstraint(
                condition=Q(scope="event") | Q(event_series__isnull=True),
                name="expenses_cafe_no_event_series",
            ),
            models.CheckConstraint(condition=Q(current_revision__gte=1), name="expenses_rev_positive"),
        ]

    def clean(self) -> None:
        super().clean()
        if self.amount_toman is not None and self.amount_toman < 1:
            raise ValidationError({"amount_toman": "مبلغ هزینه باید حداقل ۱ تومان باشد."})
        if self.scope == self.Scope.CAFE and self.event_series_id is not None:
            raise ValidationError({"event_series": "هزینه کافه نمی‌تواند به رویداد متصل شود."})
        if self.category_id is not None:
            if self.category.scope != ExpenseCategory.Scope.BOTH and self.category.scope != self.scope:
                raise ValidationError({"category": "دسته‌بندی انتخاب‌شده با نوع هزینه (کافه/رویداد) سازگار نیست."})

    def delete(self, *args, **kwargs):
        raise ValidationError("هزینه‌ها قابل حذف فیزیکی نیستند؛ از عملیات ابطال (void) استفاده کنید.")

    def __str__(self) -> str:
        return f"{self.expense_code} - {self.title} ({self.amount_toman:,} Toman)"


class ImmutableExpenseAuditLogQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise ValidationError("سوابق ممیزی هزینه غیرقابل تغییر هستند.")

    def delete(self):
        raise ValidationError("سوابق ممیزی هزینه غیرقابل حذف هستند.")


class ExpenseAuditLog(models.Model):
    """Immutable financial audit trail for expense creation, edits, and voids."""

    class Action(models.TextChoices):
        CREATED = "created", "ثبت هزینه"
        UPDATED = "updated", "ویرایش هزینه"
        VOIDED = "voided", "ابطال هزینه"

    expense = models.ForeignKey(Expense, on_delete=models.PROTECT, related_name="audit_logs")
    action = models.CharField(max_length=16, choices=Action.choices)
    revision_number = models.PositiveIntegerField(default=1)
    reason = models.TextField(blank=True, default="")
    before_snapshot = models.JSONField(default=dict)
    after_snapshot = models.JSONField(default=dict)
    amount_delta_toman = models.BigIntegerField(default=0)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="expense_audit_actions",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    objects = ImmutableExpenseAuditLogQuerySet.as_manager()

    class Meta:
        ordering = ("created_at", "pk")

    def save(self, *args, **kwargs) -> None:
        if self.pk is not None and not kwargs.get("force_insert", False):
            raise ValidationError("سوابق ممیزی هزینه غیرقابل ویرایش هستند.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValidationError("سوابق ممیزی هزینه غیرقابل حذف هستند.")

    def __str__(self) -> str:
        return f"{self.expense_id} [{self.action}] rev {self.revision_number}"
