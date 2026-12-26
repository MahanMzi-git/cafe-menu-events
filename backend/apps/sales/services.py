"""Server-side financial calculation, payment settlement, audit, and loyalty services."""

from __future__ import annotations

import hashlib
import json
import secrets
from dataclasses import dataclass

from django.core import signing
from django.db import connection, transaction
from django.db.models import (
    BigIntegerField,
    BooleanField,
    Case,
    Count,
    DateTimeField,
    F,
    IntegerField,
    Max,
    OuterRef,
    Q,
    Subquery,
    Sum,
    Value,
    When,
)
from django.db.models.functions import Coalesce, Greatest
from django.utils import timezone

from apps.catalog.models import MenuCategory, MenuItem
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

_PURCHASE_NUM_LOCK_KEY = int.from_bytes(
    hashlib.sha256(b"sinadia-sales-purchase-number").digest()[:8],
    "big",
    signed=True,
)


class FinancialRuleError(ValueError):
    """Domain validation error surfaced as HTTP 400 with a clear Persian message."""


def acquire_purchase_number_lock() -> None:
    if connection.vendor == "postgresql":
        with connection.cursor() as cur:
            cur.execute("SELECT pg_advisory_xact_lock(%s)", [_PURCHASE_NUM_LOCK_KEY])


def next_purchase_number() -> int:
    acquire_purchase_number_lock()
    max_num = Purchase.objects.aggregate(m=Max("purchase_number"))["m"] or 0
    return max_num + 1


def format_receipt_code(purchase_number: int) -> str:
    return f"SIN-{purchase_number:06d}"


@dataclass(frozen=True)
class PricedLine:
    menu_item: MenuItem
    quantity: int
    unit_price_toman: int
    line_subtotal_toman: int
    discount_percent: int
    discount_amount_toman: int
    final_line_toman: int
    discount_source: str


@dataclass(frozen=True)
class PricingSummary:
    lines: list[PricedLine]
    subtotal_toman: int
    item_discount_toman: int
    purchase_discount_percent: int
    purchase_discount_toman: int
    total_discount_toman: int
    final_payable_toman: int
    discount_details: dict


def _calc_percent_toman(amount_toman: int, percent: int) -> int:
    if amount_toman <= 0 or percent <= 0:
        return 0
    # Deterministic integer rounding (half-up) in Toman.
    return (amount_toman * percent + 50) // 100


def compute_purchase_payload_hash(data: dict) -> str:
    """Canonical SHA-256 fingerprint of a logical purchase creation request."""
    canonical = {
        "customer_id": data.get("customer_id"),
        "customer_name": (data.get("customer_name") or "").strip(),
        "customer_phone": (data.get("customer_phone") or "").strip(),
        "note": (data.get("note") or "").strip(),
        "purchase_discount_percent": int(data.get("purchase_discount_percent") or 0),
        "campaign_id": data.get("campaign_id"),
        "settlement_mode": data.get("settlement_mode") or None,
        "allow_unavailable_override": bool(data.get("allow_unavailable_override", False)),
        "items": [
            {
                "menu_item_id": int(it["menu_item_id"]),
                "quantity": int(it["quantity"]),
                "discount_percent": int(it.get("discount_percent") or 0),
            }
            for it in (data.get("items") or [])
        ],
        "payments": [
            {
                "method": p["method"],
                "amount_toman": int(p["amount_toman"]),
                "note": (p.get("note") or "").strip(),
            }
            for p in (data.get("payments") or [])
        ],
    }
    raw = json.dumps(canonical, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def compute_payment_payload_hash(data: dict) -> str:
    """Canonical SHA-256 fingerprint of a logical payment entry request."""
    canonical = {
        "method": data["method"],
        "amount_toman": int(data["amount_toman"]),
        "note": (data.get("note") or "").strip(),
    }
    raw = json.dumps(canonical, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def validate_campaign_active(campaign: DiscountCampaign, *, now=None) -> None:
    """Enforce authoritative server-side campaign active flag and timezone-aware schedule bounds."""
    current = now if now is not None else timezone.now()
    if not campaign.is_active:
        raise FinancialRuleError("کمپین تخفیف انتخاب‌شده غیرفعال است.")
    if campaign.starts_at is not None and campaign.ends_at is not None and campaign.ends_at < campaign.starts_at:
        raise FinancialRuleError("بازه زمانی کمپین تخفیف نامعتبر است.")
    if campaign.starts_at is not None and current < campaign.starts_at:
        raise FinancialRuleError("کمپین تخفیف انتخاب‌شده هنوز شروع نشده است.")
    if campaign.ends_at is not None and current > campaign.ends_at:
        raise FinancialRuleError("مهلت کمپین تخفیف انتخاب‌شده به پایان رسیده است.")


@dataclass(frozen=True)
class CampaignRuleSpec:
    """Normalized campaign specification shared by live purchase pricing and manager preview."""

    campaign_id: int | None
    name: str
    description: str
    scope: str
    discount_type: str
    percentage: int
    fixed_amount_toman: int
    stackable: bool
    is_active: bool
    starts_at: object | None
    ends_at: object | None
    included_item_ids: frozenset[int]
    included_category_ids: frozenset[int]
    excluded_item_ids: frozenset[int]
    excluded_category_ids: frozenset[int]


def extract_campaign_spec(campaign: DiscountCampaign | CampaignRuleSpec) -> CampaignRuleSpec:
    """Convert a persisted DiscountCampaign or CampaignRuleSpec into a normalized rule spec."""
    if isinstance(campaign, CampaignRuleSpec):
        return campaign
    inc_items = set(campaign.included_items.values_list("pk", flat=True)) if campaign.pk else set()
    if campaign.menu_item_id:
        inc_items.add(campaign.menu_item_id)
    inc_cats = set(campaign.included_categories.values_list("pk", flat=True)) if campaign.pk else set()
    if campaign.category_id:
        inc_cats.add(campaign.category_id)
    exc_items = set(campaign.excluded_items.values_list("pk", flat=True)) if campaign.pk else set()
    exc_cats = set(campaign.excluded_categories.values_list("pk", flat=True)) if campaign.pk else set()
    return CampaignRuleSpec(
        campaign_id=campaign.pk,
        name=campaign.name,
        description=campaign.description,
        scope=campaign.scope,
        discount_type=campaign.discount_type,
        percentage=int(campaign.percentage or 0),
        fixed_amount_toman=int(campaign.fixed_amount_toman or 0),
        stackable=bool(campaign.stackable),
        is_active=bool(campaign.is_active),
        starts_at=campaign.starts_at,
        ends_at=campaign.ends_at,
        included_item_ids=frozenset(inc_items),
        included_category_ids=frozenset(inc_cats),
        excluded_item_ids=frozenset(exc_items),
        excluded_category_ids=frozenset(exc_cats),
    )


def evaluate_item_campaign_eligibility(menu_item: MenuItem, spec: CampaignRuleSpec) -> tuple[bool, str]:
    """Determine if a catalog MenuItem is eligible under a CampaignRuleSpec."""
    if menu_item.pk in spec.excluded_item_ids:
        return False, "excluded_item"
    if menu_item.category_id and menu_item.category_id in spec.excluded_category_ids:
        return False, "excluded_category"

    if spec.scope == DiscountCampaign.Scope.PRODUCT:
        if menu_item.pk in spec.included_item_ids:
            return True, "eligible"
        return False, "out_of_scope"
    if spec.scope == DiscountCampaign.Scope.CATEGORY:
        if menu_item.category_id and menu_item.category_id in spec.included_category_ids:
            return True, "eligible"
        return False, "out_of_scope"

    # Purchase / seasonal / occasion / bundle scope:
    # If included filters are explicitly set, item must match one of them; otherwise all non-excluded items qualify.
    if spec.included_item_ids or spec.included_category_ids:
        if menu_item.pk in spec.included_item_ids or (
            menu_item.category_id and menu_item.category_id in spec.included_category_ids
        ):
            return True, "eligible"
        return False, "out_of_scope"
    return True, "eligible"


def compute_purchase_pricing(
    *,
    items_input: list[dict],
    menu_map: dict[int, MenuItem],
    purchase_discount_percent: int = 0,
    campaign: DiscountCampaign | CampaignRuleSpec | None = None,
    now=None,
    bypass_active_check: bool = False,
) -> PricingSummary:
    """Authoritative server-side pricing & non-stackable discount engine.

    Rules enforced:
    - Never trusts frontend totals.
    - Enforces campaign active flag and timezone-aware schedule boundaries (starts_at <= now <= ends_at)
      unless bypass_active_check=True (used strictly by read-only manager campaign preview).
    - Respects included and excluded products/categories.
    - Supports both percentage and fixed_toman campaign discounts.
    - Already-discounted items do NOT receive a second discount (non-stackable by default).
    - If a purchase-wide discount or campaign is applied, it applies only to eligible
      non-discounted line totals unless campaign.stackable is explicitly True.
    """
    spec: CampaignRuleSpec | None = None
    if campaign is not None:
        if not bypass_active_check:
            validate_campaign_active(campaign, now=now)
        spec = extract_campaign_spec(campaign)

    lines: list[PricedLine] = []
    subtotal_toman = 0
    item_discount_toman = 0
    eligible_for_manual_purchase_discount = 0
    eligible_for_campaign_purchase_discount = 0
    item_level_campaign_scopes = (
        DiscountCampaign.Scope.PRODUCT,
        DiscountCampaign.Scope.CATEGORY,
    )
    purchase_level_campaign_scopes = (
        DiscountCampaign.Scope.PURCHASE,
        DiscountCampaign.Scope.SEASONAL,
        DiscountCampaign.Scope.OCCASION,
        DiscountCampaign.Scope.BUNDLE,
    )

    for entry in items_input:
        mi = menu_map[entry["menu_item_id"]]
        qty = int(entry["quantity"])
        if qty < 1:
            raise FinancialRuleError("تعداد هر محصول باید حداقل ۱ باشد.")

        unit_price = int(mi.price_toman)
        line_sub = unit_price * qty
        line_pct = int(entry.get("discount_percent") or 0)
        line_fixed_disc = 0
        disc_source = ""
        campaign_eligible = False
        if spec is not None:
            campaign_eligible, _ = evaluate_item_campaign_eligibility(mi, spec)

        # Apply item/category campaign only if item is eligible and (no manual discount OR stackable).
        if spec is not None and spec.scope in item_level_campaign_scopes and campaign_eligible:
            if line_pct == 0 or spec.stackable:
                if spec.discount_type == DiscountCampaign.DiscountType.PERCENTAGE:
                    if line_pct == 0:
                        line_pct = int(spec.percentage)
                        disc_source = f"کمپین: {spec.name} ({line_pct}%)"
                    else:
                        # Stackable: apply manual line_pct first, then campaign percentage on remainder
                        manual_disc = _calc_percent_toman(line_sub, line_pct)
                        line_fixed_disc = _calc_percent_toman(line_sub - manual_disc, int(spec.percentage))
                        disc_source = f"تخفیف آیتم ({line_pct}%) + کمپین: {spec.name} ({spec.percentage}%)"
                else:
                    line_fixed_disc = min(line_sub, int(spec.fixed_amount_toman) * qty)
                    if line_pct > 0:
                        disc_source = (
                            f"تخفیف آیتم ({line_pct}%) + کمپین: {spec.name} ({spec.fixed_amount_toman:,} تومان)"
                        )
                    else:
                        disc_source = f"کمپین: {spec.name} ({spec.fixed_amount_toman:,} تومان)"
        elif line_pct > 0:
            disc_source = f"تخفیف آیتم ({line_pct}%)"

        if line_pct < 0 or line_pct > 100:
            raise FinancialRuleError("درصد تخفیف باید بین ۰ تا ۱۰۰ باشد.")

        pct_disc = _calc_percent_toman(line_sub, line_pct)
        line_disc = min(line_sub, pct_disc + line_fixed_disc)
        final_line = line_sub - line_disc

        subtotal_toman += line_sub
        item_discount_toman += line_disc
        if line_disc == 0 or (spec and spec.stackable):
            eligible_for_manual_purchase_discount += final_line
            if spec is not None and campaign_eligible:
                eligible_for_campaign_purchase_discount += final_line

        lines.append(
            PricedLine(
                menu_item=mi,
                quantity=qty,
                unit_price_toman=unit_price,
                line_subtotal_toman=line_sub,
                discount_percent=line_pct,
                discount_amount_toman=line_disc,
                final_line_toman=final_line,
                discount_source=disc_source,
            )
        )

    manual_purchase_pct = int(purchase_discount_percent or 0)
    if manual_purchase_pct < 0 or manual_purchase_pct > 100:
        raise FinancialRuleError("درصد تخفیف فاکتور باید بین ۰ تا ۱۰۰ باشد.")

    effective_purchase_pct = manual_purchase_pct
    purchase_disc_source = ""
    purchase_discount_toman = 0
    manual_part = 0
    manual_part_on_campaign_eligible = 0
    camp_part = 0

    if spec is not None and spec.scope in purchase_level_campaign_scopes:
        if manual_purchase_pct > 0 and not spec.stackable:
            raise FinancialRuleError("تخفیف‌های غیرقابل تجمیع را نمی‌توان هم‌زمان اعمال کرد.")

        manual_part = _calc_percent_toman(eligible_for_manual_purchase_discount, manual_purchase_pct)
        manual_part_on_campaign_eligible = _calc_percent_toman(
            eligible_for_campaign_purchase_discount, manual_purchase_pct
        )
        remaining_campaign_base = max(
            0, eligible_for_campaign_purchase_discount - manual_part_on_campaign_eligible
        )
        if spec.discount_type == DiscountCampaign.DiscountType.PERCENTAGE:
            camp_part = _calc_percent_toman(remaining_campaign_base, int(spec.percentage))
            if manual_purchase_pct == 0:
                effective_purchase_pct = int(spec.percentage)
                purchase_disc_source = f"کمپین: {spec.name} ({spec.percentage}%)"
            else:
                purchase_disc_source = f"تخفیف فاکتور ({manual_purchase_pct}%) + کمپین: {spec.name} ({spec.percentage}%)"
        else:
            camp_part = min(remaining_campaign_base, int(spec.fixed_amount_toman))
            if manual_purchase_pct == 0:
                purchase_disc_source = f"کمپین: {spec.name} ({spec.fixed_amount_toman:,} تومان)"
            else:
                purchase_disc_source = f"تخفیف فاکتور ({manual_purchase_pct}%) + کمپین: {spec.name} ({spec.fixed_amount_toman:,} تومان)"
        purchase_discount_toman = manual_part + camp_part
    else:
        if manual_purchase_pct > 0:
            purchase_disc_source = f"تخفیف فاکتور ({manual_purchase_pct}%)"
        manual_part = _calc_percent_toman(eligible_for_manual_purchase_discount, manual_purchase_pct)
        purchase_discount_toman = manual_part

    total_discount_toman = min(subtotal_toman, item_discount_toman + purchase_discount_toman)
    final_payable_toman = max(0, subtotal_toman - total_discount_toman)

    discount_details = {
        "campaign_id": spec.campaign_id if spec else None,
        "campaign_name": spec.name if spec else "",
        "campaign_discount_type": spec.discount_type if spec else "",
        "campaign_percentage": spec.percentage if spec else 0,
        "campaign_fixed_amount_toman": spec.fixed_amount_toman if spec else 0,
        "campaign_stackable": spec.stackable if spec else False,
        "purchase_discount_percent": effective_purchase_pct,
        "manual_purchase_discount_percent": manual_purchase_pct,
        "purchase_discount_source": purchase_disc_source,
        "eligible_base_toman": (
            eligible_for_campaign_purchase_discount
            if (spec is not None and spec.scope in purchase_level_campaign_scopes)
            else eligible_for_manual_purchase_discount
        ),
        "manual_purchase_discount_toman": manual_part,
        "manual_discount_on_campaign_eligible_toman": manual_part_on_campaign_eligible,
        "campaign_discount_toman": camp_part,
        "item_discount_toman": item_discount_toman,
        "purchase_discount_toman": purchase_discount_toman,
        "total_discount_toman": total_discount_toman,
    }

    return PricingSummary(
        lines=lines,
        subtotal_toman=subtotal_toman,
        item_discount_toman=item_discount_toman,
        purchase_discount_percent=effective_purchase_pct,
        purchase_discount_toman=purchase_discount_toman,
        total_discount_toman=total_discount_toman,
        final_payable_toman=final_payable_toman,
        discount_details=discount_details,
    )


_CAMPAIGN_PREVIEW_SALT = "sinadia.sales.campaign_preview.v1"
CAMPAIGN_PREVIEW_TOKEN_MAX_AGE_SECONDS = 900  # 15 minutes
PREVIEW_DISPLAY_LIMIT = 20


def compute_campaign_config_hash(spec: CampaignRuleSpec) -> str:
    """Deterministic SHA-256 fingerprint of the exact campaign configuration."""
    canonical = {
        "campaign_id": spec.campaign_id,
        "name": spec.name.strip(),
        "description": spec.description.strip(),
        "scope": spec.scope,
        "discount_type": spec.discount_type,
        "percentage": int(spec.percentage or 0),
        "fixed_amount_toman": int(spec.fixed_amount_toman or 0),
        "stackable": bool(spec.stackable),
        "starts_at": spec.starts_at.isoformat() if spec.starts_at else None,
        "ends_at": spec.ends_at.isoformat() if spec.ends_at else None,
        "included_items": sorted(spec.included_item_ids),
        "included_categories": sorted(spec.included_category_ids),
        "excluded_items": sorted(spec.excluded_item_ids),
        "excluded_categories": sorted(spec.excluded_category_ids),
    }
    raw = json.dumps(canonical, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def serialize_campaign_snapshot(campaign: DiscountCampaign | CampaignRuleSpec | None) -> dict | None:
    """F-12: Serialize an immutable, self-contained campaign rule snapshot for historical purchases."""
    if campaign is None:
        return None
    spec = extract_campaign_spec(campaign)
    return {
        "campaign_id": spec.campaign_id,
        "name": spec.name,
        "description": spec.description,
        "scope": spec.scope,
        "discount_type": spec.discount_type,
        "percentage": int(spec.percentage or 0),
        "fixed_amount_toman": int(spec.fixed_amount_toman or 0),
        "stackable": bool(spec.stackable),
        "included_items": sorted(spec.included_item_ids),
        "included_categories": sorted(spec.included_category_ids),
        "excluded_items": sorted(spec.excluded_item_ids),
        "excluded_categories": sorted(spec.excluded_category_ids),
        "starts_at": spec.starts_at.isoformat() if spec.starts_at else None,
        "ends_at": spec.ends_at.isoformat() if spec.ends_at else None,
    }


def campaign_spec_from_snapshot(snapshot: dict | None) -> CampaignRuleSpec | None:
    """F-12: Reconstruct an immutable CampaignRuleSpec from a persisted Purchase.campaign_snapshot."""
    if not snapshot or not isinstance(snapshot, dict):
        return None
    return CampaignRuleSpec(
        campaign_id=snapshot.get("campaign_id"),
        name=str(snapshot.get("name") or ""),
        description=str(snapshot.get("description") or ""),
        scope=str(snapshot.get("scope") or DiscountCampaign.Scope.PURCHASE),
        discount_type=str(snapshot.get("discount_type") or DiscountCampaign.DiscountType.PERCENTAGE),
        percentage=int(snapshot.get("percentage") or 0),
        fixed_amount_toman=int(snapshot.get("fixed_amount_toman") or 0),
        stackable=bool(snapshot.get("stackable", False)),
        is_active=True,
        starts_at=None,
        ends_at=None,
        included_item_ids=frozenset(int(x) for x in (snapshot.get("included_items") or [])),
        included_category_ids=frozenset(int(x) for x in (snapshot.get("included_categories") or [])),
        excluded_item_ids=frozenset(int(x) for x in (snapshot.get("excluded_items") or [])),
        excluded_category_ids=frozenset(int(x) for x in (snapshot.get("excluded_categories") or [])),
    )


def compute_catalog_fingerprint() -> str:
    """F-13 & F-14: Deterministic SHA-256 fingerprint of all catalog fields affecting campaign preview/pricing.

    Streams categories and menu items from PostgreSQL without hydrating full model instances.
    Covers MenuCategory(pk, name, position) and MenuItem(pk, name, category_id, price_toman,
    is_available, position) in deterministic preview ordering.
    """
    hasher = hashlib.sha256()
    for cid, cname, cpos in (
        MenuCategory.objects.values_list("pk", "name", "position")
        .order_by("position", "pk")
        .iterator(chunk_size=500)
    ):
        row = json.dumps(["cat", int(cid), str(cname or ""), int(cpos)], ensure_ascii=False, separators=(",", ":"))
        hasher.update(row.encode("utf-8"))
        hasher.update(b"\n")
    for mid, mname, mcat, mprice, mavail, mpos in (
        MenuItem.objects.values_list("pk", "name", "category_id", "price_toman", "is_available", "position")
        .order_by("position", "pk")
        .iterator(chunk_size=500)
    ):
        row = json.dumps(
            [
                "item",
                int(mid),
                str(mname or ""),
                int(mcat) if mcat is not None else None,
                int(mprice),
                bool(mavail),
                int(mpos),
            ],
            ensure_ascii=False,
            separators=(",", ":"),
        )
        hasher.update(row.encode("utf-8"))
        hasher.update(b"\n")
    return hasher.hexdigest()


def issue_campaign_preview_token(
    *,
    spec: CampaignRuleSpec,
    manager_user_id: int,
    catalog_fingerprint: str | None = None,
    nonce: str | None = None,
) -> tuple[str, str]:
    """F-13: Issue a server-signed, time-bounded, single-use preview token bound to campaign, manager, and catalog.

    Returns (signed_token, nonce).
    """
    tok_nonce = nonce or secrets.token_hex(16)
    cat_hash = catalog_fingerprint if catalog_fingerprint is not None else compute_catalog_fingerprint()
    payload = {
        "cid": spec.campaign_id,
        "uid": int(manager_user_id),
        "cfg": compute_campaign_config_hash(spec),
        "cat": cat_hash,
        "nonce": tok_nonce,
    }
    return signing.dumps(payload, salt=_CAMPAIGN_PREVIEW_SALT), tok_nonce


def verify_campaign_preview_token(
    *,
    token: str,
    spec: CampaignRuleSpec,
    manager_user_id: int,
    expected_nonce: str,
    already_consumed: bool,
    catalog_fingerprint: str | None = None,
    max_age: int = CAMPAIGN_PREVIEW_TOKEN_MAX_AGE_SECONDS,
) -> tuple[bool, str]:
    """F-13: Verify signed preview token against campaign config, catalog state, manager, TTL, and single-use nonce."""
    if not token or not isinstance(token, str):
        return False, "برای فعال‌سازی کمپین ابتدا باید پیش‌نمایش معتبر دریافت و تایید شود."
    try:
        payload = signing.loads(token, salt=_CAMPAIGN_PREVIEW_SALT, max_age=max_age)
    except signing.SignatureExpired:
        return False, "اعتبار پیش‌نمایش کمپین به پایان رسیده است. لطفاً پیش‌نمایش جدید بگیرید."
    except signing.BadSignature:
        return False, "توکن پیش‌نمایش کمپین نامعتبر است. لطفاً پیش‌نمایش جدید بگیرید."

    if payload.get("cid") != spec.campaign_id:
        return False, "توکن پیش‌نمایش متعلق به این کمپین نیست."
    if payload.get("uid") != int(manager_user_id):
        return False, "توکن پیش‌نمایش متعلق به مدیر فعلی نیست. لطفاً پیش‌نمایش جدید بگیرید."
    if payload.get("cfg") != compute_campaign_config_hash(spec):
        return False, "تنظیمات کمپین پس از پیش‌نمایش تغییر کرده است. لطفاً پیش‌نمایش جدید بگیرید."
    current_cat = catalog_fingerprint if catalog_fingerprint is not None else compute_catalog_fingerprint()
    if payload.get("cat") != current_cat:
        return False, "اطلاعات منو یا قیمت محصولات پس از پیش‌نمایش تغییر کرده است. لطفاً پیش‌نمایش جدید بگیرید."
    if already_consumed or not expected_nonce or payload.get("nonce") != expected_nonce:
        return False, "این توکن پیش‌نمایش قبلاً مصرف شده یا منسوخ شده است. لطفاً پیش‌نمایش جدید بگیرید."
    return True, ""


def build_campaign_preview(
    *,
    spec: CampaignRuleSpec,
    sample_items_input: list[dict] | None = None,
    purchase_discount_percent: int = 0,
    now=None,
) -> dict:
    """Read-only full-catalog campaign preview powered by the exact live compute_purchase_pricing() engine.

    Never mutates the database and never activates a campaign.
    Evaluates the ENTIRE catalog via chunked streaming iteration (no arbitrary 200-item cap).
    """
    current = now if now is not None else timezone.now()
    warnings: list[str] = []
    blocking_errors: list[str] = []

    if not spec.name.strip():
        blocking_errors.append("نام کمپین الزامی است.")
    if spec.starts_at is not None and spec.ends_at is not None and spec.ends_at < spec.starts_at:
        blocking_errors.append("زمان پایان کمپین نمی‌تواند پیش از زمان شروع باشد.")
    if spec.discount_type == DiscountCampaign.DiscountType.PERCENTAGE:
        if spec.percentage < 1 or spec.percentage > 100:
            blocking_errors.append("درصد تخفیف کمپین باید بین ۱ تا ۱۰۰ باشد.")
    elif spec.discount_type == DiscountCampaign.DiscountType.FIXED_TOMAN:
        if spec.fixed_amount_toman < 1:
            blocking_errors.append("مبلغ تخفیف ثابت باید حداقل ۱ تومان باشد.")
    else:
        blocking_errors.append("نوع تخفیف نامعتبر است.")

    if spec.ends_at is not None and current > spec.ends_at:
        blocking_errors.append("مهلت زمانی این کمپین به پایان رسیده است و قابل فعال‌سازی نیست.")
    elif spec.starts_at is not None and current < spec.starts_at:
        warnings.append("زمان شروع کمپین در آینده است؛ پس از فعال‌سازی تا زمان شروع اعمال نخواهد شد.")

    eligible_display: list[dict] = []
    ineligible_display: list[dict] = []
    eligible_models: list[MenuItem] = []
    eligible_count = 0
    ineligible_count = 0
    catalog_total_count = 0
    reason_labels = {
        "excluded_item": "مستثنی در سطح محصول",
        "excluded_category": "مستثنی در سطح دسته‌بندی",
        "out_of_scope": "خارج از محدوده محصولات/دسته‌های مشمول",
    }

    catalog_qs = MenuItem.objects.select_related("category").order_by("position", "pk")
    for mi in catalog_qs.iterator(chunk_size=200):
        catalog_total_count += 1
        ok, reason = evaluate_item_campaign_eligibility(mi, spec)
        if ok:
            eligible_count += 1
            if len(eligible_models) < 2:
                eligible_models.append(mi)
            if len(eligible_display) < PREVIEW_DISPLAY_LIMIT:
                eligible_display.append(
                    {
                        "id": mi.pk,
                        "name": mi.name,
                        "category_id": mi.category_id,
                        "category_name": mi.category.name if mi.category_id else "",
                        "price_toman": int(mi.price_toman),
                    }
                )
        else:
            ineligible_count += 1
            if len(ineligible_display) < PREVIEW_DISPLAY_LIMIT:
                ineligible_display.append(
                    {
                        "id": mi.pk,
                        "name": mi.name,
                        "category_id": mi.category_id,
                        "category_name": mi.category.name if mi.category_id else "",
                        "price_toman": int(mi.price_toman),
                        "reason_code": reason,
                        "reason_label": reason_labels.get(reason, reason),
                    }
                )

    if eligible_count == 0:
        blocking_errors.append("هیچ محصولی از منو مشمول این کمپین نیست.")

    # Build sample calculation using the EXACT live pricing engine
    sample_calculation = None
    if not blocking_errors:
        if sample_items_input:
            menu_ids = {int(it["menu_item_id"]) for it in sample_items_input}
            menu_map = {m.pk: m for m in MenuItem.objects.select_related("category").filter(pk__in=menu_ids)}
            valid_sample = [it for it in sample_items_input if int(it["menu_item_id"]) in menu_map]
        else:
            picked = eligible_models[:2]
            menu_map = {m.pk: m for m in picked}
            valid_sample = [{"menu_item_id": m.pk, "quantity": 1, "discount_percent": 0} for m in picked]

        if valid_sample:
            pricing = compute_purchase_pricing(
                items_input=valid_sample,
                menu_map=menu_map,
                purchase_discount_percent=int(purchase_discount_percent or 0),
                campaign=spec,
                now=current,
                bypass_active_check=True,
            )
            sample_calculation = {
                "subtotal_toman": pricing.subtotal_toman,
                "item_discount_toman": pricing.item_discount_toman,
                "purchase_discount_toman": pricing.purchase_discount_toman,
                "total_discount_toman": pricing.total_discount_toman,
                "final_payable_toman": pricing.final_payable_toman,
                "discount_details": pricing.discount_details,
                "lines": [
                    {
                        "menu_item_id": ln.menu_item.pk,
                        "product_name": ln.menu_item.name,
                        "quantity": ln.quantity,
                        "unit_price_toman": ln.unit_price_toman,
                        "line_subtotal_toman": ln.line_subtotal_toman,
                        "discount_amount_toman": ln.discount_amount_toman,
                        "final_line_toman": ln.final_line_toman,
                        "discount_source": ln.discount_source,
                    }
                    for ln in pricing.lines
                ],
            }

    return {
        "campaign": {
            "id": spec.campaign_id,
            "name": spec.name,
            "description": spec.description,
            "scope": spec.scope,
            "discount_type": spec.discount_type,
            "percentage": spec.percentage,
            "fixed_amount_toman": spec.fixed_amount_toman,
            "stackable": spec.stackable,
            "is_active": spec.is_active,
            "starts_at": spec.starts_at.isoformat() if spec.starts_at else None,
            "ends_at": spec.ends_at.isoformat() if spec.ends_at else None,
            "included_items": sorted(spec.included_item_ids),
            "included_categories": sorted(spec.included_category_ids),
            "excluded_items": sorted(spec.excluded_item_ids),
            "excluded_categories": sorted(spec.excluded_category_ids),
        },
        "catalog_total_count": catalog_total_count,
        "eligible_count": eligible_count,
        "ineligible_count": ineligible_count,
        "display_limit": PREVIEW_DISPLAY_LIMIT,
        "eligible_items_truncated": eligible_count > PREVIEW_DISPLAY_LIMIT,
        "ineligible_items_truncated": ineligible_count > PREVIEW_DISPLAY_LIMIT,
        "eligible_items": eligible_display,
        "ineligible_items": ineligible_display,
        "sample_calculation": sample_calculation,
        "validation_warnings": warnings,
        "blocking_errors": blocking_errors,
        "can_activate": len(blocking_errors) == 0,
        "config_hash": compute_campaign_config_hash(spec),
        "catalog_fingerprint": compute_catalog_fingerprint(),
    }


def extract_manual_line_discount_percent(item: PurchaseItem) -> int:
    """Return only the manually entered line discount %, excluding campaign-only discounts."""
    source = (item.discount_source or "").strip()
    if source.startswith("کمپین:"):
        return 0
    return int(item.discount_percent or 0)


def build_purchase_snapshot(purchase: Purchase) -> dict:
    """Immutable financial snapshot stored in PurchaseAuditLog."""
    items = list(purchase.items.all())
    payments = list(purchase.payments.all())
    return {
        "receipt_code": purchase.receipt_code,
        "financial_status": purchase.financial_status,
        "payment_method_summary": purchase.payment_method_summary,
        "subtotal_toman": purchase.subtotal_toman,
        "item_discount_toman": purchase.item_discount_toman,
        "purchase_discount_percent": purchase.purchase_discount_percent,
        "purchase_discount_toman": purchase.purchase_discount_toman,
        "total_discount_toman": purchase.total_discount_toman,
        "final_payable_toman": purchase.final_payable_toman,
        "paid_amount_toman": purchase.paid_amount_toman,
        "refunded_amount_toman": purchase.refunded_amount_toman,
        "remaining_balance_toman": purchase.remaining_balance_toman,
        "discount_details": purchase.discount_details,
        "campaign_snapshot": purchase.campaign_snapshot,
        "note": purchase.note,
        "items": [
            {
                "menu_item_id": it.menu_item_id,
                "product_name": it.product_name_snapshot,
                "unit_price_toman": it.unit_price_toman_snapshot,
                "quantity": it.quantity,
                "discount_percent": it.discount_percent,
                "final_line_toman": it.final_line_toman,
            }
            for it in items
        ],
        "payments": [
            {
                "id": p.pk,
                "method": p.method,
                "amount_toman": p.amount_toman,
            }
            for p in payments
        ],
    }


def recalculate_purchase_financials(purchase: Purchase) -> None:
    """Recompute paid_amount, remaining_balance, payment_method_summary, and financial_status."""
    payments = list(purchase.payments.all())
    paid_total = sum(int(p.amount_toman) for p in payments)
    if paid_total > purchase.final_payable_toman:
        raise FinancialRuleError("مبلغ پرداخت‌شده نمی‌تواند از مبلغ قابل پرداخت بیشتر باشد.")

    refunded = int(purchase.refunded_amount_toman)
    if refunded > paid_total:
        raise FinancialRuleError("مبلغ استرداد نمی‌تواند از مبلغ پرداخت‌شده بیشتر باشد.")

    remaining = max(0, purchase.final_payable_toman - paid_total)

    methods = {p.method for p in payments}
    if not methods:
        method_summary = (
            Purchase.PaymentSummary.COMPLEMENTARY
            if purchase.final_payable_toman == 0
            else Purchase.PaymentSummary.UNPAID
        )
    elif len(methods) == 1:
        method_summary = next(iter(methods))
    else:
        method_summary = Purchase.PaymentSummary.MIXED

    if refunded > 0 and refunded >= paid_total and paid_total > 0:
        fin_status = Purchase.FinancialStatus.REFUNDED
    elif refunded > 0:
        fin_status = Purchase.FinancialStatus.PARTIALLY_REFUNDED
    elif purchase.final_payable_toman == 0 or paid_total >= purchase.final_payable_toman:
        fin_status = Purchase.FinancialStatus.PAID
    elif paid_total > 0:
        fin_status = Purchase.FinancialStatus.PARTIALLY_PAID
    else:
        fin_status = Purchase.FinancialStatus.UNPAID

    purchase.paid_amount_toman = paid_total
    purchase.remaining_balance_toman = remaining
    purchase.payment_method_summary = method_summary
    purchase.financial_status = fin_status


SUCCESSFUL_PURCHASE_Q = Q(financial_status=Purchase.FinancialStatus.PAID) | Q(
    financial_status=Purchase.FinancialStatus.PARTIALLY_REFUNDED,
    remaining_balance_toman=0,
)


def is_purchase_loyalty_eligible(purchase: Purchase) -> bool:
    """Return True iff the purchase is eligible to hold a loyalty stamp.

    Rules:
    - Anonymous purchases or purchases without a linked customer never earn stamps.
    - A purchase earns a stamp only when fully paid (remaining_balance_toman == 0 and
      paid_amount_toman >= final_payable_toman, or zero-payable PAID purchase).
    - A partial refund preserves the stamp ONLY if the purchase was fully paid
      (remaining_balance_toman == 0); a partial refund on an underpaid purchase never creates a stamp.
    - A full refund (REFUNDED) or an underpaid purchase (UNPAID / PARTIALLY_PAID) is not eligible.
    """
    if purchase.is_anonymous or not purchase.customer_id:
        return False

    fully_paid = (
        purchase.remaining_balance_toman == 0
        and (purchase.final_payable_toman == 0 or purchase.paid_amount_toman >= purchase.final_payable_toman)
    )
    if purchase.financial_status == Purchase.FinancialStatus.PAID:
        return fully_paid
    if purchase.financial_status == Purchase.FinancialStatus.PARTIALLY_REFUNDED:
        return fully_paid
    return False


def reconcile_purchase_loyalty(purchase: Purchase, *, reason: str, actor) -> int:
    """Single authoritative reconciler keeping LoyaltyLedger in exact sync with purchase financial state.

    Returns the delta written (+1, -1, or 0 if already reconciled).
    Rules:
    - Anonymous purchases never earn stamps (desired = 0).
    - Linked customer purchases earn exactly 1 stamp only after full payment.
    - Partial refund of an originally fully paid purchase preserves its existing stamp.
    - Partial refund of an underpaid purchase does not create a stamp.
    - Moving out of eligible state (e.g. upward correction -> underpaid, or FULL REFUND -> REFUNDED)
      reverses the stamp (-1).
    - Subsequent full settlement awards the stamp (+1) again.
    - Completely idempotent on retries and repeated reconciliation; preserves full immutable ledger history.
    """
    if purchase.is_anonymous or not purchase.customer_id:
        return 0

    desired_stamps = 1 if is_purchase_loyalty_eligible(purchase) else 0
    current_net = int(
        LoyaltyLedger.objects.filter(purchase=purchase).aggregate(total=Sum("delta_stamps"))["total"] or 0
    )
    delta = desired_stamps - current_net
    if delta == 0:
        return 0

    LoyaltyLedger.objects.create(
        customer_id=purchase.customer_id,
        purchase=purchase,
        delta_stamps=delta,
        reason=reason[:255],
        actor=actor,
    )
    return delta


def _build_customer_metric_dict(
    *,
    count: int,
    net_spent: int,
    last_visit,
    stamps: int,
    threshold: int,
    effective_inactive_days: int,
    now,
    cutoff,
) -> dict:
    avg_spent = net_spent // count if count > 0 else 0
    is_inactive = bool(last_visit and last_visit <= cutoff)
    days_since = max(0, int((now - last_visit).total_seconds() // 86400)) if last_visit else None
    inactivity_reason = (
        f"بیش از {effective_inactive_days} روز از آخرین خرید موفق گذشته است ({days_since} روز)"
        if is_inactive
        else ""
    )
    return {
        "successful_purchase_count": count,
        "total_spent_toman": net_spent,
        "average_purchase_toman": avg_spent,
        "last_visit_at": last_visit.isoformat() if last_visit else None,
        "days_since_last_visit": days_since,
        "loyalty_stamps": stamps,
        "loyalty_threshold": threshold,
        "inactive_threshold_days": effective_inactive_days,
        "rewards_earned": stamps // threshold,
        "stamps_to_next_reward": threshold - (stamps % threshold) if stamps % threshold else threshold,
        "is_returning": count >= 2,
        "is_inactive": is_inactive,
        "inactivity_reason": inactivity_reason,
    }


def annotate_customers_with_crm_metrics(queryset, *, inactive_days: int | None = None, now=None):
    """Annotate an arbitrary Customer queryset with full-population PostgreSQL ORM CRM metrics.

    Eliminates Python-side slicing/truncation and avoids N+1 queries or join-multiplication bugs.
    Returns (annotated_queryset, settings_obj, effective_inactive_days, current_now, cutoff).
    """
    settings_obj = LoyaltySettings.get_solo()
    effective_inactive_days = max(
        1,
        int(inactive_days if inactive_days is not None else settings_obj.inactive_customer_days),
    )
    current = now if now is not None else timezone.now()
    cutoff = current - timezone.timedelta(days=effective_inactive_days)

    successful_purchases = Purchase.objects.filter(SUCCESSFUL_PURCHASE_Q, customer_id=OuterRef("pk"))
    purchase_count_sq = (
        successful_purchases.values("customer_id")
        .annotate(c=Count("id"))
        .values("c")[:1]
    )
    gross_paid_sq = (
        successful_purchases.values("customer_id")
        .annotate(s=Sum("paid_amount_toman"))
        .values("s")[:1]
    )
    total_refunded_sq = (
        successful_purchases.values("customer_id")
        .annotate(s=Sum("refunded_amount_toman"))
        .values("s")[:1]
    )
    last_visit_sq = (
        successful_purchases.values("customer_id")
        .annotate(m=Max("created_at"))
        .values("m")[:1]
    )
    loyalty_stamps_sq = (
        LoyaltyLedger.objects.filter(customer_id=OuterRef("pk"))
        .values("customer_id")
        .annotate(s=Sum("delta_stamps"))
        .values("s")[:1]
    )

    annotated = queryset.annotate(
        crm_successful_count=Coalesce(Subquery(purchase_count_sq, output_field=IntegerField()), Value(0)),
        crm_gross_paid=Coalesce(Subquery(gross_paid_sq, output_field=BigIntegerField()), Value(0)),
        crm_total_refunded=Coalesce(Subquery(total_refunded_sq, output_field=BigIntegerField()), Value(0)),
        crm_last_visit_at=Subquery(last_visit_sq, output_field=DateTimeField()),
        crm_loyalty_stamps_raw=Coalesce(Subquery(loyalty_stamps_sq, output_field=IntegerField()), Value(0)),
    ).annotate(
        crm_net_spent=Greatest(F("crm_gross_paid") - F("crm_total_refunded"), Value(0)),
        crm_is_returning=Case(
            When(crm_successful_count__gte=2, then=Value(True)),
            default=Value(False),
            output_field=BooleanField(),
        ),
        crm_is_inactive=Case(
            When(crm_last_visit_at__isnull=False, crm_last_visit_at__lte=cutoff, then=Value(True)),
            default=Value(False),
            output_field=BooleanField(),
        ),
    )
    return annotated, settings_obj, effective_inactive_days, current, cutoff


def build_metrics_map_from_annotated_customers(
    customers: list[Customer],
    *,
    settings_obj: LoyaltySettings,
    effective_inactive_days: int,
    now,
    cutoff,
) -> dict[int, dict]:
    threshold = max(1, int(settings_obj.threshold_purchases))
    return {
        c.pk: _build_customer_metric_dict(
            count=int(getattr(c, "crm_successful_count", 0) or 0),
            net_spent=max(0, int(getattr(c, "crm_net_spent", 0) or 0)),
            last_visit=getattr(c, "crm_last_visit_at", None),
            stamps=max(0, int(getattr(c, "crm_loyalty_stamps_raw", 0) or 0)),
            threshold=threshold,
            effective_inactive_days=effective_inactive_days,
            now=now,
            cutoff=cutoff,
        )
        for c in customers
    }


def get_customer_metrics_map(customer_ids: list[int], inactive_days: int | None = None) -> dict[int, dict]:
    """Compute CRM metrics for a batch of customers in 2 aggregate queries (no N+1)."""
    if not customer_ids:
        return {}

    purchase_stats = (
        Purchase.objects.filter(SUCCESSFUL_PURCHASE_Q, customer_id__in=customer_ids)
        .values("customer_id")
        .annotate(
            successful_count=Count("id"),
            gross_paid=Sum("paid_amount_toman"),
            total_refunded=Sum("refunded_amount_toman"),
            last_visit_at=Max("created_at"),
        )
    )
    loyalty_stats = (
        LoyaltyLedger.objects.filter(customer_id__in=customer_ids)
        .values("customer_id")
        .annotate(stamps=Sum("delta_stamps"))
    )
    stamp_map = {row["customer_id"]: max(0, int(row["stamps"] or 0)) for row in loyalty_stats}
    settings_obj = LoyaltySettings.get_solo()
    threshold = max(1, int(settings_obj.threshold_purchases))
    effective_inactive_days = max(
        1,
        int(inactive_days if inactive_days is not None else settings_obj.inactive_customer_days),
    )
    now = timezone.now()
    cutoff = now - timezone.timedelta(days=effective_inactive_days)

    stats_by_cid = {row["customer_id"]: row for row in purchase_stats}
    result: dict[int, dict] = {}
    for cid in customer_ids:
        row = stats_by_cid.get(cid)
        count = int(row["successful_count"] or 0) if row else 0
        net_spent = max(0, int(row["gross_paid"] or 0) - int(row["total_refunded"] or 0)) if row else 0
        last_visit = row["last_visit_at"] if row else None
        result[cid] = _build_customer_metric_dict(
            count=count,
            net_spent=net_spent,
            last_visit=last_visit,
            stamps=stamp_map.get(cid, 0),
            threshold=threshold,
            effective_inactive_days=effective_inactive_days,
            now=now,
            cutoff=cutoff,
        )

    return result
