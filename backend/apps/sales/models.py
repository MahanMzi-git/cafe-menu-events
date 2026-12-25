"""Financial domain models for Sinadia simple sales, payments, CRM, loyalty, and campaigns.

Zero restaurant-operation concepts (no tables, waiters, kitchen queue, preparation, or delivery states).
"""

from __future__ import annotations

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import F, Q

from apps.catalog.fields import TomanAmountField
from apps.catalog.models import MenuCategory, MenuItem
from .normalization import normalize_phone


class Customer(models.Model):
    """Optional customer record for purchase history, CRM metrics, and loyalty stamps."""

    name = models.CharField(max_length=150, blank=True, default="")
    phone = models.CharField(max_length=32, blank=True, default="")
    normalized_phone = models.CharField(max_length=32, blank=True, default="", editable=False, db_index=True)
    note = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-updated_at", "-pk")
        constraints = [
            models.UniqueConstraint(
                fields=("normalized_phone",),
                condition=~Q(normalized_phone=""),
                name="sales_customer_normalized_phone_uniq",
            ),
        ]

    def clean(self) -> None:
        super().clean()
        self.name = (self.name or "").strip()
        self.phone = (self.phone or "").strip()
        self.normalized_phone = normalize_phone(self.phone)
        if self.phone and not self.normalized_phone:
            raise ValidationError({"phone": "شماره تلفن معتبر نیست."})
        if self.normalized_phone and len(self.normalized_phone) < 7:
            raise ValidationError({"phone": "شماره تلفن باید حداقل ۷ رقم داشته باشد."})

    def save(self, *args, **kwargs) -> None:
        self.name = (self.name or "").strip()
        self.phone = (self.phone or "").strip()
        self.normalized_phone = normalize_phone(self.phone)
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return self.name or self.phone or f"Customer #{self.pk}"


class LoyaltySettings(models.Model):
    """Manager-configurable singleton loyalty rule set."""

    class RewardType(models.TextChoices):
        FREE_ITEM = "free_item", "آیتم رایگان"
        PERCENTAGE_DISCOUNT = "percentage_discount", "تخفیف درصدی"
        FIXED_DISCOUNT = "fixed_discount", "تخفیف مبلغی"
        CUSTOM = "custom", "سفارشی"

    singleton_key = models.PositiveSmallIntegerField(default=1, unique=True, editable=False)
    threshold_purchases = models.PositiveSmallIntegerField(default=5)
    reward_title = models.CharField(max_length=160, default="یک نوشیدنی رایگان")
    reward_description = models.TextField(blank=True, default="")
    reward_type = models.CharField(max_length=32, choices=RewardType.choices, default=RewardType.FREE_ITEM)
    reward_value = models.PositiveIntegerField(default=100)
    reward_validity_days = models.PositiveSmallIntegerField(default=30)
    inactive_customer_days = models.PositiveSmallIntegerField(default=60)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(threshold_purchases__gte=1),
                name="sales_loyalty_threshold_positive",
            ),
            models.CheckConstraint(
                condition=Q(reward_validity_days__gte=1),
                name="sales_loyalty_validity_positive",
            ),
            models.CheckConstraint(
                condition=Q(inactive_customer_days__gte=1) & Q(inactive_customer_days__lte=3650),
                name="sales_loyalty_inactive_days_valid",
            ),
        ]

    @classmethod
    def get_solo(cls) -> "LoyaltySettings":
        obj, _ = cls.objects.get_or_create(singleton_key=1)
        return obj


class DiscountCampaign(models.Model):
    """Percentage or fixed-Toman discount campaign (non-stackable by default)."""

    class Scope(models.TextChoices):
        PRODUCT = "product", "محصول"
        CATEGORY = "category", "دسته‌بندی"
        PURCHASE = "purchase", "کل خرید"
        BUNDLE = "bundle", "بسته"
        SEASONAL = "seasonal", "فصلی"
        OCCASION = "occasion", "مناسبتی"

    class DiscountType(models.TextChoices):
        PERCENTAGE = "percentage", "درصدی"
        FIXED_TOMAN = "fixed_toman", "مبلغ ثابت (تومان)"

    name = models.CharField(max_length=160)
    description = models.TextField(blank=True, default="")
    scope = models.CharField(max_length=20, choices=Scope.choices, default=Scope.PURCHASE, db_index=True)
    discount_type = models.CharField(
        max_length=20,
        choices=DiscountType.choices,
        default=DiscountType.PERCENTAGE,
    )
    percentage = models.PositiveSmallIntegerField(default=0)
    fixed_amount_toman = models.PositiveIntegerField(default=0)
    stackable = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True, db_index=True)
    menu_item = models.ForeignKey(MenuItem, on_delete=models.SET_NULL, null=True, blank=True, related_name="discount_campaigns")
    category = models.ForeignKey(MenuCategory, on_delete=models.SET_NULL, null=True, blank=True, related_name="discount_campaigns")
    included_items = models.ManyToManyField(MenuItem, blank=True, related_name="included_in_campaigns")
    included_categories = models.ManyToManyField(MenuCategory, blank=True, related_name="included_in_campaigns")
    excluded_items = models.ManyToManyField(MenuItem, blank=True, related_name="excluded_from_campaigns")
    excluded_categories = models.ManyToManyField(MenuCategory, blank=True, related_name="excluded_from_campaigns")
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    last_preview_nonce = models.CharField(max_length=64, blank=True, default="")
    last_preview_consumed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-is_active", "-created_at", "-pk")
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(discount_type="percentage", percentage__gte=1, percentage__lte=100)
                    | Q(discount_type="fixed_toman", fixed_amount_toman__gte=1)
                ),
                name="sales_campaign_discount_value_valid",
            ),
            models.CheckConstraint(
                condition=Q(starts_at__isnull=True) | Q(ends_at__isnull=True) | Q(ends_at__gte=F("starts_at")),
                name="sales_campaign_schedule_valid",
            ),
        ]

    def __str__(self) -> str:
        if self.discount_type == self.DiscountType.FIXED_TOMAN:
            return f"{self.name} ({self.fixed_amount_toman:,} تومان)"
        return f"{self.name} ({self.percentage}%)"


class Purchase(models.Model):
    """Completed financial sales transaction record (integer Toman, server-calculated)."""

    class FinancialStatus(models.TextChoices):
        UNPAID = "unpaid", "پرداخت‌نشده"
        PARTIALLY_PAID = "partially_paid", "پرداخت جزئی"
        PAID = "paid", "تسویه‌شده"
        PARTIALLY_REFUNDED = "partially_refunded", "استرداد جزئی"
        REFUNDED = "refunded", "مستردشده"
        VOIDED = "voided", "باطل‌شده"

    class PaymentSummary(models.TextChoices):
        UNPAID = "unpaid", "پرداخت‌نشده"
        CASH = "cash", "نقدی"
        POS_TERMINAL = "pos_terminal", "کارت‌خوان"
        CARD_TO_CARD = "card_to_card", "کارت‌به‌کارت"
        MIXED = "mixed", "ترکیبی"
        COMPLEMENTARY = "complementary", "تخفیف ۱۰۰٪"

    purchase_number = models.PositiveIntegerField(unique=True)
    receipt_code = models.CharField(max_length=32, unique=True, db_index=True)

    customer = models.ForeignKey(
        Customer,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="purchases",
    )
    is_anonymous = models.BooleanField(default=True, db_index=True)
    customer_name_snapshot = models.CharField(max_length=150, blank=True, default="")
    customer_phone_snapshot = models.CharField(max_length=32, blank=True, default="")

    note = models.TextField(blank=True, default="")

    financial_status = models.CharField(
        max_length=24,
        choices=FinancialStatus.choices,
        default=FinancialStatus.UNPAID,
        db_index=True,
    )
    payment_method_summary = models.CharField(
        max_length=24,
        choices=PaymentSummary.choices,
        default=PaymentSummary.UNPAID,
        db_index=True,
    )

    subtotal_toman = TomanAmountField(default=0)
    item_discount_toman = TomanAmountField(default=0)
    purchase_discount_percent = models.PositiveSmallIntegerField(default=0)
    purchase_discount_toman = TomanAmountField(default=0)
    total_discount_toman = TomanAmountField(default=0)
    final_payable_toman = TomanAmountField(default=0)

    paid_amount_toman = TomanAmountField(default=0)
    refunded_amount_toman = TomanAmountField(default=0)
    remaining_balance_toman = TomanAmountField(default=0)

    discount_details = models.JSONField(default=dict)
    campaign_snapshot = models.JSONField(null=True, blank=True, default=None)
    current_revision = models.PositiveIntegerField(default=1)
    idempotency_key = models.CharField(max_length=128, null=True, blank=True, unique=True)
    idempotency_payload_hash = models.CharField(max_length=64, blank=True, default="")

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sales_purchases_created",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sales_purchases_updated",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        permissions = [
            (
                "manage_sales_financials",
                "Can manage Sinadia sales corrections, refunds, customer phones, loyalty, and campaigns",
            ),
        ]
        indexes = [
            models.Index(fields=("financial_status", "created_at"), name="sales_purchase_fin_created_idx"),
            models.Index(fields=("customer", "created_at"), name="sales_purchase_cust_cr_idx"),
        ]
        constraints = [
            models.CheckConstraint(
                condition=(
                    Q(subtotal_toman__gte=0)
                    & Q(item_discount_toman__gte=0)
                    & Q(purchase_discount_toman__gte=0)
                    & Q(total_discount_toman__gte=0)
                    & Q(final_payable_toman__gte=0)
                    & Q(paid_amount_toman__gte=0)
                    & Q(refunded_amount_toman__gte=0)
                    & Q(remaining_balance_toman__gte=0)
                ),
                name="sales_purchase_amounts_nonnegative",
            ),
            models.CheckConstraint(
                condition=Q(purchase_discount_percent__lte=100),
                name="sales_purchase_disc_pct_valid",
            ),
            models.CheckConstraint(
                condition=Q(paid_amount_toman__lte=F("final_payable_toman")),
                name="sales_purchase_no_overpayment",
            ),
            models.CheckConstraint(
                condition=Q(refunded_amount_toman__lte=F("paid_amount_toman")),
                name="sales_purchase_refund_lte_paid",
            ),
            models.CheckConstraint(
                condition=~(Q(is_anonymous=True) & Q(customer__isnull=False)),
                name="sales_purchase_anon_no_customer",
            ),
            models.CheckConstraint(
                condition=Q(current_revision__gte=1),
                name="sales_purchase_rev_positive",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.receipt_code} ({self.final_payable_toman} Toman)"


class PurchaseItem(models.Model):
    """Immutable product-level line snapshot belonging to a Purchase."""

    purchase = models.ForeignKey(Purchase, on_delete=models.CASCADE, related_name="items")
    menu_item = models.ForeignKey(
        MenuItem,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="purchase_items",
    )
    product_name_snapshot = models.CharField(max_length=200)
    category_name_snapshot = models.CharField(max_length=200, blank=True, default="")
    unit_price_toman_snapshot = TomanAmountField()
    quantity = models.PositiveIntegerField()
    line_subtotal_toman = TomanAmountField()
    discount_percent = models.PositiveSmallIntegerField(default=0)
    discount_amount_toman = TomanAmountField(default=0)
    final_line_toman = TomanAmountField()
    discount_source = models.CharField(max_length=160, blank=True, default="")
    position = models.PositiveIntegerField(default=1)

    class Meta:
        ordering = ("position", "pk")
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gte=1), name="sales_item_qty_positive"),
            models.CheckConstraint(condition=Q(discount_percent__lte=100), name="sales_item_disc_pct_valid"),
            models.CheckConstraint(
                condition=(
                    Q(unit_price_toman_snapshot__gte=0)
                    & Q(line_subtotal_toman__gte=0)
                    & Q(discount_amount_toman__gte=0)
                    & Q(final_line_toman__gte=0)
                ),
                name="sales_item_amounts_nonnegative",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.product_name_snapshot} x{self.quantity}"


class PurchasePayment(models.Model):
    """Individual payment entry supporting cash, POS terminal, card-to-card, and split payments."""

    class Method(models.TextChoices):
        CASH = "cash", "نقدی"
        POS_TERMINAL = "pos_terminal", "کارت‌خوان"
        CARD_TO_CARD = "card_to_card", "کارت‌به‌کارت"

    purchase = models.ForeignKey(Purchase, on_delete=models.CASCADE, related_name="payments")
    method = models.CharField(max_length=24, choices=Method.choices)
    amount_toman = TomanAmountField()
    note = models.CharField(max_length=240, blank=True, default="")
    idempotency_key = models.CharField(max_length=128, null=True, blank=True)
    idempotency_payload_hash = models.CharField(max_length=64, blank=True, default="")
    recorded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sales_payments_recorded",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "pk")
        constraints = [
            models.CheckConstraint(condition=Q(amount_toman__gte=1), name="sales_payment_amount_positive"),
            models.UniqueConstraint(
                fields=("purchase", "idempotency_key"),
                condition=Q(idempotency_key__isnull=False) & ~Q(idempotency_key=""),
                name="sales_payment_idempotency_uniq",
            ),
        ]


class PurchaseAuditLog(models.Model):
    """Immutable financial audit trail for purchase creation, corrections, and refunds."""

    class Action(models.TextChoices):
        CREATED = "created", "ثبت خرید"
        CORRECTED = "corrected", "اصلاح فاکتور"
        PARTIAL_REFUND = "partial_refund", "استرداد جزئی"
        FULL_REFUND = "full_refund", "استرداد کامل"
        VOIDED = "voided", "ابطال فاکتور"

    purchase = models.ForeignKey(Purchase, on_delete=models.CASCADE, related_name="audit_logs")
    action = models.CharField(max_length=24, choices=Action.choices)
    revision_number = models.PositiveIntegerField(default=1)
    reason = models.TextField(blank=True, default="")
    before_snapshot = models.JSONField(default=dict)
    after_snapshot = models.JSONField(default=dict)
    amount_delta_toman = models.BigIntegerField(default=0)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sales_audit_actions",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at", "pk")


class LoyaltyLedger(models.Model):
    """Auditable loyalty stamp ledger (accrual on eligible purchase, reversal on full refund)."""

    customer = models.ForeignKey(Customer, on_delete=models.PROTECT, related_name="loyalty_entries")
    purchase = models.ForeignKey(
        Purchase,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="loyalty_entries",
    )
    delta_stamps = models.SmallIntegerField()
    reason = models.CharField(max_length=255)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sales_loyalty_actions",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at", "-pk")
        indexes = [
            models.Index(fields=("customer", "created_at"), name="sales_loyalty_cust_cr_idx"),
        ]
        constraints = [
            models.CheckConstraint(condition=~Q(delta_stamps=0), name="sales_loyalty_delta_nonzero"),
        ]
