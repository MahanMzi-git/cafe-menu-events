"""Views for Sinadia simple purchase/sales registration, payments, CRM, loyalty, and financial audit."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
import re

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsManagerUser, IsStaffUser, is_reports_viewer, is_sales_manager
from apps.catalog.calendar import BUSINESS_TIME_ZONE, normalize_digits, parse_jalali_date
from apps.catalog.locks import acquire_catalog_consistency_lock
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
from .serializers import (
    CustomerSerializer,
    DiscountCampaignSerializer,
    LoyaltyLedgerSerializer,
    LoyaltySettingsSerializer,
    PaymentEntryInputSerializer,
    PurchaseCorrectSerializer,
    PurchaseCreateSerializer,
    PurchaseRefundSerializer,
    PurchaseSerializer,
    PurchaseVoidSerializer,
)
from .services import (
    SUCCESSFUL_PURCHASE_Q,
    CampaignRuleSpec,
    FinancialRuleError,
    annotate_customers_with_crm_metrics,
    build_campaign_preview,
    build_metrics_map_from_annotated_customers,
    build_purchase_snapshot,
    campaign_spec_from_snapshot,
    compute_catalog_fingerprint,
    compute_payment_payload_hash,
    compute_purchase_payload_hash,
    compute_purchase_pricing,
    extract_campaign_spec,
    extract_manual_line_discount_percent,
    format_receipt_code,
    get_customer_metrics_map,
    issue_campaign_preview_token,
    next_purchase_number,
    recalculate_purchase_financials,
    reconcile_purchase_loyalty,
    serialize_campaign_snapshot,
    verify_campaign_preview_token,
)


class SalesManagementAPIView(APIView):
    """Base API view ensuring Cache-Control: no-store on all sensitive sales/CRM responses (SEC-01)."""

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


MAX_PURCHASE_PAGE_SIZE = 100
DEFAULT_PURCHASE_PAGE_SIZE = 20


def _parse_filter_date(raw_value: str, field_name: str) -> date:
    """Parse ISO YYYY-MM-DD or Jalali 13xx/14xx-MM-DD query date into a canonical Gregorian date."""
    cleaned = normalize_digits((raw_value or "").strip())
    match = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", cleaned)
    if not match:
        raise ValueError(f"فرمت تاریخ {field_name} نامعتبر است (YYYY-MM-DD یا تاریخ شمسی).")
    year = int(match.group(1))
    if 1200 <= year <= 1599:
        try:
            return parse_jalali_date(cleaned)
        except DjangoValidationError as exc:
            raise ValueError(f"تاریخ شمسی {field_name} معتبر نیست.") from exc
    try:
        return date(year, int(match.group(2)), int(match.group(3)))
    except ValueError as exc:
        raise ValueError(f"تاریخ {field_name} معتبر نیست.") from exc


def _parse_positive_int_param(raw_value: str | None, *, default: int, field_name: str, max_value: int | None = None) -> int:
    if raw_value is None or str(raw_value).strip() == "":
        return default
    cleaned = normalize_digits(str(raw_value).strip())
    if not cleaned.isdigit():
        raise ValueError(f"مقدار {field_name} باید عدد صحیح مثبت باشد.")
    parsed = int(cleaned)
    if parsed < 1:
        raise ValueError(f"مقدار {field_name} باید حداقل ۱ باشد.")
    if max_value is not None and parsed > max_value:
        raise ValueError(f"حداکثر مقدار مجاز برای {field_name} برابر {max_value} است.")
    return parsed


def _idempotency_conflict_response() -> Response:
    return Response(
        {"detail": "کلید یکتای ارسال قبلاً برای درخواست متفاوتی استفاده شده است."},
        status=status.HTTP_409_CONFLICT,
    )


def _extract_idempotency_key(request, validated_data: dict) -> str:
    header_val = (request.headers.get("Idempotency-Key") or "").strip()
    body_val = (validated_data.get("idempotency_key") or "").strip()
    return (header_val or body_val)[:128]


def _purchase_queryset():
    return Purchase.objects.select_related(
        "customer",
        "created_by",
        "updated_by",
    ).prefetch_related(
        "items__menu_item",
        "payments__recorded_by",
        "audit_logs__actor",
    )


def _sales_summary_dict(purchases=None) -> dict:
    source = Purchase.objects if purchases is None else purchases
    agg = source.filter(SUCCESSFUL_PURCHASE_Q).aggregate(
        total_purchases=Count("id"),
        gross_paid=Sum("paid_amount_toman"),
        total_refunded=Sum("refunded_amount_toman"),
    )
    total_purchases = int(agg["total_purchases"] or 0)
    net_revenue = max(0, int(agg["gross_paid"] or 0) - int(agg["total_refunded"] or 0))
    return {
        "successful_purchase_count": total_purchases,
        "net_sales_toman": net_revenue,
        "average_purchase_toman": net_revenue // total_purchases if total_purchases > 0 else 0,
    }


class CustomerListCreateView(SalesManagementAPIView):
    permission_classes = [IsStaffUser]

    def get(self, request):
        phone_q = (request.query_params.get("phone") or "").strip()
        text_q = (request.query_params.get("q") or "").strip()
        status_filter = (request.query_params.get("status") or "").strip().lower()
        try:
            page = max(1, int(request.query_params.get("page") or 1))
        except ValueError:
            page = 1
        try:
            page_size = min(100, max(1, int(request.query_params.get("page_size") or 50)))
        except ValueError:
            page_size = 50

        qs = Customer.objects.all()
        if phone_q:
            norm = normalize_phone(phone_q)
            if norm:
                qs = qs.filter(Q(normalized_phone__icontains=norm) | Q(phone__icontains=phone_q))
            else:
                qs = qs.filter(phone__icontains=phone_q)
        if text_q:
            norm_text = normalize_phone(text_q)
            q_filter = Q(name__icontains=text_q) | Q(phone__icontains=text_q) | Q(note__icontains=text_q)
            if norm_text:
                q_filter |= Q(normalized_phone__icontains=norm_text)
            qs = qs.filter(q_filter)

        annotated, settings_obj, eff_days, current_now, cutoff = annotate_customers_with_crm_metrics(qs)
        if status_filter == "inactive":
            annotated = annotated.filter(crm_is_inactive=True)
        elif status_filter == "returning":
            annotated = annotated.filter(crm_is_returning=True)
        elif status_filter == "active":
            annotated = annotated.filter(crm_successful_count__gte=1, crm_is_inactive=False)

        total_filtered = annotated.count()
        offset = (page - 1) * page_size
        customers = list(annotated.order_by("-updated_at", "-pk")[offset : offset + page_size])
        metrics_map = build_metrics_map_from_annotated_customers(
            customers,
            settings_obj=settings_obj,
            effective_inactive_days=eff_days,
            now=current_now,
            cutoff=cutoff,
        )
        total_pages = max(1, (total_filtered + page_size - 1) // page_size)
        return Response(
            {
                "customers": CustomerSerializer(
                    customers,
                    many=True,
                    context={"metrics_map": metrics_map},
                ).data,
                "pagination": {
                    "page": page,
                    "page_size": page_size,
                    "total_filtered": total_filtered,
                    "total_pages": total_pages,
                },
            }
        )

    def post(self, request):
        serializer = CustomerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        name = (serializer.validated_data.get("name") or "").strip()
        phone = (serializer.validated_data.get("phone") or "").strip()
        note = (serializer.validated_data.get("note") or "").strip()
        norm = normalize_phone(phone)

        if not name and not norm:
            return Response(
                {"detail": "برای ثبت مشتری حداقل نام یا شماره تلفن لازم است."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if norm:
            existing = Customer.objects.filter(normalized_phone=norm).first()
            if existing is not None:
                metrics_map = get_customer_metrics_map([existing.pk])
                return Response(
                    {
                        "customer": CustomerSerializer(existing, context={"metrics_map": metrics_map}).data,
                        "existing": True,
                    },
                    status=status.HTTP_200_OK,
                )

        try:
            with transaction.atomic():
                customer = Customer.objects.create(name=name, phone=phone, note=note)
        except IntegrityError:
            if norm:
                existing = Customer.objects.filter(normalized_phone=norm).first()
                if existing is not None:
                    metrics_map = get_customer_metrics_map([existing.pk])
                    return Response(
                        {
                            "customer": CustomerSerializer(existing, context={"metrics_map": metrics_map}).data,
                            "existing": True,
                        },
                        status=status.HTTP_200_OK,
                    )
            return Response(
                {"detail": "تداخل هم‌زمان در ثبت مشتری رخ داد. لطفاً مجدداً تلاش کنید."},
                status=status.HTTP_409_CONFLICT,
            )

        metrics_map = get_customer_metrics_map([customer.pk])
        return Response(
            {
                "customer": CustomerSerializer(customer, context={"metrics_map": metrics_map}).data,
                "existing": False,
            },
            status=status.HTTP_201_CREATED,
        )


class CustomerDetailView(SalesManagementAPIView):
    permission_classes = [IsStaffUser]

    def get(self, request, pk: int):
        customer = get_object_or_404(Customer, pk=pk)
        metrics_map = get_customer_metrics_map([customer.pk])
        purchases = list(_purchase_queryset().filter(customer=customer)[:50])
        loyalty_entries = list(
            LoyaltyLedger.objects.select_related("actor", "purchase").filter(customer=customer)[:50]
        )
        return Response(
            {
                "customer": CustomerSerializer(customer, context={"metrics_map": metrics_map}).data,
                "purchases": PurchaseSerializer(purchases, many=True).data,
                "loyalty_history": LoyaltyLedgerSerializer(loyalty_entries, many=True).data,
            }
        )

    def patch(self, request, pk: int):
        try:
            with transaction.atomic():
                customer = get_object_or_404(Customer.objects.select_for_update(), pk=pk)
                serializer = CustomerSerializer(customer, data=request.data, partial=True)
                serializer.is_valid(raise_exception=True)

                if "phone" in serializer.validated_data:
                    new_phone = (serializer.validated_data["phone"] or "").strip()
                    if new_phone != customer.phone and not is_sales_manager(request.user):
                        return Response(
                            {"detail": "تغییر شماره تلفن مشتری فقط توسط مدیر مجاز است."},
                            status=status.HTTP_403_FORBIDDEN,
                        )
                    new_norm = normalize_phone(new_phone)
                    if new_norm:
                        conflict = Customer.objects.filter(normalized_phone=new_norm).exclude(pk=customer.pk).first()
                        if conflict is not None:
                            return Response(
                                {"phone": ["این شماره تلفن قبلاً برای مشتری دیگری ثبت شده است."]},
                                status=status.HTTP_400_BAD_REQUEST,
                            )
                    customer.phone = new_phone
                if "name" in serializer.validated_data:
                    customer.name = (serializer.validated_data["name"] or "").strip()
                if "note" in serializer.validated_data:
                    customer.note = (serializer.validated_data["note"] or "").strip()

                customer.save()
        except IntegrityError:
            return Response(
                {"phone": ["این شماره تلفن قبلاً برای مشتری دیگری ثبت شده است."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        metrics_map = get_customer_metrics_map([customer.pk])
        return Response({"customer": CustomerSerializer(customer, context={"metrics_map": metrics_map}).data})


class CustomerMetricsView(SalesManagementAPIView):
    permission_classes = [IsStaffUser]

    def get(self, request):
        status_filter = (request.query_params.get("status") or "all").strip().lower()
        text_q = (request.query_params.get("q") or "").strip()
        try:
            page = max(1, int(request.query_params.get("page") or 1))
        except ValueError:
            page = 1
        try:
            page_size = min(100, max(1, int(request.query_params.get("page_size") or 50)))
        except ValueError:
            page_size = 50

        # Global aggregates across the ENTIRE Customer population (no arbitrary 200-row cap)
        full_annotated, settings_obj, eff_days, current_now, cutoff = annotate_customers_with_crm_metrics(
            Customer.objects.all()
        )
        summary_agg = full_annotated.aggregate(
            total_customers=Count("id"),
            new_customers=Count("id", filter=Q(crm_successful_count=1)),
            returning_customers=Count("id", filter=Q(crm_is_returning=True)),
            inactive_customers=Count("id", filter=Q(crm_is_inactive=True)),
        )

        filtered = full_annotated
        if text_q:
            norm_text = normalize_phone(text_q)
            q_filter = Q(name__icontains=text_q) | Q(phone__icontains=text_q) | Q(note__icontains=text_q)
            if norm_text:
                q_filter |= Q(normalized_phone__icontains=norm_text)
            filtered = filtered.filter(q_filter)

        if status_filter == "inactive":
            filtered = filtered.filter(crm_is_inactive=True)
        elif status_filter == "returning":
            filtered = filtered.filter(crm_is_returning=True)
        elif status_filter == "active":
            filtered = filtered.filter(crm_successful_count__gte=1, crm_is_inactive=False)

        total_filtered = filtered.count()
        offset = (page - 1) * page_size
        ranked_page = list(
            filtered.order_by("-crm_net_spent", "-crm_successful_count", "pk")[offset : offset + page_size]
        )
        metrics_map = build_metrics_map_from_annotated_customers(
            ranked_page,
            settings_obj=settings_obj,
            effective_inactive_days=eff_days,
            now=current_now,
            cutoff=cutoff,
        )
        total_pages = max(1, (total_filtered + page_size - 1) // page_size)

        return Response(
            {
                "summary": {
                    **_sales_summary_dict(),
                    "total_customers": int(summary_agg["total_customers"] or 0),
                    "new_customers": int(summary_agg["new_customers"] or 0),
                    "returning_customers": int(summary_agg["returning_customers"] or 0),
                    "inactive_customers": int(summary_agg["inactive_customers"] or 0),
                    "inactive_threshold_days": eff_days,
                },
                "loyalty_settings": LoyaltySettingsSerializer(settings_obj).data,
                "pagination": {
                    "page": page,
                    "page_size": page_size,
                    "total_filtered": total_filtered,
                    "total_pages": total_pages,
                    "status": status_filter,
                },
                "customers": CustomerSerializer(
                    ranked_page,
                    many=True,
                    context={"metrics_map": metrics_map},
                ).data,
            }
        )


class PurchaseListCreateView(SalesManagementAPIView):
    permission_classes = [IsStaffUser]

    def get(self, request):
        report_mode = request.query_params.get("report_filters") == "1"
        if report_mode and not is_reports_viewer(request.user):
            self.permission_denied(request)
        try:
            page = _parse_positive_int_param(
                request.query_params.get("page"),
                default=1,
                field_name="page",
            )
            page_size = _parse_positive_int_param(
                request.query_params.get("page_size"),
                default=DEFAULT_PURCHASE_PAGE_SIZE,
                field_name="page_size",
                max_value=MAX_PURCHASE_PAGE_SIZE,
            )
            raw_date_from = (request.query_params.get("date_from") or "").strip()
            raw_date_to = (request.query_params.get("date_to") or "").strip()
            parsed_from = _parse_filter_date(raw_date_from, "date_from") if raw_date_from and not report_mode else None
            parsed_to = _parse_filter_date(raw_date_to, "date_to") if raw_date_to and not report_mode else None
            if parsed_from and parsed_to and parsed_from > parsed_to:
                raise ValueError("تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد.")
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        qs = _purchase_queryset()
        fin_status = (request.query_params.get("status") or "").strip().lower()
        method = (request.query_params.get("payment_method") or "").strip().lower()
        customer_id = (request.query_params.get("customer_id") or "").strip()
        q = (request.query_params.get("q") or "").strip()

        if fin_status:
            qs = qs.filter(financial_status=fin_status)
        if report_mode:
            # Reuse the report's Tehran window, item snapshots and split payment rules.
            from apps.reports.services import _filter_purchases, parse_report_filters

            try:
                filters = parse_report_filters(request.query_params)
            except DjangoValidationError as exc:
                return Response({"detail": exc.messages[0]}, status=status.HTTP_400_BAD_REQUEST)
            parsed_from, parsed_to = filters["date_from"], filters["date_to"]
            matched = _filter_purchases(
                filters["date_from"], filters["date_to"], category=filters["category"],
                product=filters["product"], payment_method=filters["payment_method"],
            )
            qs = qs.filter(pk__in=matched.values("pk"))
        elif method:
            qs = qs.filter(payment_method_summary=method)
        if customer_id.isdigit():
            qs = qs.filter(customer_id=int(customer_id))
        if q:
            digit_q = normalize_digits(q)
            q_filter = (
                Q(receipt_code__icontains=q)
                | Q(customer_name_snapshot__icontains=q)
                | Q(customer_phone_snapshot__icontains=q)
                | Q(customer__name__icontains=q)
                | Q(customer__phone__icontains=q)
                | Q(note__icontains=q)
            )
            if digit_q and digit_q != q:
                q_filter |= Q(receipt_code__icontains=digit_q)
            norm_q = normalize_phone(q)
            if norm_q:
                q_filter |= Q(customer__normalized_phone__icontains=norm_q) | Q(
                    customer_phone_snapshot__icontains=norm_q
                )
            qs = qs.filter(q_filter)
        if not report_mode and parsed_from is not None:
            start_dt = datetime.combine(parsed_from, time.min, tzinfo=BUSINESS_TIME_ZONE)
            qs = qs.filter(created_at__gte=start_dt)
        if not report_mode and parsed_to is not None:
            end_exclusive_dt = datetime.combine(parsed_to + timedelta(days=1), time.min, tzinfo=BUSINESS_TIME_ZONE)
            qs = qs.filter(created_at__lt=end_exclusive_dt)

        total_filtered = qs.count()
        total_pages = max(1, (total_filtered + page_size - 1) // page_size)
        offset = (page - 1) * page_size
        purchases = list(qs[offset : offset + page_size])
        return Response(
            {
                "server_time": timezone.now().isoformat(),
                "summary": _sales_summary_dict(qs) if request.query_params.get("filtered_summary") == "1" else _sales_summary_dict(),
                "loyalty_settings": LoyaltySettingsSerializer(LoyaltySettings.get_solo()).data,
                "pagination": {
                    "page": page,
                    "page_size": page_size,
                    "total_filtered": total_filtered,
                    "total_pages": total_pages,
                    "date_from": parsed_from.isoformat() if parsed_from else None,
                    "date_to": parsed_to.isoformat() if parsed_to else None,
                },
                "purchases": PurchaseSerializer(purchases, many=True).data,
            }
        )

    def post(self, request):
        serializer = PurchaseCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = _extract_idempotency_key(request, data) or None
        payload_hash = compute_purchase_payload_hash(data) if idem_key else ""

        if idem_key:
            existing = _purchase_queryset().filter(idempotency_key=idem_key).first()
            if existing is not None:
                if existing.idempotency_payload_hash and existing.idempotency_payload_hash != payload_hash:
                    return _idempotency_conflict_response()
                return Response(
                    {"purchase": PurchaseSerializer(existing).data, "idempotent_replay": True},
                    status=status.HTTP_200_OK,
                )

        try:
            with transaction.atomic():
                if idem_key:
                    existing = _purchase_queryset().filter(idempotency_key=idem_key).first()
                    if existing is not None:
                        if existing.idempotency_payload_hash and existing.idempotency_payload_hash != payload_hash:
                            return _idempotency_conflict_response()
                        return Response(
                            {"purchase": PurchaseSerializer(existing).data, "idempotent_replay": True},
                            status=status.HTTP_200_OK,
                        )

                campaign = None
                if data.get("campaign_id"):
                    campaign = get_object_or_404(
                        DiscountCampaign.objects.prefetch_related(
                            "included_items",
                            "included_categories",
                            "excluded_items",
                            "excluded_categories",
                        ),
                        pk=data["campaign_id"],
                    )

                menu_ids = {item["menu_item_id"] for item in data["items"]}
                menu_map = {
                    m.pk: m
                    for m in MenuItem.objects.select_related("category").filter(pk__in=menu_ids)
                }

                # SYS-P2-04: Reject unavailable items by default; allow only with explicit manager override.
                unavailable_items = []
                seen_unavail = set()
                for entry in data["items"]:
                    m_obj = menu_map.get(entry["menu_item_id"])
                    if m_obj is not None and not m_obj.is_available and m_obj.pk not in seen_unavail:
                        seen_unavail.add(m_obj.pk)
                        unavailable_items.append(m_obj)

                allow_unavailable_override = bool(data.get("allow_unavailable_override", False))
                unavailable_override_meta = None
                if unavailable_items:
                    names_str = "، ".join(m.name for m in unavailable_items)
                    if not allow_unavailable_override:
                        transaction.set_rollback(True)
                        return Response(
                            {
                                "detail": (
                                    f"محصول ناموجود است و امکان ثبت فروش عادی آن وجود ندارد: {names_str}. "
                                    "در صورت ضرورت، مدیر می‌تواند با تأیید صریح ثبت کند."
                                ),
                                "code": "unavailable_items",
                                "unavailable_item_ids": [m.pk for m in unavailable_items],
                            },
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    if not is_sales_manager(request.user):
                        transaction.set_rollback(True)
                        return Response(
                            {"detail": "فقط مدیر مجاز به ثبت فروش استثنایی برای محصولات ناموجود است."},
                            status=status.HTTP_403_FORBIDDEN,
                        )
                    unavailable_override_meta = {
                        "confirmed_by": request.user.username,
                        "item_ids": [m.pk for m in unavailable_items],
                        "item_names": [m.name for m in unavailable_items],
                    }

                try:
                    pricing = compute_purchase_pricing(
                        items_input=data["items"],
                        menu_map=menu_map,
                        purchase_discount_percent=data.get("purchase_discount_percent", 0),
                        campaign=campaign,
                    )
                except FinancialRuleError as exc:
                    transaction.set_rollback(True)
                    return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

                settlement_mode = data.get("settlement_mode")
                if settlement_mode in (
                    PurchasePayment.Method.CASH,
                    PurchasePayment.Method.POS_TERMINAL,
                    PurchasePayment.Method.CARD_TO_CARD,
                ):
                    payments_in = (
                        [
                            {
                                "method": settlement_mode,
                                "amount_toman": pricing.final_payable_toman,
                                "note": "",
                            }
                        ]
                        if pricing.final_payable_toman > 0
                        else []
                    )
                elif settlement_mode == "unpaid":
                    payments_in = []
                else:
                    payments_in = data.get("payments") or []

                total_initial_payment = sum(int(p["amount_toman"]) for p in payments_in)
                if total_initial_payment > pricing.final_payable_toman:
                    transaction.set_rollback(True)
                    return Response(
                        {"detail": "مجموع مبالغ پرداختی نمی‌تواند بیشتر از مبلغ قابل پرداخت باشد."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                # Resolve or create customer ONLY after all pricing, campaign, and payment validations succeed (AUD-001).
                customer = None
                cust_name = (data.get("customer_name") or "").strip()
                cust_phone = (data.get("customer_phone") or "").strip()
                cust_id = data.get("customer_id")

                if cust_id is not None:
                    customer = get_object_or_404(Customer.objects.select_for_update(), pk=cust_id)
                    cust_name = customer.name
                    cust_phone = customer.phone
                elif cust_phone:
                    norm_phone = normalize_phone(cust_phone)
                    customer = Customer.objects.select_for_update().filter(normalized_phone=norm_phone).first()
                    if customer is None:
                        try:
                            with transaction.atomic():
                                customer = Customer.objects.create(name=cust_name, phone=cust_phone)
                        except IntegrityError:
                            customer = Customer.objects.select_for_update().get(normalized_phone=norm_phone)
                            cust_name = customer.name or cust_name
                            cust_phone = customer.phone
                    else:
                        cust_name = customer.name or cust_name
                        cust_phone = customer.phone
                elif cust_name:
                    customer = Customer.objects.create(name=cust_name, phone="")

                is_anonymous = customer is None

                discount_details_payload = dict(pricing.discount_details or {})
                if unavailable_override_meta is not None:
                    discount_details_payload["unavailable_override"] = unavailable_override_meta

                p_num = next_purchase_number()
                purchase = Purchase.objects.create(
                    purchase_number=p_num,
                    receipt_code=format_receipt_code(p_num),
                    customer=customer,
                    is_anonymous=is_anonymous,
                    customer_name_snapshot=cust_name,
                    customer_phone_snapshot=cust_phone,
                    note=(data.get("note") or "").strip(),
                    subtotal_toman=pricing.subtotal_toman,
                    item_discount_toman=pricing.item_discount_toman,
                    purchase_discount_percent=pricing.purchase_discount_percent,
                    purchase_discount_toman=pricing.purchase_discount_toman,
                    total_discount_toman=pricing.total_discount_toman,
                    final_payable_toman=pricing.final_payable_toman,
                    remaining_balance_toman=pricing.final_payable_toman,
                    discount_details=discount_details_payload,
                    campaign_snapshot=serialize_campaign_snapshot(campaign),
                    idempotency_key=idem_key,
                    idempotency_payload_hash=payload_hash,
                    created_by=request.user,
                    updated_by=request.user,
                )

                PurchaseItem.objects.bulk_create(
                    [
                        PurchaseItem(
                            purchase=purchase,
                            menu_item=line.menu_item,
                            product_name_snapshot=line.menu_item.name,
                            category_name_snapshot=line.menu_item.category.name if line.menu_item.category_id else "",
                            unit_price_toman_snapshot=line.unit_price_toman,
                            quantity=line.quantity,
                            line_subtotal_toman=line.line_subtotal_toman,
                            discount_percent=line.discount_percent,
                            discount_amount_toman=line.discount_amount_toman,
                            final_line_toman=line.final_line_toman,
                            discount_source=line.discount_source,
                            position=idx,
                        )
                        for idx, line in enumerate(pricing.lines, start=1)
                    ]
                )

                for entry in payments_in:
                    entry_key = (entry.get("idempotency_key") or "").strip() or None
                    PurchasePayment.objects.create(
                        purchase=purchase,
                        method=entry["method"],
                        amount_toman=entry["amount_toman"],
                        note=(entry.get("note") or "").strip(),
                        idempotency_key=entry_key,
                        idempotency_payload_hash=compute_payment_payload_hash(entry) if entry_key else "",
                        recorded_by=request.user,
                    )

                recalculate_purchase_financials(purchase)
                purchase.save(
                    update_fields=[
                        "paid_amount_toman",
                        "remaining_balance_toman",
                        "payment_method_summary",
                        "financial_status",
                        "updated_at",
                    ]
                )
                reconcile_purchase_loyalty(
                    purchase,
                    reason=f"امتیاز خرید موفق {purchase.receipt_code}",
                    actor=request.user,
                )

                audit_reason = "ثبت اولیه فاکتور خرید"
                if unavailable_override_meta is not None:
                    override_names = "، ".join(unavailable_override_meta["item_names"])
                    audit_reason = f"ثبت اولیه فاکتور خرید (تأیید استثنایی مدیر برای محصول ناموجود: {override_names})"

                PurchaseAuditLog.objects.create(
                    purchase=purchase,
                    action=PurchaseAuditLog.Action.CREATED,
                    revision_number=1,
                    reason=audit_reason,
                    before_snapshot={},
                    after_snapshot=build_purchase_snapshot(purchase),
                    amount_delta_toman=purchase.final_payable_toman,
                    actor=request.user,
                )
        except IntegrityError:
            if idem_key:
                existing = _purchase_queryset().filter(idempotency_key=idem_key).first()
                if existing is not None:
                    if existing.idempotency_payload_hash and existing.idempotency_payload_hash != payload_hash:
                        return _idempotency_conflict_response()
                    return Response(
                        {"purchase": PurchaseSerializer(existing).data, "idempotent_replay": True},
                        status=status.HTTP_200_OK,
                    )
            return Response(
                {"detail": "تداخل هم‌زمان در ثبت فاکتور رخ داد. لطفاً مجدداً تلاش کنید."},
                status=status.HTTP_409_CONFLICT,
            )

        refreshed = _purchase_queryset().get(pk=purchase.pk)
        return Response(
            {"purchase": PurchaseSerializer(refreshed).data, "idempotent_replay": False},
            status=status.HTTP_201_CREATED,
        )


class PurchaseDetailView(SalesManagementAPIView):
    permission_classes = [IsStaffUser]

    def get(self, request, pk: int):
        purchase = get_object_or_404(_purchase_queryset(), pk=pk)
        return Response({"purchase": PurchaseSerializer(purchase).data})


class PurchasePaymentCreateView(SalesManagementAPIView):
    permission_classes = [IsStaffUser]

    def post(self, request, pk: int):
        serializer = PaymentEntryInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = _extract_idempotency_key(request, data) or None
        payload_hash = compute_payment_payload_hash(data) if idem_key else ""

        try:
            with transaction.atomic():
                purchase = get_object_or_404(Purchase.objects.select_for_update(), pk=pk)
                if idem_key:
                    existing_pay = PurchasePayment.objects.filter(purchase=purchase, idempotency_key=idem_key).first()
                    if existing_pay is not None:
                        if existing_pay.idempotency_payload_hash and existing_pay.idempotency_payload_hash != payload_hash:
                            return _idempotency_conflict_response()
                        refreshed = _purchase_queryset().get(pk=purchase.pk)
                        return Response(
                            {"purchase": PurchaseSerializer(refreshed).data, "idempotent_replay": True},
                            status=status.HTTP_200_OK,
                        )

                if purchase.financial_status == Purchase.FinancialStatus.VOIDED:
                    return Response(
                        {"detail": "برای فاکتور باطل‌شده نمی‌توان پرداخت ثبت کرد."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if purchase.financial_status == Purchase.FinancialStatus.REFUNDED:
                    return Response(
                        {"detail": "برای فاکتور مستردشده نمی‌توان پرداخت جدید ثبت کرد."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                if purchase.paid_amount_toman + int(data["amount_toman"]) > purchase.final_payable_toman:
                    return Response(
                        {
                            "detail": (
                                f"مبلغ پرداختی بیشتر از مانده قابل پرداخت "
                                f"({purchase.remaining_balance_toman:,} تومان) است."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                PurchasePayment.objects.create(
                    purchase=purchase,
                    method=data["method"],
                    amount_toman=data["amount_toman"],
                    note=(data.get("note") or "").strip(),
                    idempotency_key=idem_key,
                    idempotency_payload_hash=payload_hash,
                    recorded_by=request.user,
                )
                recalculate_purchase_financials(purchase)
                purchase.updated_by = request.user
                purchase.save(
                    update_fields=[
                        "paid_amount_toman",
                        "remaining_balance_toman",
                        "payment_method_summary",
                        "financial_status",
                        "updated_by",
                        "updated_at",
                    ]
                )
                reconcile_purchase_loyalty(
                    purchase,
                    reason=f"امتیاز تسویه کامل {purchase.receipt_code}",
                    actor=request.user,
                )
        except IntegrityError:
            if idem_key:
                existing_pay = PurchasePayment.objects.filter(purchase_id=pk, idempotency_key=idem_key).first()
                if existing_pay is not None:
                    if existing_pay.idempotency_payload_hash and existing_pay.idempotency_payload_hash != payload_hash:
                        return _idempotency_conflict_response()
                    refreshed = _purchase_queryset().get(pk=pk)
                    return Response(
                        {"purchase": PurchaseSerializer(refreshed).data, "idempotent_replay": True},
                        status=status.HTTP_200_OK,
                    )
            return Response(
                {"detail": "تداخل هم‌زمان در ثبت پرداخت رخ داد. لطفاً مجدداً تلاش کنید."},
                status=status.HTTP_409_CONFLICT,
            )

        refreshed = _purchase_queryset().get(pk=purchase.pk)
        return Response(
            {"purchase": PurchaseSerializer(refreshed).data, "idempotent_replay": False},
            status=status.HTTP_201_CREATED,
        )


class PurchaseCorrectView(SalesManagementAPIView):
    """Manager-only audited correction of a completed purchase."""

    permission_classes = [IsManagerUser]

    def post(self, request, pk: int):
        serializer = PurchaseCorrectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        with transaction.atomic():
            purchase = get_object_or_404(Purchase.objects.select_for_update(), pk=pk)
            if purchase.financial_status == Purchase.FinancialStatus.VOIDED:
                return Response(
                    {"detail": "فاکتور باطل‌شده قابل اصلاح نیست."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if purchase.financial_status == Purchase.FinancialStatus.REFUNDED:
                return Response(
                    {"detail": "فاکتور کاملاً مستردشده قابل اصلاح نیست."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            before_snap = build_purchase_snapshot(purchase)
            old_final = purchase.final_payable_toman

            if "items" in data or "purchase_discount_percent" in data:
                items_in = data.get("items")
                if items_in is None:
                    existing_items = list(purchase.items.all())
                    if any(it.menu_item_id is None for it in existing_items):
                        return Response(
                            {
                                "detail": (
                                    "این فاکتور شامل محصول حذف‌شده از منو است. "
                                    "امکان تغییر تخفیف کلی بدون ارسال فهرست کامل اقلام معتبر وجود ندارد؛ "
                                    "برای حفظ سوابق تاریخی فقط توضیح فاکتور را اصلاح کنید یا فهرست کامل اقلام معتبر ارسال نمایید."
                                )
                            },
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    items_in = [
                        {
                            "menu_item_id": it.menu_item_id,
                            "quantity": it.quantity,
                            "discount_percent": extract_manual_line_discount_percent(it),
                        }
                        for it in existing_items
                    ]
                menu_ids = {entry["menu_item_id"] for entry in items_in}
                menu_map = {
                    m.pk: m
                    for m in MenuItem.objects.select_related("category").filter(pk__in=menu_ids)
                }
                original_campaign_spec = campaign_spec_from_snapshot(purchase.campaign_snapshot)
                if "purchase_discount_percent" in data:
                    new_pct = data["purchase_discount_percent"]
                elif original_campaign_spec is not None:
                    # Preserve original manual purchase discount separately from campaign percentage
                    new_pct = int((purchase.discount_details or {}).get("manual_purchase_discount_percent", 0))
                else:
                    new_pct = purchase.purchase_discount_percent
                try:
                    pricing = compute_purchase_pricing(
                        items_input=items_in,
                        menu_map=menu_map,
                        purchase_discount_percent=new_pct,
                        campaign=original_campaign_spec,
                        bypass_active_check=True,
                    )
                except FinancialRuleError as exc:
                    return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

                if pricing.final_payable_toman < purchase.paid_amount_toman:
                    return Response(
                        {
                            "detail": (
                                "مبلغ جدید فاکتور کمتر از مبلغ پرداخت‌شده است. "
                                "ابتدا از بخش استرداد مبلغ اضافه را برگشت بزنید."
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                purchase.items.all().delete()
                PurchaseItem.objects.bulk_create(
                    [
                        PurchaseItem(
                            purchase=purchase,
                            menu_item=line.menu_item,
                            product_name_snapshot=line.menu_item.name,
                            category_name_snapshot=line.menu_item.category.name if line.menu_item.category_id else "",
                            unit_price_toman_snapshot=line.unit_price_toman,
                            quantity=line.quantity,
                            line_subtotal_toman=line.line_subtotal_toman,
                            discount_percent=line.discount_percent,
                            discount_amount_toman=line.discount_amount_toman,
                            final_line_toman=line.final_line_toman,
                            discount_source=line.discount_source,
                            position=idx,
                        )
                        for idx, line in enumerate(pricing.lines, start=1)
                    ]
                )
                purchase.subtotal_toman = pricing.subtotal_toman
                purchase.item_discount_toman = pricing.item_discount_toman
                purchase.purchase_discount_percent = pricing.purchase_discount_percent
                purchase.purchase_discount_toman = pricing.purchase_discount_toman
                purchase.total_discount_toman = pricing.total_discount_toman
                purchase.final_payable_toman = pricing.final_payable_toman
                purchase.discount_details = pricing.discount_details

            if "note" in data:
                purchase.note = (data["note"] or "").strip()

            purchase.current_revision += 1
            purchase.updated_by = request.user
            recalculate_purchase_financials(purchase)
            purchase.save()

            loyalty_delta = reconcile_purchase_loyalty(
                purchase,
                reason=f"تعدیل امتیاز پس از اصلاح فاکتور {purchase.receipt_code}: {data['reason']}",
                actor=request.user,
            )

            after_snap = build_purchase_snapshot(purchase)
            PurchaseAuditLog.objects.create(
                purchase=purchase,
                action=PurchaseAuditLog.Action.CORRECTED,
                revision_number=purchase.current_revision,
                reason=data["reason"],
                before_snapshot=before_snap,
                after_snapshot=after_snap,
                amount_delta_toman=purchase.final_payable_toman - old_final,
                actor=request.user,
            )

        refreshed = _purchase_queryset().get(pk=purchase.pk)
        return Response(
            {"purchase": PurchaseSerializer(refreshed).data, "loyalty_delta_stamps": loyalty_delta},
            status=status.HTTP_200_OK,
        )


class PurchaseRefundView(SalesManagementAPIView):
    """Manager-only full or partial refund with mandatory reason and loyalty reversal."""

    permission_classes = [IsManagerUser]

    def post(self, request, pk: int):
        serializer = PurchaseRefundSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        with transaction.atomic():
            purchase = get_object_or_404(Purchase.objects.select_for_update(), pk=pk)
            if purchase.financial_status == Purchase.FinancialStatus.VOIDED:
                return Response(
                    {"detail": "برای فاکتور باطل‌شده امکان استرداد وجود ندارد."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            refundable = purchase.paid_amount_toman - purchase.refunded_amount_toman
            if refundable <= 0:
                return Response(
                    {"detail": "مبلغ قابل استردادی برای این فاکتور باقی نمانده است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            refund_amount = refundable if data.get("full_refund") else int(data["amount_toman"])
            if refund_amount > refundable:
                return Response(
                    {"detail": f"حداکثر مبلغ قابل استرداد {refundable:,} تومان است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            before_snap = build_purchase_snapshot(purchase)
            purchase.refunded_amount_toman += refund_amount
            purchase.current_revision += 1
            purchase.updated_by = request.user
            recalculate_purchase_financials(purchase)
            purchase.save()

            is_full = purchase.financial_status == Purchase.FinancialStatus.REFUNDED
            loyalty_delta = reconcile_purchase_loyalty(
                purchase,
                reason=f"برگشت امتیاز به‌دلیل استرداد کامل {purchase.receipt_code}: {data['reason']}",
                actor=request.user,
            )
            loyalty_reversed = loyalty_delta < 0

            PurchaseAuditLog.objects.create(
                purchase=purchase,
                action=PurchaseAuditLog.Action.FULL_REFUND if is_full else PurchaseAuditLog.Action.PARTIAL_REFUND,
                revision_number=purchase.current_revision,
                reason=data["reason"],
                before_snapshot=before_snap,
                after_snapshot=build_purchase_snapshot(purchase),
                amount_delta_toman=-refund_amount,
                actor=request.user,
            )

        refreshed = _purchase_queryset().get(pk=purchase.pk)
        return Response(
            {
                "purchase": PurchaseSerializer(refreshed).data,
                "refunded_amount_toman": refund_amount,
                "loyalty_stamp_reversed": loyalty_reversed,
            },
            status=status.HTTP_200_OK,
        )


class PurchaseVoidView(SalesManagementAPIView):
    """Manager-only auditable voiding of strictly unpaid purchases (SYS-P2-06A)."""

    permission_classes = [IsManagerUser]

    def post(self, request, pk: int):
        serializer = PurchaseVoidSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        with transaction.atomic():
            purchase = get_object_or_404(Purchase.objects.select_for_update(), pk=pk)
            if purchase.financial_status == Purchase.FinancialStatus.VOIDED:
                return Response(
                    {"detail": "این فاکتور قبلاً باطل شده است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            if (
                purchase.financial_status != Purchase.FinancialStatus.UNPAID
                or purchase.paid_amount_toman > 0
                or purchase.payments.exists()
            ):
                return Response(
                    {
                        "detail": (
                            "فقط فاکتورهای پرداخت‌نشده و بدون پرداخت ثبت‌شده قابل ابطال هستند. "
                            "برای فاکتورهای دارای پرداخت از بخش استرداد وجه استفاده کنید."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            before_snap = build_purchase_snapshot(purchase)
            old_payable = int(purchase.final_payable_toman)
            purchase.financial_status = Purchase.FinancialStatus.VOIDED
            purchase.remaining_balance_toman = 0
            purchase.current_revision += 1
            purchase.updated_by = request.user
            purchase.save(
                update_fields=[
                    "financial_status",
                    "remaining_balance_toman",
                    "current_revision",
                    "updated_by",
                    "updated_at",
                ]
            )

            PurchaseAuditLog.objects.create(
                purchase=purchase,
                action=PurchaseAuditLog.Action.VOIDED,
                revision_number=purchase.current_revision,
                reason=data["reason"],
                before_snapshot=before_snap,
                after_snapshot=build_purchase_snapshot(purchase),
                amount_delta_toman=-old_payable,
                actor=request.user,
            )

        refreshed = _purchase_queryset().get(pk=purchase.pk)
        return Response({"purchase": PurchaseSerializer(refreshed).data}, status=status.HTTP_200_OK)


class LoyaltySettingsView(SalesManagementAPIView):
    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsManagerUser()]

    def get(self, request):
        return Response({"loyalty_settings": LoyaltySettingsSerializer(LoyaltySettings.get_solo()).data})

    def patch(self, request):
        settings_obj = LoyaltySettings.get_solo()
        serializer = LoyaltySettingsSerializer(settings_obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"loyalty_settings": serializer.data})


_CAMPAIGN_RULE_FIELDS = frozenset(
    {
        "name",
        "description",
        "scope",
        "discount_type",
        "percentage",
        "fixed_amount_toman",
        "stackable",
        "menu_item",
        "category",
        "included_items",
        "included_categories",
        "excluded_items",
        "excluded_categories",
        "starts_at",
        "ends_at",
    }
)


class DiscountCampaignListCreateView(SalesManagementAPIView):
    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsManagerUser()]

    def get(self, request):
        campaigns = list(
            DiscountCampaign.objects.prefetch_related(
                "included_items",
                "included_categories",
                "excluded_items",
                "excluded_categories",
            ).all()[:100]
        )
        return Response({"campaigns": DiscountCampaignSerializer(campaigns, many=True).data})

    def post(self, request):
        serializer = DiscountCampaignSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        # F-09: New campaigns MUST always be created as inactive drafts; reject explicit is_active=true.
        if "is_active" in (request.data or {}) and serializer.validated_data.get("is_active") is True:
            return Response(
                {
                    "is_active": ["کمپین جدید باید ابتدا به‌صورت پیش‌نویس (غیرفعال) ثبت و پس از پیش‌نمایش فعال شود."],
                    "detail": "ایجاد مستقیم کمپین فعال مجاز نیست. ابتدا پیش‌نویس بسازید و پیش‌نمایش را تایید کنید.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        campaign = serializer.save(is_active=False)
        return Response({"campaign": DiscountCampaignSerializer(campaign).data}, status=status.HTTP_201_CREATED)


class DiscountCampaignDetailView(SalesManagementAPIView):
    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsManagerUser()]

    def get(self, request, pk: int):
        campaign = get_object_or_404(
            DiscountCampaign.objects.prefetch_related(
                "included_items",
                "included_categories",
                "excluded_items",
                "excluded_categories",
            ),
            pk=pk,
        )
        return Response({"campaign": DiscountCampaignSerializer(campaign).data})

    def patch(self, request, pk: int):
        req_data = request.data or {}
        raw_active = req_data.get("is_active")
        wants_activation = raw_active is True or (
            isinstance(raw_active, str) and raw_active.strip().lower() in ("true", "1")
        )
        with transaction.atomic():
            # F-15 Global Lock Order: catalog_consistency_lock -> DiscountCampaign select_for_update()
            if wants_activation:
                acquire_catalog_consistency_lock()
            campaign = get_object_or_404(
                DiscountCampaign.objects.select_for_update().prefetch_related(
                    "included_items",
                    "included_categories",
                    "excluded_items",
                    "excluded_categories",
                ),
                pk=pk,
            )
            serializer = DiscountCampaignSerializer(campaign, data=request.data, partial=True)
            serializer.is_valid(raise_exception=True)

            rule_edits = any(field in serializer.validated_data for field in _CAMPAIGN_RULE_FIELDS)
            requested_active = serializer.validated_data.get("is_active")

            # F-09 Defect B: Active campaign rule edits must NEVER remain active without a fresh preview.
            if campaign.is_active and rule_edits:
                if "is_active" in req_data and requested_active is True:
                    return Response(
                        {
                            "detail": "تغییر قوانین کمپین فعال بدون غیرفعال‌سازی و پیش‌نمایش مجدد مجاز نیست.",
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                updated = serializer.save(is_active=False, last_preview_consumed=True)
                return Response(
                    {
                        "campaign": DiscountCampaignSerializer(updated).data,
                        "deactivated_for_repreview": True,
                    }
                )

            # F-09, F-13 & F-15 Activation: atomic under catalog_consistency_lock + campaign row lock.
            activating = (not campaign.is_active) and (requested_active is True)
            if activating:
                if not wants_activation:
                    # Fallback if is_active was passed as string "true" -> acquire consistency lock safely
                    acquire_catalog_consistency_lock()
                if rule_edits:
                    return Response(
                        {
                            "detail": "ابتدا تغییرات پیش‌نویس را ذخیره کرده و پیش‌نمایش جدید دریافت کنید، سپس فعال‌سازی را تایید نمایید.",
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                current_spec = extract_campaign_spec(campaign)
                current_cat_hash = compute_catalog_fingerprint()
                token = req_data.get("preview_token")
                token_ok, token_err = verify_campaign_preview_token(
                    token=token,
                    spec=current_spec,
                    manager_user_id=request.user.pk,
                    expected_nonce=campaign.last_preview_nonce,
                    already_consumed=campaign.last_preview_consumed,
                    catalog_fingerprint=current_cat_hash,
                )
                if not token_ok:
                    return Response({"detail": token_err}, status=status.HTTP_400_BAD_REQUEST)

                preview = build_campaign_preview(spec=current_spec)
                if preview["catalog_fingerprint"] != current_cat_hash:
                    return Response(
                        {"detail": "تغییر هم‌زمان در کاتالوگ منو تشخیص داده شد. لطفاً پیش‌نمایش جدید بگیرید."},
                        status=status.HTTP_409_CONFLICT,
                    )
                if not preview["can_activate"]:
                    return Response(
                        {
                            "detail": " ".join(preview["blocking_errors"]),
                            "blocking_errors": preview["blocking_errors"],
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )

                updated = serializer.save(is_active=True, last_preview_consumed=True)
                return Response({"campaign": DiscountCampaignSerializer(updated).data})

            updated = serializer.save()
        return Response({"campaign": DiscountCampaignSerializer(updated).data})


class DiscountCampaignPreviewView(SalesManagementAPIView):
    """Read-only manager preview using the exact live compute_purchase_pricing() engine.

    Never mutates the database and never activates any campaign.
    Issues a server-signed preview_token when previewing a persisted, activatable campaign.
    """

    permission_classes = [IsManagerUser]

    def post(self, request):
        data = request.data or {}
        campaign_id = data.get("campaign_id")
        existing = None
        if campaign_id is not None and str(campaign_id).strip() != "":
            existing = get_object_or_404(
                DiscountCampaign.objects.prefetch_related(
                    "included_items",
                    "included_categories",
                    "excluded_items",
                    "excluded_categories",
                ),
                pk=campaign_id,
            )

        if existing is not None:
            serializer = DiscountCampaignSerializer(existing, data=data, partial=True)
            if not serializer.is_valid():
                return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
            v = serializer.validated_data
            base_spec = extract_campaign_spec(existing)
            inc_items = (
                {m.pk for m in v["included_items"]}
                if "included_items" in v
                else set(base_spec.included_item_ids)
            )
            mi_fk = v.get("menu_item", existing.menu_item)
            if mi_fk is not None:
                inc_items.add(mi_fk.pk)
            inc_cats = (
                {c.pk for c in v["included_categories"]}
                if "included_categories" in v
                else set(base_spec.included_category_ids)
            )
            cat_fk = v.get("category", existing.category)
            if cat_fk is not None:
                inc_cats.add(cat_fk.pk)
            exc_items = (
                {m.pk for m in v["excluded_items"]}
                if "excluded_items" in v
                else set(base_spec.excluded_item_ids)
            )
            exc_cats = (
                {c.pk for c in v["excluded_categories"]}
                if "excluded_categories" in v
                else set(base_spec.excluded_category_ids)
            )
            spec = CampaignRuleSpec(
                campaign_id=existing.pk,
                name=v.get("name", existing.name),
                description=v.get("description", existing.description),
                scope=v.get("scope", existing.scope),
                discount_type=v.get("discount_type", existing.discount_type),
                percentage=int(v.get("percentage", existing.percentage) or 0),
                fixed_amount_toman=int(v.get("fixed_amount_toman", existing.fixed_amount_toman) or 0),
                stackable=bool(v.get("stackable", existing.stackable)),
                is_active=bool(existing.is_active),
                starts_at=v.get("starts_at", existing.starts_at),
                ends_at=v.get("ends_at", existing.ends_at),
                included_item_ids=frozenset(inc_items),
                included_category_ids=frozenset(inc_cats),
                excluded_item_ids=frozenset(exc_items),
                excluded_category_ids=frozenset(exc_cats),
            )
        else:
            serializer = DiscountCampaignSerializer(data=data)
            if not serializer.is_valid():
                return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
            v = serializer.validated_data
            inc_items = {m.pk for m in v.get("included_items", [])}
            if v.get("menu_item") is not None:
                inc_items.add(v["menu_item"].pk)
            inc_cats = {c.pk for c in v.get("included_categories", [])}
            if v.get("category") is not None:
                inc_cats.add(v["category"].pk)
            exc_items = {m.pk for m in v.get("excluded_items", [])}
            exc_cats = {c.pk for c in v.get("excluded_categories", [])}
            spec = CampaignRuleSpec(
                campaign_id=None,
                name=v.get("name", ""),
                description=v.get("description", ""),
                scope=v.get("scope", DiscountCampaign.Scope.PURCHASE),
                discount_type=v.get("discount_type", DiscountCampaign.DiscountType.PERCENTAGE),
                percentage=int(v.get("percentage", 0) or 0),
                fixed_amount_toman=int(v.get("fixed_amount_toman", 0) or 0),
                stackable=bool(v.get("stackable", False)),
                is_active=False,
                starts_at=v.get("starts_at"),
                ends_at=v.get("ends_at"),
                included_item_ids=frozenset(inc_items),
                included_category_ids=frozenset(inc_cats),
                excluded_item_ids=frozenset(exc_items),
                excluded_category_ids=frozenset(exc_cats),
            )

        sample_items = data.get("sample_items")
        if not isinstance(sample_items, list):
            sample_items = None
        try:
            sample_manual_pct = int(data.get("purchase_discount_percent") or 0)
        except (TypeError, ValueError):
            sample_manual_pct = 0

        with transaction.atomic():
            acquire_catalog_consistency_lock()
            try:
                preview = build_campaign_preview(
                    spec=spec,
                    sample_items_input=sample_items,
                    purchase_discount_percent=sample_manual_pct,
                )
            except FinancialRuleError as exc:
                return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

            preview_token = ""
            if existing is not None and preview["can_activate"]:
                preview_token, nonce = issue_campaign_preview_token(
                    spec=spec,
                    manager_user_id=request.user.pk,
                    catalog_fingerprint=preview["catalog_fingerprint"],
                )
                DiscountCampaign.objects.filter(pk=existing.pk).update(
                    last_preview_nonce=nonce,
                    last_preview_consumed=False,
                )
        preview["preview_token"] = preview_token
        return Response({"preview": preview}, status=status.HTTP_200_OK)
