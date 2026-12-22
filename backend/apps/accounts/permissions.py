from rest_framework.permissions import BasePermission


class IsStaffUser(BasePermission):
    """Allow access only to authenticated, active staff users."""

    message = "Staff authentication is required."

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and user.is_active and user.is_staff)


SALES_MANAGER_PERMISSION = "sales.manage_sales_financials"
EXPENSE_MANAGER_PERMISSION = "expenses.manage_expenses"
REPORTS_VIEW_PERMISSION = "reports.view_management_reports"
RBAC_MANAGER_PERMISSION = "accounts.manage_rbac"
SALES_MANAGER_GROUPS = ("sales_manager", "manager")


def is_sales_manager(user) -> bool:
    """Return True for active staff users with superuser, explicit sales-manager perm, or manager group."""
    if not (user and user.is_authenticated and user.is_active and user.is_staff):
        return False
    if user.is_superuser:
        return True
    if user.has_perm(SALES_MANAGER_PERMISSION):
        return True
    return user.groups.filter(name__in=SALES_MANAGER_GROUPS).exists()


def is_expense_manager(user) -> bool:
    """Return True for active staff users with explicit expense permission, sales-manager access, or superuser."""
    if not (user and user.is_authenticated and user.is_active and user.is_staff):
        return False
    if user.is_superuser:
        return True
    if user.has_perm(EXPENSE_MANAGER_PERMISSION):
        return True
    return is_sales_manager(user)


def is_reports_viewer(user) -> bool:
    """Return True for active staff users authorized to view financial reports and export PDFs."""
    if not (user and user.is_authenticated and user.is_active and user.is_staff):
        return False
    if user.is_superuser:
        return True
    if user.has_perm(REPORTS_VIEW_PERMISSION):
        return True
    return is_sales_manager(user) or is_expense_manager(user)


def is_rbac_manager(user) -> bool:
    """Return True ONLY for active staff superusers or explicit accounts.manage_rbac holders."""
    if not (user and user.is_authenticated and user.is_active and user.is_staff):
        return False
    if user.is_superuser:
        return True
    return user.has_perm(RBAC_MANAGER_PERMISSION)


class IsManagerUser(BasePermission):
    """Allow access to authorized sales/general managers (explicit sales permission/group) or superusers."""

    message = "Manager permission is required for this financial action."

    def has_permission(self, request, view) -> bool:
        return is_sales_manager(request.user)


class IsExpenseManagerUser(BasePermission):
    """Allow access to authorized expense managers, sales/general managers, or superusers."""

    message = "Expense manager permission is required for this action."

    def has_permission(self, request, view) -> bool:
        return is_expense_manager(request.user)


class IsReportsViewerUser(BasePermission):
    """Allow access to authorized financial report viewers (managers, expense managers, explicit perm, or superusers)."""

    message = "دسترسی به گزارش‌های مالی فقط برای مدیران مجاز است."

    def has_permission(self, request, view) -> bool:
        return is_reports_viewer(request.user)


class IsRbacManagerUser(BasePermission):
    """Allow access ONLY to superusers or staff with explicit accounts.manage_rbac permission."""

    message = "دسترسی مدیریت نقش‌ها، مجوزها و گزارش ممیزی فقط برای مدیر دسترسی یا سوپرکاربر مجاز است."

    def has_permission(self, request, view) -> bool:
        return is_rbac_manager(request.user)
