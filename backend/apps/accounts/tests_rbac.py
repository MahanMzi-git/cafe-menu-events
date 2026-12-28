"""Comprehensive security, RBAC isolation, privilege-escalation, and immutable audit tests (PR11)."""

from __future__ import annotations

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.core.exceptions import ValidationError
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import SecurityAuditLog
from apps.accounts.permissions import (
    EXPENSE_MANAGER_PERMISSION,
    RBAC_MANAGER_PERMISSION,
    SALES_MANAGER_PERMISSION,
)

User = get_user_model()


class RbacAndAuditSecurityTests(TestCase):
    def test_filtered_audit_crosses_200_without_losing_rows(self):
        rows = SecurityAuditLog.objects.bulk_create([
            SecurityAuditLog(actor=self.superuser, action="role_created", target_type="group",
                             target_id=str(i), target_label="timeline", reason="matching" if i < 205 else "other")
            for i in range(210)
        ])
        client = self._client(self.rbac_manager)
        url = "/api/v1/manage/access/audit-logs/"
        params = {"q": "matching", "page_size": 100, "date_from": "2000-01-01"}
        ids = []
        for page in (1, 2, 3):
            result = client.get(url, {**params, "page": page}).json()
            self.assertEqual((result["total_filtered"], result["total_pages"]), (205, 3))
            ids.extend(entry["id"] for entry in result["entries"])
        self.assertEqual(ids, [f"sec-{row.pk}" for row in reversed(rows[:205])])
        self.assertEqual(client.get(url, {**params, "page": 4}).json()["entries"], [])
        self.assertEqual(self._client(self.expense_only).get(url, params).status_code, 403)

    def setUp(self):
        self.superuser = User.objects.create_superuser(
            username="rbac_super",
            email="super@sinadia.local",
            password="SuperRbacPassword123!",
        )
        self.rbac_manager = User.objects.create_user(
            username="rbac_mgr",
            email="rbac@sinadia.local",
            password="RbacMgrPassword123!",
            is_staff=True,
        )
        rbac_perm = Permission.objects.get(content_type__app_label="accounts", codename="manage_rbac")
        self.rbac_manager.user_permissions.add(rbac_perm)

        self.sales_only = User.objects.create_user(
            username="rbac_sales_only",
            email="sales@sinadia.local",
            password="SalesOnlyPassword123!",
            is_staff=True,
        )
        sales_perm = Permission.objects.get(content_type__app_label="sales", codename="manage_sales_financials")
        self.sales_only.user_permissions.add(sales_perm)

        self.expense_only = User.objects.create_user(
            username="rbac_exp_only",
            email="exp@sinadia.local",
            password="ExpOnlyPassword123!",
            is_staff=True,
        )
        exp_perm = Permission.objects.get(content_type__app_label="expenses", codename="manage_expenses")
        self.expense_only.user_permissions.add(exp_perm)

        self.combined_user = User.objects.create_user(
            username="rbac_combined",
            email="combined@sinadia.local",
            password="CombinedPassword123!",
            is_staff=True,
        )
        self.g_sales, _ = Group.objects.get_or_create(name="sales_ops_role")
        self.g_sales.permissions.add(sales_perm)
        self.g_exp, _ = Group.objects.get_or_create(name="expense_ops_role")
        self.g_exp.permissions.add(exp_perm)
        self.combined_user.groups.add(self.g_sales, self.g_exp)

        self.ordinary_staff = User.objects.create_user(
            username="rbac_staff",
            email="staff@sinadia.local",
            password="StaffRbacPassword123!",
            is_staff=True,
        )

    def _client(self, user=None) -> APIClient:
        client = APIClient()
        if user is not None:
            client.force_authenticate(user=user)
        return client

    def test_six_role_security_matrix_direct_api_access(self):
        rbac_endpoints = [
            "/api/v1/manage/access/permissions/",
            "/api/v1/manage/access/roles/",
            "/api/v1/manage/access/users/",
            "/api/v1/manage/access/audit-logs/",
        ]
        # Anonymous, Ordinary Staff, Sales-only, Expense-only, Combined (without manage_rbac) -> 403 + no-store
        for denied_user in (None, self.ordinary_staff, self.sales_only, self.expense_only, self.combined_user):
            client = self._client(denied_user)
            for url in rbac_endpoints:
                res = client.get(url)
                self.assertEqual(res.status_code, 403, f"Expected 403 for {denied_user} on {url}")
                self.assertEqual(res.headers.get("Cache-Control"), "no-store")

        # RBAC manager & Superuser -> 200 + no-store
        for allowed_user in (self.rbac_manager, self.superuser):
            client = self._client(allowed_user)
            for url in rbac_endpoints:
                res = client.get(url)
                self.assertEqual(res.status_code, 200, f"Expected 200 for {allowed_user} on {url}")
                self.assertEqual(res.headers.get("Cache-Control"), "no-store")

        # Combined-role user retains both sales and expense permissions
        combined_client = self._client(self.combined_user)
        res_exp = combined_client.post(
            "/api/v1/manage/expenses/categories/",
            {"name": "دسته ترکیبی تست", "scope": "cafe"},
            format="json",
        )
        self.assertEqual(res_exp.status_code, 201)
        res_loyalty = combined_client.patch(
            "/api/v1/manage/sales/loyalty/settings/",
            {"threshold_purchases": 6},
            format="json",
        )
        self.assertEqual(res_loyalty.status_code, 200)

    def test_role_crud_multi_role_assignment_and_immutable_audit_trail(self):
        client = self._client(self.superuser)

        # Create role requires reason
        bad_create = client.post(
            "/api/v1/manage/access/roles/",
            {"name": "event_finance", "permissions": [EXPENSE_MANAGER_PERMISSION], "reason": ""},
            format="json",
        )
        self.assertEqual(bad_create.status_code, 400)

        # Create valid role
        res_create = client.post(
            "/api/v1/manage/access/roles/",
            {
                "name": "event_finance",
                "permissions": [EXPENSE_MANAGER_PERMISSION],
                "reason": "ایجاد نقش مسئول هزینه‌های رویداد",
            },
            format="json",
        )
        self.assertEqual(res_create.status_code, 201)
        role_id = res_create.json()["role"]["id"]

        # Update role permissions
        res_update = client.patch(
            f"/api/v1/manage/access/roles/{role_id}/",
            {
                "permissions": [EXPENSE_MANAGER_PERMISSION, SALES_MANAGER_PERMISSION],
                "reason": "افزودن دسترسی فروش به نقش",
            },
            format="json",
        )
        self.assertEqual(res_update.status_code, 200)
        self.assertEqual(
            set(res_update.json()["role"]["permissions"]),
            {EXPENSE_MANAGER_PERMISSION, SALES_MANAGER_PERMISSION},
        )

        # Assign multiple roles to ordinary_staff
        res_assign = client.patch(
            f"/api/v1/manage/access/users/{self.ordinary_staff.pk}/roles/",
            {
                "role_ids": [role_id, self.g_exp.pk],
                "reason": "ارتقای موقت کارمند به نقش ترکیبی",
            },
            format="json",
        )
        self.assertEqual(res_assign.status_code, 200)
        assigned_names = {r["name"] for r in res_assign.json()["user"]["roles"]}
        self.assertEqual(assigned_names, {"event_finance", "expense_ops_role"})

        # Verify SecurityAuditLog recorded all 3 actions with before/after & actor
        logs = list(SecurityAuditLog.objects.order_by("pk"))
        self.assertEqual(len(logs), 3)
        self.assertEqual(logs[0].action, SecurityAuditLog.Action.ROLE_CREATED)
        self.assertEqual(logs[1].action, SecurityAuditLog.Action.ROLE_UPDATED)
        self.assertEqual(logs[2].action, SecurityAuditLog.Action.USER_ROLES_UPDATED)

        # Verify ORM immutability (cannot update or delete)
        with self.assertRaises(ValidationError):
            logs[0].reason = "tampered"
            logs[0].save()
        with self.assertRaises(ValidationError):
            logs[0].delete()
        with self.assertRaises(ValidationError):
            SecurityAuditLog.objects.filter(pk=logs[0].pk).update(reason="tampered")
        with self.assertRaises(ValidationError):
            SecurityAuditLog.objects.filter(pk=logs[0].pk).delete()

        # Verify HTTP audit endpoint is read-only (405 on POST/DELETE)
        self.assertEqual(client.post("/api/v1/manage/access/audit-logs/", {}, format="json").status_code, 405)
        self.assertEqual(client.delete("/api/v1/manage/access/audit-logs/").status_code, 405)

        # Verify audit list returns entries
        audit_res = client.get("/api/v1/manage/access/audit-logs/?source=security")
        self.assertEqual(audit_res.status_code, 200)
        self.assertEqual(audit_res.json()["total_filtered"], 3)
        url = "/api/v1/manage/access/audit-logs/"
        found = client.get(url, {"source": "security", "page_size": 1, "q": "ایجاد نقش"}).json()
        self.assertEqual(found["total_filtered"], 1)
        self.assertEqual(found["entries"][0]["action"], "role_created")
        self.assertEqual(client.get(url, {"date_to": "2001-01-01"}).json()["total_filtered"], 0)
        self.assertEqual(client.get(url, {"date_from": "bad"}).status_code, 400)
        self.assertEqual(self._client(self.expense_only).get(url, {"q": "ایجاد نقش"}).status_code, 403)

    def test_privilege_escalation_and_self_lockout_prevention(self):
        mgr_client = self._client(self.rbac_manager)

        # Non-superuser RBAC manager CANNOT create a role with accounts.manage_rbac
        res_esc = mgr_client.post(
            "/api/v1/manage/access/roles/",
            {
                "name": "shadow_admin",
                "permissions": [RBAC_MANAGER_PERMISSION],
                "reason": "تلاش برای افزایش دسترسی",
            },
            format="json",
        )
        self.assertEqual(res_esc.status_code, 403)

        # Non-superuser RBAC manager CANNOT modify a superuser's roles
        res_super = mgr_client.patch(
            f"/api/v1/manage/access/users/{self.superuser.pk}/roles/",
            {"role_ids": [], "reason": "تلاش برای تغییر سوپرکاربر"},
            format="json",
        )
        self.assertEqual(res_super.status_code, 403)

        # Non-superuser RBAC manager CANNOT modify their own roles (self-lockout protection)
        res_self = mgr_client.patch(
            f"/api/v1/manage/access/users/{self.rbac_manager.pk}/roles/",
            {"role_ids": [], "reason": "تغییر نقش خود"},
            format="json",
        )
        self.assertEqual(res_self.status_code, 400)

        # Superuser CAN create a role with manage_rbac, and non-superuser CANNOT assign it
        super_client = self._client(self.superuser)
        res_admin_role = super_client.post(
            "/api/v1/manage/access/roles/",
            {
                "name": "security_officers",
                "permissions": [RBAC_MANAGER_PERMISSION],
                "reason": "ایجاد نقش افسر امنیت توسط سوپرکاربر",
            },
            format="json",
        )
        self.assertEqual(res_admin_role.status_code, 201)
        sec_role_id = res_admin_role.json()["role"]["id"]

        res_assign_esc = mgr_client.patch(
            f"/api/v1/manage/access/users/{self.ordinary_staff.pk}/roles/",
            {"role_ids": [sec_role_id], "reason": "تلاش برای اعطای نقش امنیتی"},
            format="json",
        )
        self.assertEqual(res_assign_esc.status_code, 403)
