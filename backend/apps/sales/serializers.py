"""DRF serializers for Sinadia Sales, Payments, Corrections, Refunds, CRM, and Loyalty."""

from __future__ import annotations

from rest_framework import serializers

from apps.catalog.models import MenuItem
from .models import (
    Customer,
    DiscountCampaign,
    LoyaltyLedger,
    LoyaltySettings,
    Purchase,
    PurchaseAuditLog,
    PurchaseItem,
    PurchasePayment,
)
from .normalization import normalize_phone


class CustomerSerializer(serializers.ModelSerializer):
    metrics = serializers.SerializerMethodField()

    class Meta:
        model = Customer
        fields = ("id", "name", "phone", "normalized_phone", "note", "created_at", "updated_at", "metrics")
        read_only_fields = ("id", "normalized_phone", "created_at", "updated_at", "metrics")

    def validate_phone(self, value: str) -> str:
        raw = (value or "").strip()
        if not raw:
            return ""
        norm = normalize_phone(raw)
        if not norm or len(norm) < 7:
            raise serializers.ValidationError("شماره تلفن باید حداقل ۷ رقم معتبر داشته باشد.")
        return raw

    def get_metrics(self, obj: Customer) -> dict | None:
        metrics_map = self.context.get("metrics_map")
        if metrics_map is None:
            return None
        return metrics_map.get(obj.pk)


class LoyaltySettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoyaltySettings
        fields = (
            "threshold_purchases",
            "reward_title",
            "reward_description",
            "reward_type",
            "reward_value",
            "reward_validity_days",
            "inactive_customer_days",
            "updated_at",
        )
        read_only_fields = ("updated_at",)

    def validate_threshold_purchases(self, value: int) -> int:
        if value < 1 or value > 100:
            raise serializers.ValidationError("آستانه تعداد خرید باید بین ۱ تا ۱۰۰ باشد.")
        return value

    def validate_reward_validity_days(self, value: int) -> int:
        if value < 1 or value > 3650:
            raise serializers.ValidationError("مدت اعتبار جایزه باید حداقل ۱ روز باشد.")
        return value

    def validate_inactive_customer_days(self, value: int) -> int:
        if value < 1 or value > 3650:
            raise serializers.ValidationError("آستانه غیرفعال بودن مشتری باید بین ۱ تا ۳۶۵۰ روز باشد.")
        return value


class DiscountCampaignSerializer(serializers.ModelSerializer):
    is_currently_valid = serializers.SerializerMethodField()
    status_code = serializers.SerializerMethodField()

    class Meta:
        model = DiscountCampaign
        fields = (
            "id",
            "name",
            "description",
            "scope",
            "discount_type",
            "percentage",
            "fixed_amount_toman",
            "stackable",
            "is_active",
            "menu_item",
            "category",
            "included_items",
            "included_categories",
            "excluded_items",
            "excluded_categories",
            "starts_at",
            "ends_at",
            "is_currently_valid",
            "status_code",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "is_currently_valid", "status_code", "created_at", "updated_at")
        extra_kwargs = {
            "percentage": {"required": False, "default": 0},
            "fixed_amount_toman": {"required": False, "default": 0},
            "included_items": {"required": False},
            "included_categories": {"required": False},
            "excluded_items": {"required": False},
            "excluded_categories": {"required": False},
        }

    def get_status_code(self, obj: DiscountCampaign) -> str:
        from django.utils import timezone

        now = timezone.now()
        if not obj.is_active:
            return "inactive"
        if obj.starts_at is not None and now < obj.starts_at:
            return "scheduled"
        if obj.ends_at is not None and now > obj.ends_at:
            return "expired"
        return "active"

    def get_is_currently_valid(self, obj: DiscountCampaign) -> bool:
        return self.get_status_code(obj) == "active"

    def validate(self, attrs):
        starts_at = attrs.get("starts_at", getattr(self.instance, "starts_at", None))
        ends_at = attrs.get("ends_at", getattr(self.instance, "ends_at", None))
        if starts_at is not None and ends_at is not None and ends_at < starts_at:
            raise serializers.ValidationError(
                {"ends_at": "زمان پایان کمپین نمی‌تواند پیش از زمان شروع باشد."}
            )

        discount_type = attrs.get(
            "discount_type",
            getattr(self.instance, "discount_type", DiscountCampaign.DiscountType.PERCENTAGE),
        )
        percentage = attrs.get("percentage", getattr(self.instance, "percentage", 0))
        fixed_amount = attrs.get("fixed_amount_toman", getattr(self.instance, "fixed_amount_toman", 0))

        if discount_type == DiscountCampaign.DiscountType.PERCENTAGE:
            if percentage is None or int(percentage) < 1 or int(percentage) > 100:
                raise serializers.ValidationError(
                    {"percentage": "درصد تخفیف کمپین باید بین ۱ تا ۱۰۰ باشد."}
                )
        elif discount_type == DiscountCampaign.DiscountType.FIXED_TOMAN:
            if fixed_amount is None or int(fixed_amount) < 1:
                raise serializers.ValidationError(
                    {"fixed_amount_toman": "مبلغ تخفیف ثابت باید حداقل ۱ تومان باشد."}
                )
        return attrs


class PurchaseItemSerializer(serializers.ModelSerializer):
    menu_item_id = serializers.IntegerField(read_only=True, allow_null=True)

    class Meta:
        model = PurchaseItem
        fields = (
            "id",
            "menu_item_id",
            "product_name_snapshot",
            "category_name_snapshot",
            "unit_price_toman_snapshot",
            "quantity",
            "line_subtotal_toman",
            "discount_percent",
            "discount_amount_toman",
            "final_line_toman",
            "discount_source",
            "position",
        )


class PurchasePaymentSerializer(serializers.ModelSerializer):
    recorded_by_username = serializers.CharField(source="recorded_by.username", read_only=True)

    class Meta:
        model = PurchasePayment
        fields = ("id", "method", "amount_toman", "note", "recorded_by_username", "created_at")


class PurchaseAuditLogSerializer(serializers.ModelSerializer):
    actor_username = serializers.CharField(source="actor.username", read_only=True)

    class Meta:
        model = PurchaseAuditLog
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


class LoyaltyLedgerSerializer(serializers.ModelSerializer):
    actor_username = serializers.CharField(source="actor.username", read_only=True)
    receipt_code = serializers.SerializerMethodField()

    class Meta:
        model = LoyaltyLedger
        fields = ("id", "delta_stamps", "reason", "receipt_code", "actor_username", "created_at")

    def get_receipt_code(self, obj: LoyaltyLedger) -> str:
        return obj.purchase.receipt_code if obj.purchase_id and obj.purchase else ""


class PurchaseSerializer(serializers.ModelSerializer):
    items = PurchaseItemSerializer(many=True, read_only=True)
    payments = PurchasePaymentSerializer(many=True, read_only=True)
    audit_logs = PurchaseAuditLogSerializer(many=True, read_only=True)
    customer_id = serializers.IntegerField(source="customer.id", read_only=True, allow_null=True)
    customer_note = serializers.SerializerMethodField()
    created_by_username = serializers.CharField(source="created_by.username", read_only=True)
    updated_by_username = serializers.CharField(source="updated_by.username", read_only=True)

    class Meta:
        model = Purchase
        fields = (
            "id",
            "purchase_number",
            "receipt_code",
            "is_anonymous",
            "customer_id",
            "customer_name_snapshot",
            "customer_phone_snapshot",
            "customer_note",
            "note",
            "financial_status",
            "payment_method_summary",
            "subtotal_toman",
            "item_discount_toman",
            "purchase_discount_percent",
            "purchase_discount_toman",
            "total_discount_toman",
            "final_payable_toman",
            "paid_amount_toman",
            "refunded_amount_toman",
            "remaining_balance_toman",
            "discount_details",
            "campaign_snapshot",
            "current_revision",
            "created_by_username",
            "updated_by_username",
            "created_at",
            "updated_at",
            "items",
            "payments",
            "audit_logs",
        )

    def get_customer_note(self, obj: Purchase) -> str:
        return obj.customer.note if obj.customer_id and obj.customer else ""


class PurchaseItemInputSerializer(serializers.Serializer):
    menu_item_id = serializers.IntegerField(min_value=1)
    quantity = serializers.IntegerField(min_value=1, max_value=200)
    discount_percent = serializers.IntegerField(min_value=0, max_value=100, required=False, default=0)


class PaymentEntryInputSerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=PurchasePayment.Method.choices)
    amount_toman = serializers.IntegerField(min_value=1)
    note = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default="")


class PurchaseCreateSerializer(serializers.Serializer):
    SETTLEMENT_MODE_CHOICES = (
        (PurchasePayment.Method.CASH, "نقدی (تسویه کامل)"),
        (PurchasePayment.Method.POS_TERMINAL, "کارت‌خوان (تسویه کامل)"),
        (PurchasePayment.Method.CARD_TO_CARD, "کارت‌به‌کارت (تسویه کامل)"),
        ("unpaid", "ثبت بدون پرداخت (پرداخت‌نشده)"),
    )

    customer_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    customer_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    customer_phone = serializers.CharField(max_length=32, required=False, allow_blank=True, default="")
    note = serializers.CharField(required=False, allow_blank=True, default="")
    purchase_discount_percent = serializers.IntegerField(min_value=0, max_value=100, required=False, default=0)
    campaign_id = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    idempotency_key = serializers.CharField(max_length=128, required=False, allow_blank=True, default="")
    settlement_mode = serializers.ChoiceField(
        choices=SETTLEMENT_MODE_CHOICES,
        required=False,
        allow_null=True,
        default=None,
    )
    allow_unavailable_override = serializers.BooleanField(required=False, default=False)
    items = PurchaseItemInputSerializer(many=True, allow_empty=False)
    payments = PaymentEntryInputSerializer(many=True, required=False, default=list)

    def validate(self, attrs):
        settlement_mode = attrs.get("settlement_mode")
        payments = attrs.get("payments") or []
        if settlement_mode and payments:
            raise serializers.ValidationError(
                {
                    "settlement_mode": (
                        "امکان ارسال هم‌زمان روش تسویه صریح و فهرست پرداخت‌های جزئی وجود ندارد."
                    )
                }
            )
        if not settlement_mode and not payments:
            raise serializers.ValidationError(
                {
                    "settlement_mode": (
                        "لطفاً روش تسویه (نقدی، کارت‌خوان، کارت‌به‌کارت یا ثبت بدون پرداخت) "
                        "یا مبالغ پرداختی را به‌صورت صریح مشخص کنید."
                    )
                }
            )
        return attrs

    def validate_customer_phone(self, value: str) -> str:
        raw = (value or "").strip()
        if not raw:
            return ""
        norm = normalize_phone(raw)
        if not norm or len(norm) < 7:
            raise serializers.ValidationError("شماره تلفن مشتری معتبر نیست.")
        return raw

    def validate_items(self, value):
        if not value:
            raise serializers.ValidationError("فاکتور خرید باید حداقل یک محصول داشته باشد.")
        ids = {entry["menu_item_id"] for entry in value}
        found = set(MenuItem.objects.filter(pk__in=ids).values_list("pk", flat=True))
        missing = ids - found
        if missing:
            raise serializers.ValidationError(f"محصول یافت نشد: {sorted(missing)}")
        return value


class PurchaseCorrectSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)
    note = serializers.CharField(required=False, allow_blank=True)
    purchase_discount_percent = serializers.IntegerField(min_value=0, max_value=100, required=False)
    items = PurchaseItemInputSerializer(many=True, required=False, allow_empty=False)

    def validate_reason(self, value: str) -> str:
        cleaned = (value or "").strip()
        if len(cleaned) < 3:
            raise serializers.ValidationError("ثبت دلیل اصلاح فاکتور الزامی است (حداقل ۳ کاراکتر).")
        return cleaned

    def validate_items(self, value):
        if not value:
            raise serializers.ValidationError("فاکتور خرید باید حداقل یک محصول داشته باشد.")
        ids = {entry["menu_item_id"] for entry in value}
        found = set(MenuItem.objects.filter(pk__in=ids).values_list("pk", flat=True))
        missing = ids - found
        if missing:
            raise serializers.ValidationError(f"محصول یافت نشد: {sorted(missing)}")
        return value


class PurchaseRefundSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)
    amount_toman = serializers.IntegerField(min_value=1, required=False, allow_null=True)
    full_refund = serializers.BooleanField(required=False, default=False)

    def validate_reason(self, value: str) -> str:
        cleaned = (value or "").strip()
        if len(cleaned) < 3:
            raise serializers.ValidationError("ثبت دلیل استرداد الزامی است (حداقل ۳ کاراکتر).")
        return cleaned

    def validate(self, attrs):
        if not attrs.get("full_refund") and not attrs.get("amount_toman"):
            raise serializers.ValidationError(
                {"amount_toman": "مبلغ استرداد یا گزینه استرداد کامل را مشخص کنید."}
            )
        return attrs


class PurchaseVoidSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=500)

    def validate_reason(self, value: str) -> str:
        cleaned = (value or "").strip()
        if len(cleaned) < 3:
            raise serializers.ValidationError("ثبت دلیل ابطال فاکتور الزامی است (حداقل ۳ کاراکتر).")
        return cleaned
