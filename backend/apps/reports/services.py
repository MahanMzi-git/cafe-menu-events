"""Financial reporting and aggregation services for Sinadia (PR10).

Reuses canonical Purchase, PurchaseItem, PurchasePayment, and Expense models.
All monetary figures are integer Toman; all date boundaries use Asia/Tehran.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta

import jdatetime
from django.core.exceptions import ValidationError
from django.db.models import Count, F, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.catalog.calendar import (
    BUSINESS_TIME_ZONE,
    format_jalali_date,
    format_jalali_display_label,
    normalize_digits,
    to_persian_digits,
)
from apps.catalog.models import MenuCategory, MenuItem
from apps.expenses.models import Expense
from apps.expenses.services import parse_expense_date
from apps.sales.models import Purchase, PurchaseItem, PurchasePayment

MAX_REPORT_SPAN_DAYS = 366
DEFAULT_REPORT_SPAN_DAYS = 30

OPERATING_BALANCE_DISCLAIMER = (
    "تراز عملیاتی تقریبی صرفاً حاصل کسر هزینه‌های فعال ثبت‌شده (کافه و رویداد) از فروش خالص وصول‌شده "
    "(مبلغ پرداختی منهای استردادها در بازه انتخابی) است و شامل موجودی انبار، استهلاک، مالیات، "
    "بدهی‌های تسویه‌نشده یا سود و زیان حسابداری رسمی نمی‌شود."
)

PAYMENT_METHOD_LABELS = {
    PurchasePayment.Method.CASH: "نقدی",
    PurchasePayment.Method.POS_TERMINAL: "کارت‌خوان",
    PurchasePayment.Method.CARD_TO_CARD: "کارت‌به‌کارت",
}

PURCHASE_PAYMENT_FILTER_CHOICES = {
    Purchase.PaymentSummary.CASH,
    Purchase.PaymentSummary.POS_TERMINAL,
    Purchase.PaymentSummary.CARD_TO_CARD,
    Purchase.PaymentSummary.MIXED,
    Purchase.PaymentSummary.UNPAID,
    Purchase.PaymentSummary.COMPLEMENTARY,
}

EXPENSE_SCOPE_CHOICES = {
    "all",
    Expense.Scope.CAFE,
    Expense.Scope.EVENT,
}


def tehran_today(now: datetime | None = None) -> date:
    current = (now or timezone.now()).astimezone(BUSINESS_TIME_ZONE)
    return current.date()


def tehran_day_bounds(start_date: date, end_date: date) -> tuple[datetime, datetime]:
    """Return [start_of_start_date, start_of_day_after_end_date) in Asia/Tehran."""
    start_dt = datetime.combine(start_date, time.min, tzinfo=BUSINESS_TIME_ZONE)
    end_dt = datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=BUSINESS_TIME_ZONE)
    return start_dt, end_dt


def jalali_month_start(target_date: date) -> date:
    """Return the Gregorian date of the 1st day of the Jalali month containing target_date."""
    j_date = jdatetime.date.fromgregorian(date=target_date)
    return jdatetime.date(j_date.year, j_date.month, 1).togregorian()


def parse_report_filters(params: dict, *, now: datetime | None = None) -> dict:
    today = tehran_today(now)
    raw_from = (params.get("date_from") or "").strip()
    raw_to = (params.get("date_to") or "").strip()

    date_to = parse_expense_date(raw_to) if raw_to else today
    # An end-only historical report uses the 30 days ending on that date.
    date_from = parse_expense_date(raw_from) if raw_from else (date_to - timedelta(days=DEFAULT_REPORT_SPAN_DAYS - 1))

    if date_from > date_to:
        raise ValidationError({"date_from": "تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد."})
    span_days = (date_to - date_from).days + 1
    if span_days > MAX_REPORT_SPAN_DAYS:
        raise ValidationError({"date_to": f"حداکثر بازه گزارش‌گیری {MAX_REPORT_SPAN_DAYS} روز است."})

    raw_category = (params.get("category") or "").strip()
    category_obj = None
    if raw_category:
        cleaned_cat = normalize_digits(raw_category)
        if cleaned_cat.isdigit():
            category_obj = MenuCategory.objects.filter(pk=int(cleaned_cat)).first()
        if category_obj is None:
            category_obj = MenuCategory.objects.filter(name=raw_category).first()
        if category_obj is None:
            raise ValidationError({"category": "دسته‌بندی محصول انتخاب‌شده یافت نشد."})

    raw_product = (params.get("product") or "").strip()
    product_obj = None
    if raw_product:
        cleaned_prod = normalize_digits(raw_product)
        if cleaned_prod.isdigit():
            product_obj = MenuItem.objects.filter(pk=int(cleaned_prod)).first()
        if product_obj is None:
            product_obj = MenuItem.objects.filter(name=raw_product).first()
        if product_obj is None:
            raise ValidationError({"product": "محصول انتخاب‌شده یافت نشد."})

    payment_method = (params.get("payment_method") or "").strip().lower()
    if payment_method and payment_method not in PURCHASE_PAYMENT_FILTER_CHOICES:
        raise ValidationError({"payment_method": "روش پرداخت نامعتبر است."})

    expense_scope = (params.get("expense_scope") or "all").strip().lower() or "all"
    if expense_scope not in EXPENSE_SCOPE_CHOICES:
        raise ValidationError({"expense_scope": "حوزه هزینه باید all، cafe یا event باشد."})

    return {
        "date_from": date_from,
        "date_to": date_to,
        "span_days": span_days,
        "category": category_obj,
        "product": product_obj,
        "payment_method": payment_method,
        "expense_scope": expense_scope,
    }


def _filter_purchases(
    start_date: date,
    end_date: date,
    *,
    category: MenuCategory | None = None,
    product: MenuItem | None = None,
    payment_method: str = "",
):
    start_dt, end_dt = tehran_day_bounds(start_date, end_date)
    qs = Purchase.objects.filter(created_at__gte=start_dt, created_at__lt=end_dt)

    if payment_method:
        if payment_method in (
            Purchase.PaymentSummary.CASH,
            Purchase.PaymentSummary.POS_TERMINAL,
            Purchase.PaymentSummary.CARD_TO_CARD,
        ):
            qs = qs.filter(Q(payment_method_summary=payment_method) | Q(payments__method=payment_method))
        else:
            qs = qs.filter(payment_method_summary=payment_method)

    if category is not None:
        qs = qs.filter(
            Q(items__menu_item__category=category) | Q(items__category_name_snapshot=category.name)
        )
    if product is not None:
        qs = qs.filter(
            Q(items__menu_item=product) | Q(items__product_name_snapshot=product.name)
        )

    # Deduplicate purchase IDs so multi-item / multi-payment joins never double count purchases.
    purchase_ids = qs.values_list("pk", flat=True).distinct()
    return Purchase.objects.filter(pk__in=purchase_ids)


def _aggregate_purchase_totals(qs) -> dict:
    non_void_qs = qs.exclude(financial_status=Purchase.FinancialStatus.VOIDED)
    agg = non_void_qs.aggregate(
        total_count=Count("pk"),
        subtotal_toman=Coalesce(Sum("subtotal_toman"), 0),
        item_discount_toman=Coalesce(Sum("item_discount_toman"), 0),
        purchase_discount_toman=Coalesce(Sum("purchase_discount_toman"), 0),
        total_discount_toman=Coalesce(Sum("total_discount_toman"), 0),
        final_payable_toman=Coalesce(Sum("final_payable_toman"), 0),
        paid_amount_toman=Coalesce(Sum("paid_amount_toman"), 0),
        refunded_amount_toman=Coalesce(Sum("refunded_amount_toman"), 0),
        remaining_balance_toman=Coalesce(Sum("remaining_balance_toman"), 0),
    )
    net_sales = int(agg["paid_amount_toman"]) - int(agg["refunded_amount_toman"])
    active_count = non_void_qs.exclude(financial_status=Purchase.FinancialStatus.REFUNDED).count()
    avg_purchase = round(net_sales / active_count) if active_count > 0 else 0

    status_rows = (
        qs.values("financial_status")
        .annotate(
            count=Count("pk"),
            payable_toman=Coalesce(Sum("final_payable_toman"), 0),
            paid_toman=Coalesce(Sum("paid_amount_toman"), 0),
            refunded_toman=Coalesce(Sum("refunded_amount_toman"), 0),
        )
    )
    by_status = {row["financial_status"]: row for row in status_rows}

    refunded_full = by_status.get(Purchase.FinancialStatus.REFUNDED, {})
    refunded_partial = by_status.get(Purchase.FinancialStatus.PARTIALLY_REFUNDED, {})
    unpaid_row = by_status.get(Purchase.FinancialStatus.UNPAID, {})
    partially_paid_row = by_status.get(Purchase.FinancialStatus.PARTIALLY_PAID, {})
    voided_row = by_status.get(Purchase.FinancialStatus.VOIDED, {})

    return {
        "total_purchase_count": int(agg["total_count"]),
        "active_purchase_count": int(active_count),
        "subtotal_toman": int(agg["subtotal_toman"]),
        "item_discount_toman": int(agg["item_discount_toman"]),
        "purchase_discount_toman": int(agg["purchase_discount_toman"]),
        "total_discount_toman": int(agg["total_discount_toman"]),
        "final_payable_toman": int(agg["final_payable_toman"]),
        "paid_amount_toman": int(agg["paid_amount_toman"]),
        "refunded_amount_toman": int(agg["refunded_amount_toman"]),
        "net_sales_toman": int(net_sales),
        "remaining_balance_toman": int(agg["remaining_balance_toman"]),
        "average_purchase_toman": int(avg_purchase),
        "refunds_and_cancellations": {
            "full_refund_count": int(refunded_full.get("count", 0)),
            "full_refund_toman": int(refunded_full.get("refunded_toman", 0)),
            "partial_refund_count": int(refunded_partial.get("count", 0)),
            "partial_refund_toman": int(refunded_partial.get("refunded_toman", 0)),
            "total_refunded_toman": int(agg["refunded_amount_toman"]),
            "unpaid_count": int(unpaid_row.get("count", 0)),
            "unpaid_toman": int(unpaid_row.get("payable_toman", 0)),
            "partially_paid_count": int(partially_paid_row.get("count", 0)),
            "voided_count": int(voided_row.get("count", 0)),
            "voided_toman": int(voided_row.get("payable_toman", 0)),
        },
    }


def _aggregate_expenses(start_date: date, end_date: date, *, expense_scope: str = "all") -> dict:
    base_qs = Expense.objects.filter(incurred_on__gte=start_date, incurred_on__lte=end_date)
    if expense_scope in (Expense.Scope.CAFE, Expense.Scope.EVENT):
        base_qs = base_qs.filter(scope=expense_scope)

    active_qs = base_qs.filter(status=Expense.Status.ACTIVE)
    voided_qs = base_qs.filter(status=Expense.Status.VOIDED)

    cafe_agg = active_qs.filter(scope=Expense.Scope.CAFE).aggregate(
        total=Coalesce(Sum("amount_toman"), 0),
        count=Count("pk"),
    )
    event_agg = active_qs.filter(scope=Expense.Scope.EVENT).aggregate(
        total=Coalesce(Sum("amount_toman"), 0),
        count=Count("pk"),
    )
    voided_agg = voided_qs.aggregate(
        total=Coalesce(Sum("amount_toman"), 0),
        count=Count("pk"),
    )

    total_active = int(cafe_agg["total"]) + int(event_agg["total"])
    total_active_count = int(cafe_agg["count"]) + int(event_agg["count"])

    by_category_rows = (
        active_qs.values("category_id", "category__name", "scope")
        .annotate(total_toman=Coalesce(Sum("amount_toman"), 0), count=Count("pk"))
        .order_by("-total_toman", "category__name")[:10]
    )

    return {
        "cafe_expenses_toman": int(cafe_agg["total"]),
        "cafe_expenses_count": int(cafe_agg["count"]),
        "event_expenses_toman": int(event_agg["total"]),
        "event_expenses_count": int(event_agg["count"]),
        "total_expenses_toman": int(total_active),
        "total_expenses_count": int(total_active_count),
        "voided_expenses_toman": int(voided_agg["total"]),
        "voided_expenses_count": int(voided_agg["count"]),
        "by_category": [
            {
                "category_id": row["category_id"],
                "category_name": row["category__name"],
                "scope": row["scope"],
                "scope_label": "کافه" if row["scope"] == Expense.Scope.CAFE else "رویداد",
                "total_toman": int(row["total_toman"]),
                "count": int(row["count"]),
            }
            for row in by_category_rows
        ],
    }


def _pct_delta(current: int, previous: int) -> float | None:
    if previous == 0:
        return None if current == 0 else 100.0
    return round(((current - previous) / previous) * 100.0, 1)


def build_financial_report(params: dict, *, now: datetime | None = None) -> dict:
    """Compute the complete Sinadia financial management dashboard payload."""
    filters = parse_report_filters(params, now=now)
    date_from: date = filters["date_from"]
    date_to: date = filters["date_to"]
    span_days: int = filters["span_days"]
    category: MenuCategory | None = filters["category"]
    product: MenuItem | None = filters["product"]
    payment_method: str = filters["payment_method"]
    expense_scope: str = filters["expense_scope"]

    today = tehran_today(now)

    # 1. Headline rolling KPIs (always Asia/Tehran calendar, unfiltered by date range so managers see live pulse)
    today_qs = _filter_purchases(today, today)
    week_qs = _filter_purchases(today - timedelta(days=6), today)
    month_qs = _filter_purchases(jalali_month_start(today), today)

    today_agg = _aggregate_purchase_totals(today_qs)
    week_agg = _aggregate_purchase_totals(week_qs)
    month_agg = _aggregate_purchase_totals(month_qs)

    headline = {
        "tehran_today": today.isoformat(),
        "tehran_today_jalali": format_jalali_date(today, persian_digits=True),
        "tehran_today_label": format_jalali_display_label(today),
        "today_sales_toman": today_agg["net_sales_toman"],
        "today_purchase_count": today_agg["active_purchase_count"],
        "weekly_sales_toman": week_agg["net_sales_toman"],
        "weekly_purchase_count": week_agg["active_purchase_count"],
        "monthly_sales_toman": month_agg["net_sales_toman"],
        "monthly_purchase_count": month_agg["active_purchase_count"],
    }

    # 2. Filtered period sales & expenses
    filtered_purchases = _filter_purchases(
        date_from,
        date_to,
        category=category,
        product=product,
        payment_method=payment_method,
    )
    sales_summary = _aggregate_purchase_totals(filtered_purchases)
    expense_summary = _aggregate_expenses(date_from, date_to, expense_scope=expense_scope)

    approx_balance = sales_summary["net_sales_toman"] - expense_summary["total_expenses_toman"]

    # 3. Previous contiguous period comparison
    prev_to = date_from - timedelta(days=1)
    prev_from = prev_to - timedelta(days=span_days - 1)
    prev_purchases = _filter_purchases(
        prev_from,
        prev_to,
        category=category,
        product=product,
        payment_method=payment_method,
    )
    prev_sales = _aggregate_purchase_totals(prev_purchases)
    prev_expenses = _aggregate_expenses(prev_from, prev_to, expense_scope=expense_scope)
    prev_balance = prev_sales["net_sales_toman"] - prev_expenses["total_expenses_toman"]

    comparison = {
        "previous_date_from": prev_from.isoformat(),
        "previous_date_to": prev_to.isoformat(),
        "previous_date_from_jalali": format_jalali_date(prev_from, persian_digits=True),
        "previous_date_to_jalali": format_jalali_date(prev_to, persian_digits=True),
        "previous_net_sales_toman": prev_sales["net_sales_toman"],
        "net_sales_delta_toman": sales_summary["net_sales_toman"] - prev_sales["net_sales_toman"],
        "net_sales_delta_percent": _pct_delta(sales_summary["net_sales_toman"], prev_sales["net_sales_toman"]),
        "previous_purchase_count": prev_sales["active_purchase_count"],
        "purchase_count_delta": sales_summary["active_purchase_count"] - prev_sales["active_purchase_count"],
        "previous_expenses_toman": prev_expenses["total_expenses_toman"],
        "expenses_delta_toman": expense_summary["total_expenses_toman"] - prev_expenses["total_expenses_toman"],
        "expenses_delta_percent": _pct_delta(expense_summary["total_expenses_toman"], prev_expenses["total_expenses_toman"]),
        "previous_operating_balance_toman": prev_balance,
        "operating_balance_delta_toman": approx_balance - prev_balance,
    }

    # 4. Top-selling products & categories (exclude fully refunded and voided purchases)
    line_qs = PurchaseItem.objects.filter(
        purchase__in=filtered_purchases.exclude(
            financial_status__in=(Purchase.FinancialStatus.REFUNDED, Purchase.FinancialStatus.VOIDED)
        )
    )
    if category is not None:
        line_qs = line_qs.filter(Q(menu_item__category=category) | Q(category_name_snapshot=category.name))
    if product is not None:
        line_qs = line_qs.filter(Q(menu_item=product) | Q(product_name_snapshot=product.name))

    top_products_rows = (
        line_qs.values("product_name_snapshot", "category_name_snapshot")
        .annotate(
            quantity_sold=Coalesce(Sum("quantity"), 0),
            gross_toman=Coalesce(Sum("line_subtotal_toman"), 0),
            discount_toman=Coalesce(Sum("discount_amount_toman"), 0),
            net_toman=Coalesce(Sum("final_line_toman"), 0),
        )
        .order_by("-net_toman", "-quantity_sold", "product_name_snapshot")[:10]
    )
    top_products = [
        {
            "product_name": row["product_name_snapshot"],
            "category_name": row["category_name_snapshot"] or "بدون دسته‌بندی",
            "quantity_sold": int(row["quantity_sold"]),
            "gross_toman": int(row["gross_toman"]),
            "discount_toman": int(row["discount_toman"]),
            "net_toman": int(row["net_toman"]),
        }
        for row in top_products_rows
    ]

    top_categories_rows = (
        line_qs.values("category_name_snapshot")
        .annotate(
            quantity_sold=Coalesce(Sum("quantity"), 0),
            net_toman=Coalesce(Sum("final_line_toman"), 0),
            order_count=Count("purchase_id", distinct=True),
        )
        .order_by("-net_toman", "-quantity_sold", "category_name_snapshot")[:10]
    )
    top_categories = [
        {
            "category_name": row["category_name_snapshot"] or "بدون دسته‌بندی",
            "quantity_sold": int(row["quantity_sold"]),
            "order_count": int(row["order_count"]),
            "net_toman": int(row["net_toman"]),
        }
        for row in top_categories_rows
    ]

    # 5. Payment method breakdown from actual PurchasePayment entries (exact for split/mixed payments)
    payment_qs = PurchasePayment.objects.filter(purchase__in=filtered_purchases)
    if payment_method in (
        Purchase.PaymentSummary.CASH,
        Purchase.PaymentSummary.POS_TERMINAL,
        Purchase.PaymentSummary.CARD_TO_CARD,
    ):
        payment_qs = payment_qs.filter(method=payment_method)

    payment_rows = (
        payment_qs.values("method")
        .annotate(
            total_toman=Coalesce(Sum("amount_toman"), 0),
            entry_count=Count("pk"),
            purchase_count=Count("purchase_id", distinct=True),
        )
    )
    payment_map = {row["method"]: row for row in payment_rows}
    total_payment_entries_toman = sum(int(row["total_toman"]) for row in payment_rows)

    payment_breakdown = []
    for method_key in (
        PurchasePayment.Method.POS_TERMINAL,
        PurchasePayment.Method.CASH,
        PurchasePayment.Method.CARD_TO_CARD,
    ):
        row = payment_map.get(method_key, {})
        amt = int(row.get("total_toman", 0))
        share = round((amt / total_payment_entries_toman) * 100.0, 1) if total_payment_entries_toman > 0 else 0.0
        payment_breakdown.append(
            {
                "method": method_key,
                "label": PAYMENT_METHOD_LABELS[method_key],
                "amount_toman": amt,
                "entry_count": int(row.get("entry_count", 0)),
                "purchase_count": int(row.get("purchase_count", 0)),
                "share_percent": share,
            }
        )
    mixed_purchase_count = filtered_purchases.filter(payment_method_summary=Purchase.PaymentSummary.MIXED).count()

    # 6. Busy sales hours (Asia/Tehran) & daily trend
    hour_buckets: dict[int, dict[str, int]] = {h: {"count": 0, "net_toman": 0} for h in range(24)}
    daily_sales_map: dict[date, dict[str, int]] = defaultdict(lambda: {"net_sales_toman": 0, "purchase_count": 0})

    for created_at, paid_amt, refunded_amt, fin_status in filtered_purchases.values_list(
        "created_at", "paid_amount_toman", "refunded_amount_toman", "financial_status"
    ):
        local_dt = created_at.astimezone(BUSINESS_TIME_ZONE)
        net_val = int(paid_amt) - int(refunded_amt)
        if fin_status not in (Purchase.FinancialStatus.REFUNDED, Purchase.FinancialStatus.VOIDED):
            hour_buckets[local_dt.hour]["count"] += 1
            daily_sales_map[local_dt.date()]["purchase_count"] += 1
        hour_buckets[local_dt.hour]["net_toman"] += net_val
        daily_sales_map[local_dt.date()]["net_sales_toman"] += net_val

    busy_hours = [
        {
            "hour": h,
            "label": f"{to_persian_digits(f'{h:02d}')}:۰۰ تا {to_persian_digits(f'{(h + 1) % 24:02d}')}:۰۰",
            "purchase_count": hour_buckets[h]["count"],
            "net_sales_toman": hour_buckets[h]["net_toman"],
        }
        for h in range(24)
        if hour_buckets[h]["count"] > 0 or hour_buckets[h]["net_toman"] > 0
    ]
    peak_hour = max(busy_hours, key=lambda item: (item["purchase_count"], item["net_sales_toman"]), default=None)

    daily_expense_map: dict[date, int] = defaultdict(int)
    active_exp_qs = Expense.objects.filter(
        incurred_on__gte=date_from,
        incurred_on__lte=date_to,
        status=Expense.Status.ACTIVE,
    )
    if expense_scope in (Expense.Scope.CAFE, Expense.Scope.EVENT):
        active_exp_qs = active_exp_qs.filter(scope=expense_scope)
    for row in active_exp_qs.values("incurred_on").annotate(total=Coalesce(Sum("amount_toman"), 0)):
        daily_expense_map[row["incurred_on"]] = int(row["total"])

    daily_trend = []
    cursor = date_from
    while cursor <= date_to:
        s_day = daily_sales_map.get(cursor, {"net_sales_toman": 0, "purchase_count": 0})
        e_day = daily_expense_map.get(cursor, 0)
        if span_days <= 35 or s_day["net_sales_toman"] > 0 or e_day > 0 or s_day["purchase_count"] > 0:
            daily_trend.append(
                {
                    "date": cursor.isoformat(),
                    "date_jalali": format_jalali_date(cursor, persian_digits=True),
                    "net_sales_toman": s_day["net_sales_toman"],
                    "expenses_toman": e_day,
                    "purchase_count": s_day["purchase_count"],
                }
            )
        cursor += timedelta(days=1)

    return {
        "generated_at": (now or timezone.now()).astimezone(BUSINESS_TIME_ZONE).isoformat(),
        "generated_at_jalali": format_jalali_date(today, persian_digits=True),
        "filters": {
            "date_from": date_from.isoformat(),
            "date_to": date_to.isoformat(),
            "date_from_jalali": format_jalali_date(date_from, persian_digits=True),
            "date_to_jalali": format_jalali_date(date_to, persian_digits=True),
            "span_days": span_days,
            "category_id": category.pk if category else None,
            "category_name": category.name if category else "",
            "product_id": product.pk if product else None,
            "product_name": product.name if product else "",
            "payment_method": payment_method,
            "expense_scope": expense_scope,
        },
        "headline": headline,
        "sales": sales_summary,
        "expenses": expense_summary,
        "operating_overview": {
            "net_sales_toman": sales_summary["net_sales_toman"],
            "cafe_expenses_toman": expense_summary["cafe_expenses_toman"],
            "event_expenses_toman": expense_summary["event_expenses_toman"],
            "total_expenses_toman": expense_summary["total_expenses_toman"],
            "approximate_operating_balance_toman": approx_balance,
            "is_formal_accounting_profit": False,
            "disclaimer": OPERATING_BALANCE_DISCLAIMER,
        },
        "comparison": comparison,
        "payment_breakdown": payment_breakdown,
        "mixed_purchase_count": int(mixed_purchase_count),
        "top_products": top_products,
        "top_categories": top_categories,
        "busy_hours": busy_hours,
        "peak_hour": peak_hour,
        "daily_trend": daily_trend,
    }


def get_report_filter_options() -> dict:
    categories = list(MenuCategory.objects.order_by("position", "pk").values("id", "name"))
    products = list(
        MenuItem.objects.select_related("category")
        .order_by("category__position", "position", "pk")
        .values("id", "name", "category_id", "category__name")
    )
    return {
        "categories": categories,
        "products": [
            {
                "id": p["id"],
                "name": p["name"],
                "category_id": p["category_id"],
                "category_name": p["category__name"] or "",
            }
            for p in products
        ],
        "payment_methods": [
            {"value": "", "label": "همه روش‌های پرداخت"},
            {"value": Purchase.PaymentSummary.POS_TERMINAL, "label": "کارت‌خوان"},
            {"value": Purchase.PaymentSummary.CASH, "label": "نقدی"},
            {"value": Purchase.PaymentSummary.CARD_TO_CARD, "label": "کارت‌به‌کارت"},
            {"value": Purchase.PaymentSummary.MIXED, "label": "ترکیبی"},
            {"value": Purchase.PaymentSummary.UNPAID, "label": "پرداخت‌نشده"},
            {"value": Purchase.PaymentSummary.COMPLEMENTARY, "label": "تخفیف ۱۰۰٪"},
        ],
        "expense_scopes": [
            {"value": "all", "label": "همه هزینه‌ها (کافه و رویداد)"},
            {"value": Expense.Scope.CAFE, "label": "فقط هزینه‌های کافه"},
            {"value": Expense.Scope.EVENT, "label": "فقط هزینه‌های رویداد"},
        ],
    }
