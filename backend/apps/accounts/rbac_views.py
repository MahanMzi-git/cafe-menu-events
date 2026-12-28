"""RBAC role/permission management and immutable audit log views (PR11).

Authorization:
- Anonymous: 403 Denied.
- Ordinary staff, sales-only managers, expense-only managers: 403 Denied unless explicitly granted
  `accounts.manage_rbac` or superuser.
- Authorized RBAC managers / superusers: full role & user-role management with server-side
  privilege-escalation prevention, mandatory audit reason, and immutable audit trail.
- Every response (success and error) sets Cache-Control: no-store.
"""

from __future__ import annotations

from datetime import date

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.db import IntegrityError, transaction
from django.db.models import Q, Value
from django.db.models.functions import TruncDate
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalog.calendar import BUSINESS_TIME_ZONE, format_jalali_date, normalize_digits
from apps.expenses.models import ExpenseAuditLog
from apps.sales.models import PurchaseAuditLog
from .models import SecurityAuditLog
from .permissions import (
    EXPENSE_MANAGER_PERMISSION,
    IsRbacManagerUser,
    RBAC_MANAGER_PERMISSION,
    SALES_MANAGER_GROUPS,
    SALES_MANAGER_PERMISSION,
    is_expense_manager,
    is_rbac_manager,
    is_sales_manager,
)

User = get_user_model()

CURATED_PERMISSIONS = [
    {
        "key": SALES_MANAGER_PERMISSION,
        "category": "sales",
        "category_label": "فروش و مشتریان",
        "label": "مدیریت مالی فروش، تخفیف‌ها و مشتریان",
        "description": "اجازه اصلاح فاکتور، استرداد کامل/جزئی، تغییر شماره تماس مشتری، تنظیمات وفاداری و کمپین‌های تخفیف.",
        "risk": "sensitive",
    },
    {
        "key": EXPENSE_MANAGER_PERMISSION,
        "category": "expenses",
        "category_label": "هزینه‌های کافه و رویداد",
        "label": "مدیریت هزینه‌ها و دسته‌بندی هزینه‌ها",
        "description": "اجازه ثبت، ویرایش با دلیل و ابطال هزینه‌های کافه و رویداد بدون دسترسی به مدیریت مالی فروش.",
        "risk": "sensitive",
    },
    {
        "key": "reports.view_management_reports",
        "category": "reports",
        "category_label": "گزارش‌های مدیریتی",
        "label": "مشاهده گزارش‌های مالی و خروجی PDF",
        "description": "اجازه مشاهده داشبورد فروش/هزینه‌ها، تراز عملیاتی تقریبی و دریافت فایل PDF گزارش.",
        "risk": "standard",
    },
    {
        "key": RBAC_MANAGER_PERMISSION,
        "category": "access",
        "category_label": "امنیت، نقش‌ها و ممیزی",
        "label": "مدیریت نقش‌ها، مجوزها و گزارش ممیزی",
        "description": "مجوز بسیار حساس: ایجاد و ویرایش نقش‌ها، تخصیص نقش به کارکنان و مشاهده تاریخچه ممیزی.",
        "risk": "critical",
    },
]

PROTECTED_SYSTEM_ROLES = set(SALES_MANAGER_GROUPS)


class RbacManagementAPIView(APIView):
    """Base view enforcing IsRbacManagerUser and Cache-Control: no-store on every response."""

    permission_classes = [IsRbacManagerUser]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


def _permission_key(perm: Permission) -> str:
    return f"{perm.content_type.app_label}.{perm.codename}"


def _catalog_permissions() -> list[dict]:
    """Return all curated permissions that currently exist in auth_permission (plus any future custom ones)."""
    existing_map: dict[str, Permission] = {}
    for perm in Permission.objects.select_related("content_type").filter(
        content_type__app_label__in=("accounts", "sales", "expenses", "reports", "catalog")
    ):
        existing_map[_permission_key(perm)] = perm

    items = []
    for meta in CURATED_PERMISSIONS:
        perm = existing_map.get(meta["key"])
        if perm is None:
            continue
        items.append(
            {
                "id": perm.pk,
                "key": meta["key"],
                "app_label": perm.content_type.app_label,
                "codename": perm.codename,
                "category": meta["category"],
                "category_label": meta["category_label"],
                "label": meta["label"],
                "description": meta["description"],
                "risk": meta["risk"],
            }
        )
    return items


def _allowed_permission_map() -> dict[str, Permission]:
    keys = [meta["key"] for meta in CURATED_PERMISSIONS]
    result: dict[str, Permission] = {}
    for perm in Permission.objects.select_related("content_type").filter(
        content_type__app_label__in=("accounts", "sales", "expenses", "reports", "catalog")
    ):
        k = _permission_key(perm)
        if k in keys:
            result[k] = perm
    return result


def _serialize_role(group: Group) -> dict:
    perms = sorted(_permission_key(p) for p in group.permissions.select_related("content_type").all())
    return {
        "id": group.pk,
        "name": group.name,
        "permissions": perms,
        "member_count": group.user_set.count(),
        "is_protected": group.name in PROTECTED_SYSTEM_ROLES,
    }


def _serialize_user(user) -> dict:
    groups = list(user.groups.order_by("name").values("id", "name"))
    direct_perms = sorted(
        _permission_key(p) for p in user.user_permissions.select_related("content_type").all()
    )
    return {
        "id": user.pk,
        "username": user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "email": user.email,
        "is_active": user.is_active,
        "is_staff": user.is_staff,
        "is_superuser": user.is_superuser,
        "is_manager": is_sales_manager(user),
        "is_expense_manager": is_expense_manager(user),
        "can_manage_rbac": is_rbac_manager(user),
        "roles": groups,
        "direct_permissions": direct_perms,
    }


def _validate_reason(raw_reason) -> str:
    reason = str(raw_reason or "").strip()
    if len(reason) < 3:
        raise ValueError("ذکر دلیل تغییر امنیتی (حداقل ۳ کاراکتر) الزامی است.")
    if len(reason) > 500:
        raise ValueError("دلیل تغییر نباید بیشتر از ۵۰۰ کاراکتر باشد.")
    return reason


def _resolve_requested_permissions(raw_keys, *, acting_user) -> list[Permission]:
    if not isinstance(raw_keys, list):
        raise ValueError("فهرست مجوزها باید آرایه‌ای از کلیدهای مجوز باشد.")
    allowed_map = _allowed_permission_map()
    selected: list[Permission] = []
    seen = set()
    for raw in raw_keys:
        key = str(raw or "").strip()
        if not key or key in seen:
            continue
        if key not in allowed_map:
            raise ValueError(f"مجوز نامعتبر یا غیرمجاز: {key}")
        # Prevent privilege escalation: non-superusers cannot grant RBAC admin permission via roles.
        if key == RBAC_MANAGER_PERMISSION and not acting_user.is_superuser:
            raise PermissionError("فقط سوپرکاربر می‌تواند مجوز مدیریت دسترسی (accounts.manage_rbac) را به نقش‌ها اضافه کند.")
        selected.append(allowed_map[key])
        seen.add(key)
    return selected


class RbacPermissionCatalogView(RbacManagementAPIView):
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        return Response({"permissions": _catalog_permissions()})


class RbacRoleListCreateView(RbacManagementAPIView):
    http_method_names = ["get", "post", "head", "options"]

    def get(self, request):
        roles = Group.objects.prefetch_related("permissions__content_type").order_by("name")
        return Response({"roles": [_serialize_role(g) for g in roles]})

    def post(self, request):
        name = str(request.data.get("name") or "").strip()
        if len(name) < 2 or len(name) > 80:
            return Response({"name": "نام نقش باید بین ۲ تا ۸۰ کاراکتر باشد."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            reason = _validate_reason(request.data.get("reason"))
            perms = _resolve_requested_permissions(request.data.get("permissions", []), acting_user=request.user)
        except PermissionError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            with transaction.atomic():
                group = Group.objects.create(name=name)
                if perms:
                    group.permissions.set(perms)
                after = _serialize_role(group)
                SecurityAuditLog.objects.create(
                    action=SecurityAuditLog.Action.ROLE_CREATED,
                    target_type="role",
                    target_id=str(group.pk),
                    target_label=group.name,
                    reason=reason,
                    before_snapshot={},
                    after_snapshot=after,
                    actor=request.user,
                )
        except IntegrityError:
            return Response({"name": "نقشی با این نام از قبل وجود دارد."}, status=status.HTTP_400_BAD_REQUEST)

        return Response({"role": after}, status=status.HTTP_201_CREATED)


class RbacRoleDetailView(RbacManagementAPIView):
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get(self, request, pk: int):
        group = get_object_or_404(Group.objects.prefetch_related("permissions__content_type"), pk=pk)
        return Response({"role": _serialize_role(group)})

    def patch(self, request, pk: int):
        group = get_object_or_404(Group.objects.prefetch_related("permissions__content_type"), pk=pk)
        before = _serialize_role(group)

        try:
            reason = _validate_reason(request.data.get("reason"))
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        new_name = str(request.data.get("name", group.name) or "").strip()
        if len(new_name) < 2 or len(new_name) > 80:
            return Response({"name": "نام نقش باید بین ۲ تا ۸۰ کاراکتر باشد."}, status=status.HTTP_400_BAD_REQUEST)
        if group.name in PROTECTED_SYSTEM_ROLES and new_name != group.name:
            return Response({"name": "تغییر نام نقش‌های سیستمی مجاز نیست."}, status=status.HTTP_400_BAD_REQUEST)

        perms = None
        if "permissions" in request.data:
            try:
                perms = _resolve_requested_permissions(request.data.get("permissions"), acting_user=request.user)
            except PermissionError as exc:
                return Response({"detail": str(exc)}, status=status.HTTP_403_FORBIDDEN)
            except ValueError as exc:
                return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

            # Prevent non-superuser from stripping RBAC perm from a role they rely on
            if (
                not request.user.is_superuser
                and RBAC_MANAGER_PERMISSION in before["permissions"]
                and not any(_permission_key(p) == RBAC_MANAGER_PERMISSION for p in perms)
            ):
                return Response(
                    {"detail": "فقط سوپرکاربر می‌تواند مجوز مدیریت دسترسی را از این نقش حذف کند."},
                    status=status.HTTP_403_FORBIDDEN,
                )

        try:
            with transaction.atomic():
                if new_name != group.name:
                    group.name = new_name
                    group.save(update_fields=["name"])
                if perms is not None:
                    group.permissions.set(perms)
                after = _serialize_role(group)
                SecurityAuditLog.objects.create(
                    action=SecurityAuditLog.Action.ROLE_UPDATED,
                    target_type="role",
                    target_id=str(group.pk),
                    target_label=group.name,
                    reason=reason,
                    before_snapshot=before,
                    after_snapshot=after,
                    actor=request.user,
                )
        except IntegrityError:
            return Response({"name": "نقشی با این نام از قبل وجود دارد."}, status=status.HTTP_400_BAD_REQUEST)

        return Response({"role": after})

    def delete(self, request, pk: int):
        group = get_object_or_404(Group.objects.prefetch_related("permissions__content_type"), pk=pk)
        if group.name in PROTECTED_SYSTEM_ROLES:
            return Response({"detail": "حذف نقش‌های سیستمی مجاز نیست."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            reason = _validate_reason(request.data.get("reason") or request.query_params.get("reason"))
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        before = _serialize_role(group)
        if not request.user.is_superuser and RBAC_MANAGER_PERMISSION in before["permissions"]:
            return Response(
                {"detail": "فقط سوپرکاربر می‌تواند نقشی با مجوز مدیریت دسترسی را حذف کند."},
                status=status.HTTP_403_FORBIDDEN,
            )

        with transaction.atomic():
            SecurityAuditLog.objects.create(
                action=SecurityAuditLog.Action.ROLE_DELETED,
                target_type="role",
                target_id=str(group.pk),
                target_label=group.name,
                reason=reason,
                before_snapshot=before,
                after_snapshot={},
                actor=request.user,
            )
            group.delete()

        return Response({"detail": "نقش با موفقیت حذف شد."})


class RbacUserListView(RbacManagementAPIView):
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        users = (
            User.objects.filter(is_staff=True)
            .prefetch_related("groups", "user_permissions__content_type")
            .order_by("-is_superuser", "username")
        )
        return Response({"users": [_serialize_user(u) for u in users]})


class RbacUserRolesUpdateView(RbacManagementAPIView):
    http_method_names = ["patch", "options"]

    def patch(self, request, pk: int):
        target = get_object_or_404(
            User.objects.prefetch_related("groups", "user_permissions__content_type"),
            pk=pk,
            is_staff=True,
        )

        # Anti-privilege-escalation: non-superusers cannot alter superusers.
        if target.is_superuser and not request.user.is_superuser:
            return Response(
                {"detail": "فقط سوپرکاربر می‌تواند نقش‌های یک سوپرکاربر را تغییر دهد."},
                status=status.HTTP_403_FORBIDDEN,
            )

        # Anti-self-lockout: non-superusers cannot alter their own roles.
        if target.pk == request.user.pk and not request.user.is_superuser:
            return Response(
                {"detail": "برای جلوگیری از قفل شدن دسترسی، تغییر نقش‌های حساب کاربری خودتان مجاز نیست."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            reason = _validate_reason(request.data.get("reason"))
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        role_ids = request.data.get("role_ids")
        if not isinstance(role_ids, list):
            return Response({"role_ids": "فهرست شناسه‌های نقش الزامی است."}, status=status.HTTP_400_BAD_REQUEST)

        cleaned_ids = []
        for raw_id in role_ids:
            try:
                cleaned_ids.append(int(normalize_digits(str(raw_id))))
            except (TypeError, ValueError):
                return Response({"role_ids": "شناسه نقش نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)

        groups = list(Group.objects.prefetch_related("permissions__content_type").filter(pk__in=cleaned_ids))
        if len(groups) != len(set(cleaned_ids)):
            return Response({"role_ids": "یک یا چند نقش انتخاب‌شده یافت نشد."}, status=status.HTTP_400_BAD_REQUEST)

        # Non-superusers cannot assign a role containing accounts.manage_rbac
        if not request.user.is_superuser:
            for g in groups:
                g_perms = {_permission_key(p) for p in g.permissions.all()}
                if RBAC_MANAGER_PERMISSION in g_perms:
                    return Response(
                        {"detail": "فقط سوپرکاربر می‌تواند نقشی با مجوز مدیریت دسترسی به کاربران اختصاص دهد."},
                        status=status.HTTP_403_FORBIDDEN,
                    )

        before = _serialize_user(target)
        with transaction.atomic():
            target.groups.set(groups)
            target.refresh_from_db()
            after = _serialize_user(target)
            SecurityAuditLog.objects.create(
                action=SecurityAuditLog.Action.USER_ROLES_UPDATED,
                target_type="user",
                target_id=str(target.pk),
                target_label=target.username,
                reason=reason,
                before_snapshot={"roles": before["roles"]},
                after_snapshot={"roles": after["roles"]},
                actor=request.user,
            )

        return Response({"user": after})


class RbacAuditLogListView(RbacManagementAPIView):
    """Read-only unified immutable audit log across Security, Sales, and Expenses."""

    http_method_names = ["get", "head", "options"]

    def get(self, request):
        source = (request.query_params.get("source") or "all").strip().lower()
        if source not in ("all", "security", "sales", "expenses"):
            return Response({"source": "منبع ممیزی باید all، security، sales یا expenses باشد."}, status=status.HTTP_400_BAD_REQUEST)

        raw_page = (request.query_params.get("page") or "1").strip()
        raw_page_size = (request.query_params.get("page_size") or "25").strip()
        try:
            page = max(1, int(normalize_digits(raw_page)))
            page_size = min(100, max(1, int(normalize_digits(raw_page_size))))
        except ValueError:
            return Response({"detail": "پارامتر صفحه‌بندی نامعتبر است."}, status=status.HTTP_400_BAD_REQUEST)

        query = request.query_params.get("q", "").strip()
        try:
            start_day, end_day = [
                date.fromisoformat(normalize_digits(request.query_params[key])) if request.query_params.get(key) else None
                for key in ("date_from", "date_to")
            ]
            if start_day and end_day and start_day > end_day:
                raise ValueError
        except ValueError:
            return Response({"detail": "بازهٔ تاریخ ممیزی معتبر نیست."}, status=status.HTTP_400_BAD_REQUEST)

        def matching(rows, target):
            if start_day or end_day:
                rows = rows.alias(local_day=TruncDate("created_at", tzinfo=BUSINESS_TIME_ZONE))
                if start_day:
                    rows = rows.filter(local_day__gte=start_day)
                if end_day:
                    rows = rows.filter(local_day__lte=end_day)
            if query:
                actions = [key for key, label in rows.model._meta.get_field("action").choices
                           if query.casefold() in str(label).casefold()]
                rows = rows.filter(Q(actor__username__icontains=query) | Q(reason__icontains=query)
                                   | Q(action__in=actions) | Q(**{target + "__icontains": query}))
            return rows.order_by()

        # Page lightweight keys in PostgreSQL before fetching any snapshots.
        sources = {
            "security": (SecurityAuditLog, "target_label"),
            "sales": (PurchaseAuditLog, "purchase__receipt_code"),
            "expenses": (ExpenseAuditLog, "expense__expense_code"),
        }
        keys = [
            matching(model.objects.all(), target).annotate(kind=Value(kind)).values_list("created_at", "kind", "id")
            for kind, (model, target) in sources.items() if source in ("all", kind)
        ]
        timeline = keys[0].union(*keys[1:], all=True) if len(keys) > 1 else keys[0]
        total_filtered = timeline.count()
        start = (page - 1) * page_size
        positions = {}
        if start < total_filtered:
            window = timeline.order_by("-created_at", "kind", "-id")[start : start + page_size]
            positions = {(kind, pk): index for index, (_, kind, pk) in enumerate(window)}

        def selected(rows, kind):
            return rows.filter(pk__in=[pk for key, pk in positions if key == kind])

        entries = []
        order = {}

        if source in ("all", "security"):
            for row in selected(SecurityAuditLog.objects.select_related("actor"), "security"):
                order[f"sec-{row.pk}"] = positions[("security", row.pk)]
                entries.append(
                    {
                        "id": f"sec-{row.pk}",
                        "source": "security",
                        "source_label": "امنیت و دسترسی",
                        "action": row.action,
                        "action_label": row.get_action_display(),
                        "target_type": row.target_type,
                        "target_label": row.target_label,
                        "reason": row.reason,
                        "amount_delta_toman": None,
                        "before_snapshot": row.before_snapshot,
                        "after_snapshot": row.after_snapshot,
                        "actor": row.actor.username if row.actor_id else "",
                        "created_at": row.created_at.isoformat(),
                        "created_at_jalali": format_jalali_date(row.created_at.astimezone(BUSINESS_TIME_ZONE).date(), persian_digits=True),
                    }
                )

        if source in ("all", "sales"):
            for row in selected(PurchaseAuditLog.objects.select_related("actor", "purchase"), "sales"):
                order[f"sales-{row.pk}"] = positions[("sales", row.pk)]
                entries.append(
                    {
                        "id": f"sales-{row.pk}",
                        "source": "sales",
                        "source_label": "فروش",
                        "action": row.action,
                        "action_label": row.get_action_display(),
                        "target_type": "purchase",
                        "target_label": row.purchase.receipt_code if row.purchase_id else "",
                        "reason": row.reason,
                        "amount_delta_toman": int(row.amount_delta_toman),
                        "before_snapshot": row.before_snapshot,
                        "after_snapshot": row.after_snapshot,
                        "actor": row.actor.username if row.actor_id else "",
                        "created_at": row.created_at.isoformat(),
                        "created_at_jalali": format_jalali_date(row.created_at.astimezone(BUSINESS_TIME_ZONE).date(), persian_digits=True),
                    }
                )

        if source in ("all", "expenses"):
            for row in selected(ExpenseAuditLog.objects.select_related("actor", "expense"), "expenses"):
                order[f"exp-{row.pk}"] = positions[("expenses", row.pk)]
                entries.append(
                    {
                        "id": f"exp-{row.pk}",
                        "source": "expenses",
                        "source_label": "هزینه‌ها",
                        "action": row.action,
                        "action_label": row.get_action_display(),
                        "target_type": "expense",
                        "target_label": row.expense.expense_code if row.expense_id else "",
                        "reason": row.reason,
                        "amount_delta_toman": int(row.amount_delta_toman),
                        "before_snapshot": row.before_snapshot,
                        "after_snapshot": row.after_snapshot,
                        "actor": row.actor.username if row.actor_id else "",
                        "created_at": row.created_at.isoformat(),
                        "created_at_jalali": format_jalali_date(row.created_at.astimezone(BUSINESS_TIME_ZONE).date(), persian_digits=True),
                    }
                )

        entries.sort(key=lambda item: order[item["id"]])
        total_pages = max(1, (total_filtered + page_size - 1) // page_size)
        page_items = entries

        return Response(
            {
                "entries": page_items,
                "page": page,
                "page_size": page_size,
                "total_filtered": total_filtered,
                "total_pages": total_pages,
            }
        )
