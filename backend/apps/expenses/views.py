"""Views for Sinadia café & event expenses (PR09).

Permission matrix:
- Unauthenticated: 403 Denied on all endpoints.
- Ordinary staff (IsStaffUser): read-only GET on categories, expense list, and expense detail/audit history.
- Manager (IsManagerUser): full create, edit (with mandatory reason), void (with mandatory reason), and category management.
- Physical DELETE is disallowed on all expense endpoints (405 Method Not Allowed).
- Every response (success and error) sets Cache-Control: no-store.
"""

from __future__ import annotations

from django.db import IntegrityError, transaction
from django.db.models import Count, Max, Prefetch, Q, Sum
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsExpenseManagerUser, IsStaffUser
from apps.catalog.calendar import normalize_digits
from apps.catalog.models import EventSchedule
from .models import Expense, ExpenseAuditLog, ExpenseCategory
from .serializers import (
    ExpenseCategorySerializer,
    ExpenseCreateSerializer,
    ExpenseSerializer,
    ExpenseUpdateSerializer,
    ExpenseVoidSerializer,
)
from .services import (
    build_expense_snapshot,
    compute_expense_payload_hash,
    format_expense_code,
    next_expense_number,
    parse_expense_date,
    validate_category_scope_compatibility,
)

MAX_EXPENSE_PAGE_SIZE = 100
DEFAULT_EXPENSE_PAGE_SIZE = 20


class ExpenseManagementAPIView(APIView):
    """Base view enforcing Cache-Control: no-store on all expense responses (including errors)."""

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


def _idempotency_conflict_response() -> Response:
    return Response(
        {"detail": "کلید یکتای ارسال قبلاً برای هزینه متفاوتی استفاده شده است."},
        status=status.HTTP_409_CONFLICT,
    )


def _extract_idempotency_key(request, validated_data: dict) -> str:
    header_val = (request.headers.get("Idempotency-Key") or "").strip()
    body_val = (validated_data.get("idempotency_key") or "").strip()
    return (header_val or body_val)[:128]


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


def _expense_queryset():
    return Expense.objects.select_related(
        "category",
        "event_series",
        "created_by",
        "updated_by",
    ).prefetch_related(
        Prefetch(
            "event_series__schedules",
            queryset=EventSchedule.objects.order_by("revision", "pk"),
            to_attr="latest_schedules",
        ),
        "audit_logs__actor",
    )


class ExpenseCategoryListCreateView(ExpenseManagementAPIView):
    http_method_names = ["get", "post", "head", "options"]

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsExpenseManagerUser()]

    def get(self, request):
        scope_filter = (request.query_params.get("scope") or "").strip().lower()
        active_only = (request.query_params.get("active_only") or "").strip().lower() in ("1", "true", "yes")
        qs = ExpenseCategory.objects.all()
        if scope_filter in (ExpenseCategory.Scope.CAFE, ExpenseCategory.Scope.EVENT):
            qs = qs.filter(Q(scope=scope_filter) | Q(scope=ExpenseCategory.Scope.BOTH))
        elif scope_filter == ExpenseCategory.Scope.BOTH:
            qs = qs.filter(scope=ExpenseCategory.Scope.BOTH)
        if active_only:
            qs = qs.filter(is_active=True)
        return Response({"categories": ExpenseCategorySerializer(qs, many=True).data})

    def post(self, request):
        serializer = ExpenseCategorySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                pos = serializer.validated_data.get("position")
                if pos is None:
                    current_max = ExpenseCategory.objects.aggregate(m=Max("position"))["m"]
                    pos = 1 if current_max is None else int(current_max) + 1
                category = serializer.save(position=pos)
        except IntegrityError:
            return Response(
                {"name": ["دسته‌بندی هزینه با نام مشابه (فارسی/عربی) از قبل وجود دارد."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({"category": ExpenseCategorySerializer(category).data}, status=status.HTTP_201_CREATED)


class ExpenseCategoryDetailView(ExpenseManagementAPIView):
    http_method_names = ["get", "patch", "head", "options"]

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsExpenseManagerUser()]

    def get(self, request, pk: int):
        category = get_object_or_404(ExpenseCategory, pk=pk)
        return Response({"category": ExpenseCategorySerializer(category).data})

    def patch(self, request, pk: int):
        try:
            with transaction.atomic():
                category = get_object_or_404(ExpenseCategory.objects.select_for_update(), pk=pk)
                serializer = ExpenseCategorySerializer(category, data=request.data, partial=True)
                serializer.is_valid(raise_exception=True)
                updated = serializer.save()
        except IntegrityError:
            return Response(
                {"name": ["دسته‌بندی هزینه با نام مشابه (فارسی/عربی) از قبل وجود دارد."]},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({"category": ExpenseCategorySerializer(updated).data})


class ExpenseListCreateView(ExpenseManagementAPIView):
    http_method_names = ["get", "post", "head", "options"]

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsExpenseManagerUser()]

    def get(self, request):
        try:
            page = _parse_positive_int_param(request.query_params.get("page"), default=1, field_name="page")
            page_size = _parse_positive_int_param(
                request.query_params.get("page_size"),
                default=DEFAULT_EXPENSE_PAGE_SIZE,
                field_name="page_size",
                max_value=MAX_EXPENSE_PAGE_SIZE,
            )
            raw_from = (request.query_params.get("date_from") or "").strip()
            raw_to = (request.query_params.get("date_to") or "").strip()
            parsed_from = parse_expense_date(raw_from, field_name="date_from") if raw_from else None
            parsed_to = parse_expense_date(raw_to, field_name="date_to") if raw_to else None
            if parsed_from and parsed_to and parsed_from > parsed_to:
                raise ValueError("تاریخ شروع نمی‌تواند بعد از تاریخ پایان باشد.")
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        qs = _expense_queryset()
        scope_filter = (request.query_params.get("scope") or "").strip().lower()
        cat_filter = (request.query_params.get("category") or "").strip()
        status_filter = (request.query_params.get("status") or "").strip().lower()
        q = (request.query_params.get("q") or "").strip()

        if scope_filter:
            if scope_filter not in (Expense.Scope.CAFE, Expense.Scope.EVENT):
                return Response({"detail": "فیلتر نوع هزینه (scope) نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
            qs = qs.filter(scope=scope_filter)
        if cat_filter:
            if not cat_filter.isdigit():
                return Response({"detail": "شناسه دسته‌بندی نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
            qs = qs.filter(category_id=int(cat_filter))
        if status_filter:
            if status_filter not in (Expense.Status.ACTIVE, Expense.Status.VOIDED):
                return Response({"detail": "فیلتر وضعیت هزینه نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)
            qs = qs.filter(status=status_filter)
        if parsed_from is not None:
            qs = qs.filter(incurred_on__gte=parsed_from)
        if parsed_to is not None:
            qs = qs.filter(incurred_on__lte=parsed_to)
        if q:
            qs = qs.filter(
                Q(expense_code__icontains=q)
                | Q(title__icontains=q)
                | Q(vendor_name__icontains=q)
                | Q(note__icontains=q)
            )

        summary_agg = qs.aggregate(
            active_count=Count("id", filter=Q(status=Expense.Status.ACTIVE)),
            voided_count=Count("id", filter=Q(status=Expense.Status.VOIDED)),
            total_active_toman=Sum("amount_toman", filter=Q(status=Expense.Status.ACTIVE)),
            cafe_active_toman=Sum(
                "amount_toman",
                filter=Q(status=Expense.Status.ACTIVE, scope=Expense.Scope.CAFE),
            ),
            event_active_toman=Sum(
                "amount_toman",
                filter=Q(status=Expense.Status.ACTIVE, scope=Expense.Scope.EVENT),
            ),
        )

        total_filtered = qs.count()
        total_pages = max(1, (total_filtered + page_size - 1) // page_size)
        offset = (page - 1) * page_size
        expenses = list(qs[offset : offset + page_size])

        return Response(
            {
                "summary": {
                    "active_count": int(summary_agg["active_count"] or 0),
                    "voided_count": int(summary_agg["voided_count"] or 0),
                    "total_active_toman": int(summary_agg["total_active_toman"] or 0),
                    "cafe_active_toman": int(summary_agg["cafe_active_toman"] or 0),
                    "event_active_toman": int(summary_agg["event_active_toman"] or 0),
                },
                "pagination": {
                    "page": page,
                    "page_size": page_size,
                    "total_filtered": total_filtered,
                    "total_pages": total_pages,
                    "date_from": parsed_from.isoformat() if parsed_from else None,
                    "date_to": parsed_to.isoformat() if parsed_to else None,
                },
                "expenses": ExpenseSerializer(expenses, many=True).data,
            }
        )

    def post(self, request):
        serializer = ExpenseCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        idem_key = _extract_idempotency_key(request, data) or None
        payload_hash = compute_expense_payload_hash(data) if idem_key else ""

        if idem_key:
            existing = _expense_queryset().filter(idempotency_key=idem_key).first()
            if existing is not None:
                if existing.idempotency_payload_hash and existing.idempotency_payload_hash != payload_hash:
                    return _idempotency_conflict_response()
                return Response(
                    {"expense": ExpenseSerializer(existing).data, "idempotent_replay": True},
                    status=status.HTTP_200_OK,
                )

        try:
            with transaction.atomic():
                if idem_key:
                    existing = _expense_queryset().filter(idempotency_key=idem_key).first()
                    if existing is not None:
                        if existing.idempotency_payload_hash and existing.idempotency_payload_hash != payload_hash:
                            return _idempotency_conflict_response()
                        return Response(
                            {"expense": ExpenseSerializer(existing).data, "idempotent_replay": True},
                            status=status.HTTP_200_OK,
                        )

                exp_num = next_expense_number()
                expense = Expense.objects.create(
                    expense_number=exp_num,
                    expense_code=format_expense_code(exp_num),
                    category=data["category"],
                    scope=data["scope"],
                    event_series=data.get("event_series"),
                    title=data["title"],
                    amount_toman=data["amount_toman"],
                    payment_method=data["payment_method"],
                    incurred_on=data["incurred_on"],
                    vendor_name=(data.get("vendor_name") or "").strip(),
                    note=(data.get("note") or "").strip(),
                    status=Expense.Status.ACTIVE,
                    current_revision=1,
                    idempotency_key=idem_key,
                    idempotency_payload_hash=payload_hash,
                    created_by=request.user,
                    updated_by=request.user,
                )
                ExpenseAuditLog.objects.create(
                    expense=expense,
                    action=ExpenseAuditLog.Action.CREATED,
                    revision_number=1,
                    reason="ثبت اولیه هزینه",
                    before_snapshot={},
                    after_snapshot=build_expense_snapshot(expense),
                    amount_delta_toman=int(expense.amount_toman),
                    actor=request.user,
                )
        except IntegrityError:
            if idem_key:
                existing = _expense_queryset().filter(idempotency_key=idem_key).first()
                if existing is not None:
                    if existing.idempotency_payload_hash and existing.idempotency_payload_hash != payload_hash:
                        return _idempotency_conflict_response()
                    return Response(
                        {"expense": ExpenseSerializer(existing).data, "idempotent_replay": True},
                        status=status.HTTP_200_OK,
                    )
            return Response(
                {"detail": "تداخل هم‌زمان در ثبت هزینه رخ داد. لطفاً مجدداً تلاش کنید."},
                status=status.HTTP_409_CONFLICT,
            )

        refreshed = _expense_queryset().get(pk=expense.pk)
        return Response(
            {"expense": ExpenseSerializer(refreshed).data, "idempotent_replay": False},
            status=status.HTTP_201_CREATED,
        )


class ExpenseDetailView(ExpenseManagementAPIView):
    http_method_names = ["get", "patch", "head", "options"]

    def get_permissions(self):
        if self.request.method in ("GET", "HEAD", "OPTIONS"):
            return [IsStaffUser()]
        return [IsExpenseManagerUser()]

    def get(self, request, pk: int):
        expense = get_object_or_404(_expense_queryset(), pk=pk)
        return Response({"expense": ExpenseSerializer(expense).data})

    def patch(self, request, pk: int):
        serializer = ExpenseUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        with transaction.atomic():
            expense = get_object_or_404(Expense.objects.select_for_update().select_related("category"), pk=pk)
            if expense.status == Expense.Status.VOIDED:
                return Response(
                    {"detail": "هزینه باطل‌شده قابل ویرایش نیست."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            next_scope = data.get("scope", expense.scope)
            next_category = data.get("category", expense.category)
            if "event_series" in data:
                next_event_series = data["event_series"]
            elif next_scope == Expense.Scope.CAFE:
                next_event_series = None
            else:
                next_event_series = expense.event_series

            if next_scope == Expense.Scope.CAFE and next_event_series is not None:
                return Response(
                    {"event_series": ["هزینه کافه نمی‌تواند به رویداد متصل شود."]},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            try:
                validate_category_scope_compatibility(next_category, next_scope)
            except ValueError as exc:
                return Response({"category": [str(exc)]}, status=status.HTTP_400_BAD_REQUEST)

            before_snap = build_expense_snapshot(expense)
            old_amount = int(expense.amount_toman)

            expense.category = next_category
            expense.scope = next_scope
            expense.event_series = next_event_series
            if "title" in data:
                expense.title = data["title"]
            if "amount_toman" in data:
                expense.amount_toman = data["amount_toman"]
            if "payment_method" in data:
                expense.payment_method = data["payment_method"]
            if "incurred_on" in data:
                expense.incurred_on = data["incurred_on"]
            if "vendor_name" in data:
                expense.vendor_name = (data["vendor_name"] or "").strip()
            if "note" in data:
                expense.note = (data["note"] or "").strip()

            expense.current_revision += 1
            expense.updated_by = request.user
            expense.save()

            ExpenseAuditLog.objects.create(
                expense=expense,
                action=ExpenseAuditLog.Action.UPDATED,
                revision_number=expense.current_revision,
                reason=data["reason"],
                before_snapshot=before_snap,
                after_snapshot=build_expense_snapshot(expense),
                amount_delta_toman=int(expense.amount_toman) - old_amount,
                actor=request.user,
            )

        refreshed = _expense_queryset().get(pk=expense.pk)
        return Response({"expense": ExpenseSerializer(refreshed).data}, status=status.HTTP_200_OK)


class ExpenseVoidView(ExpenseManagementAPIView):
    http_method_names = ["post", "options"]
    permission_classes = [IsExpenseManagerUser]

    def post(self, request, pk: int):
        serializer = ExpenseVoidSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reason = serializer.validated_data["reason"]

        with transaction.atomic():
            expense = get_object_or_404(Expense.objects.select_for_update().select_related("category"), pk=pk)
            if expense.status == Expense.Status.VOIDED:
                return Response(
                    {"detail": "این هزینه قبلاً باطل شده است."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            before_snap = build_expense_snapshot(expense)
            amount_toman = int(expense.amount_toman)

            expense.status = Expense.Status.VOIDED
            expense.current_revision += 1
            expense.updated_by = request.user
            expense.save(update_fields=["status", "current_revision", "updated_by", "updated_at"])

            ExpenseAuditLog.objects.create(
                expense=expense,
                action=ExpenseAuditLog.Action.VOIDED,
                revision_number=expense.current_revision,
                reason=reason,
                before_snapshot=before_snap,
                after_snapshot=build_expense_snapshot(expense),
                amount_delta_toman=-amount_toman,
                actor=request.user,
            )

        refreshed = _expense_queryset().get(pk=expense.pk)
        return Response({"expense": ExpenseSerializer(refreshed).data}, status=status.HTTP_200_OK)
