"""Comprehensive PostgreSQL 18 tests for Sinadia Café & Event Expenses (PR09)."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import date

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.exceptions import ValidationError
from django.db import connections
from django.test import TestCase, TransactionTestCase
from rest_framework.test import APIClient

from apps.catalog.models import EventCategory, EventSchedule, EventSeries
from .models import Expense, ExpenseAuditLog, ExpenseCategory

User = get_user_model()


class ExpenseFoundationAPITests(TestCase):
    def setUp(self) -> None:
        self.staff = User.objects.create_user(
            username="exp_staff",
            password="StaffPassword!123",
            is_staff=True,
            is_superuser=False,
        )
        self.manager = User.objects.create_user(
            username="exp_manager",
            password="ManagerPassword!123",
            is_staff=True,
            is_superuser=False,
        )
        mgr_group, _ = Group.objects.get_or_create(name="sales_manager")
        self.manager.groups.add(mgr_group)

        self.anon_client = APIClient()
        self.staff_client = APIClient()
        self.staff_client.force_authenticate(user=self.staff)
        self.mgr_client = APIClient()
        self.mgr_client.force_authenticate(user=self.manager)

        self.cat_cafe = ExpenseCategory.objects.create(name="مواد اولیه کافه", scope="cafe", position=1)
        self.cat_event = ExpenseCategory.objects.create(name="پذیرایی رویداد", scope="event", position=2)
        self.cat_both = ExpenseCategory.objects.create(name="لوازم مصرفی", scope="both", position=3)

        self.ev_cat = EventCategory.objects.create(name="رویدادهای هنری", position=1)
        self.ev_series = EventSeries.objects.create(status=EventSeries.Status.PUBLISHED)
        EventSchedule.objects.create(
            series=self.ev_series,
            category=self.ev_cat,
            revision=1,
            title="شب شعر و قهوه",
            start_on=date(2026, 12, 25),
            recurrence=EventSchedule.Recurrence.ONCE,
        )

    def test_category_persian_arabic_normalization_and_uniqueness(self):
        # Arabic kaf/yeh variant of "لوازم مصرفی" must be rejected
        res_dup = self.mgr_client.post(
            "/api/v1/manage/expenses/categories/",
            {"name": "لوازم مصرفي", "scope": "both"},
            format="json",
        )
        self.assertEqual(res_dup.status_code, 400)
        self.assertEqual(res_dup["Cache-Control"], "no-store")

        res_ok = self.mgr_client.post(
            "/api/v1/manage/expenses/categories/",
            {"name": "تجهیزات برقی کافه", "scope": "cafe"},
            format="json",
        )
        self.assertEqual(res_ok.status_code, 201)
        self.assertEqual(res_ok["Cache-Control"], "no-store")

        # Arabic kaf/yeh duplicate of newly created category fails
        res_dup2 = self.mgr_client.post(
            "/api/v1/manage/expenses/categories/",
            {"name": "تجهيزات برقي كافه", "scope": "cafe"},
            format="json",
        )
        self.assertEqual(res_dup2.status_code, 400)

    def test_permission_matrix_and_no_store_headers(self):
        # Unauthenticated denied on all endpoints with no-store
        for method, url, payload in (
            ("get", "/api/v1/manage/expenses/", None),
            ("post", "/api/v1/manage/expenses/", {"title": "x"}),
            ("get", "/api/v1/manage/expenses/categories/", None),
            ("post", "/api/v1/manage/expenses/categories/", {"name": "x", "scope": "cafe"}),
        ):
            res = getattr(self.anon_client, method)(url, payload, format="json") if payload else getattr(self.anon_client, method)(url)
            self.assertEqual(res.status_code, 403, f"Expected 403 for anon {method} {url}")
            self.assertEqual(res["Cache-Control"], "no-store")

        # Ordinary staff: read allowed, all writes denied (403)
        self.assertEqual(self.staff_client.get("/api/v1/manage/expenses/categories/").status_code, 200)
        self.assertEqual(self.staff_client.get("/api/v1/manage/expenses/").status_code, 200)
        self.assertEqual(
            self.staff_client.post(
                "/api/v1/manage/expenses/categories/",
                {"name": "تست کارمند", "scope": "cafe"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.staff_client.post(
                "/api/v1/manage/expenses/",
                {
                    "category": self.cat_cafe.pk,
                    "scope": "cafe",
                    "title": "خرید شیر",
                    "amount_toman": 120000,
                    "payment_method": "cash",
                    "incurred_on": "2026-12-22",
                },
                format="json",
            ).status_code,
            403,
        )

        # Manager creates expense; staff can read detail but cannot edit/void
        created = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            {
                "category": self.cat_cafe.pk,
                "scope": "cafe",
                "title": "خرید دانه قهوه",
                "amount_toman": 850000,
                "payment_method": "pos_terminal",
                "incurred_on": "1405-10-01",
                "vendor_name": "رستری سینا",
            },
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created["Cache-Control"], "no-store")
        eid = created.data["expense"]["id"]

        detail_staff = self.staff_client.get(f"/api/v1/manage/expenses/{eid}/")
        self.assertEqual(detail_staff.status_code, 200)
        self.assertEqual(detail_staff["Cache-Control"], "no-store")

        self.assertEqual(
            self.staff_client.patch(
                f"/api/v1/manage/expenses/{eid}/",
                {"title": "تغییر غیرمجاز", "reason": "تست"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.staff_client.post(
                f"/api/v1/manage/expenses/{eid}/void/",
                {"reason": "تست"},
                format="json",
            ).status_code,
            403,
        )
        # Physical DELETE disallowed (405) even for manager
        del_res = self.mgr_client.delete(f"/api/v1/manage/expenses/{eid}/")
        self.assertEqual(del_res.status_code, 405)
        self.assertEqual(del_res["Cache-Control"], "no-store")

    def test_validation_scope_event_series_toman_and_payment_method(self):
        # Cafe expense MUST reject event_series
        res_cafe_ev = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            {
                "category": self.cat_cafe.pk,
                "scope": "cafe",
                "event_series": self.ev_series.pk,
                "title": "هزینه نامعتبر کافه با رویداد",
                "amount_toman": 100000,
                "payment_method": "cash",
                "incurred_on": "2026-12-22",
            },
            format="json",
        )
        self.assertEqual(res_cafe_ev.status_code, 400)

        # Incompatible category scope rejected (cafe-only category for event expense)
        res_cat_mismatch = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            {
                "category": self.cat_cafe.pk,
                "scope": "event",
                "title": "هزینه رویداد با دسته کافه",
                "amount_toman": 100000,
                "payment_method": "cash",
                "incurred_on": "2026-12-22",
            },
            format="json",
        )
        self.assertEqual(res_cat_mismatch.status_code, 400)

        # Invalid amounts: 0, negative, float, string decimal
        for bad_amount in (0, -5000, 12500.5, "12500.5", True):
            r = self.mgr_client.post(
                "/api/v1/manage/expenses/",
                {
                    "category": self.cat_cafe.pk,
                    "scope": "cafe",
                    "title": "مبلغ نامعتبر",
                    "amount_toman": bad_amount,
                    "payment_method": "cash",
                    "incurred_on": "2026-12-22",
                },
                format="json",
            )
            self.assertEqual(r.status_code, 400, f"Expected 400 for amount={bad_amount!r}")

        # Invalid payment method
        r_method = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            {
                "category": self.cat_cafe.pk,
                "scope": "cafe",
                "title": "روش نامعتبر",
                "amount_toman": 50000,
                "payment_method": "crypto",
                "incurred_on": "2026-12-22",
            },
            format="json",
        )
        self.assertEqual(r_method.status_code, 400)

        # Nonexistent event_series rejected
        r_ev_missing = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            {
                "category": self.cat_event.pk,
                "scope": "event",
                "event_series": 999999,
                "title": "رویداد ناموجود",
                "amount_toman": 150000,
                "payment_method": "card_to_card",
                "incurred_on": "2026-12-22",
            },
            format="json",
        )
        self.assertEqual(r_ev_missing.status_code, 400)

        # Valid event expense linked to existing EventSeries with Jalali date
        r_ev_ok = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            {
                "category": self.cat_event.pk,
                "scope": "event",
                "event_series": self.ev_series.pk,
                "title": "شمع و گل شب شعر",
                "amount_toman": 320000,
                "payment_method": "bank_transfer",
                "incurred_on": "۱۴۰۵/۱۰/۰۱",
            },
            format="json",
        )
        self.assertEqual(r_ev_ok.status_code, 201)
        exp = r_ev_ok.data["expense"]
        self.assertEqual(exp["scope"], "event")
        self.assertEqual(exp["event_series"], self.ev_series.pk)
        self.assertEqual(exp["event_series_title"], "شب شعر و قهوه")
        self.assertEqual(exp["incurred_on_jalali"], "1405-10-01")

    def test_edit_void_audit_delta_and_immutability(self):
        create_res = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            {
                "category": self.cat_cafe.pk,
                "scope": "cafe",
                "title": "شیر پرچرب",
                "amount_toman": 200000,
                "payment_method": "cash",
                "incurred_on": "2026-12-22",
            },
            format="json",
        )
        self.assertEqual(create_res.status_code, 201)
        eid = create_res.data["expense"]["id"]

        # Edit without reason rejected
        self.assertEqual(
            self.mgr_client.patch(
                f"/api/v1/manage/expenses/{eid}/",
                {"amount_toman": 250000, "reason": "   "},
                format="json",
            ).status_code,
            400,
        )

        # Edit with reason succeeds and records exact before/after/delta
        edit_res = self.mgr_client.patch(
            f"/api/v1/manage/expenses/{eid}/",
            {"amount_toman": 260000, "title": "شیر پرچرب و خامه", "reason": "اصلاح مبلغ فاکتور خرید"},
            format="json",
        )
        self.assertEqual(edit_res.status_code, 200)
        exp_data = edit_res.data["expense"]
        self.assertEqual(exp_data["amount_toman"], 260000)
        self.assertEqual(exp_data["current_revision"], 2)
        self.assertEqual(len(exp_data["audit_logs"]), 2)
        upd_log = exp_data["audit_logs"][1]
        self.assertEqual(upd_log["action"], "updated")
        self.assertEqual(upd_log["amount_delta_toman"], 60000)
        self.assertEqual(upd_log["before_snapshot"]["amount_toman"], 200000)
        self.assertEqual(upd_log["after_snapshot"]["amount_toman"], 260000)
        self.assertEqual(upd_log["actor_username"], self.manager.username)

        # Void without reason rejected
        self.assertEqual(
            self.mgr_client.post(f"/api/v1/manage/expenses/{eid}/void/", {"reason": ""}, format="json").status_code,
            400,
        )

        # Void with reason succeeds and records -260000 delta
        void_res = self.mgr_client.post(
            f"/api/v1/manage/expenses/{eid}/void/",
            {"reason": "ثبت تکراری فاکتور"},
            format="json",
        )
        self.assertEqual(void_res.status_code, 200)
        void_exp = void_res.data["expense"]
        self.assertEqual(void_exp["status"], "voided")
        self.assertEqual(void_exp["current_revision"], 3)
        void_log = void_exp["audit_logs"][2]
        self.assertEqual(void_log["action"], "voided")
        self.assertEqual(void_log["amount_delta_toman"], -260000)

        # Editing or re-voiding a voided expense is rejected
        self.assertEqual(
            self.mgr_client.patch(
                f"/api/v1/manage/expenses/{eid}/",
                {"title": "تلاش مجدد", "reason": "دلیل"},
                format="json",
            ).status_code,
            400,
        )
        self.assertEqual(
            self.mgr_client.post(f"/api/v1/manage/expenses/{eid}/void/", {"reason": "مجدد"}, format="json").status_code,
            400,
        )

        # ORM-level immutability & non-deletability checks
        expense_obj = Expense.objects.get(pk=eid)
        with self.assertRaises(ValidationError):
            expense_obj.delete()
        with self.assertRaises(ValidationError):
            Expense.objects.filter(pk=eid).delete()

        log_obj = ExpenseAuditLog.objects.filter(expense=expense_obj).first()
        self.assertIsNotNone(log_obj)
        log_obj.reason = "دستکاری غیرمجاز"
        with self.assertRaises(ValidationError):
            log_obj.save()
        with self.assertRaises(ValidationError):
            log_obj.delete()
        with self.assertRaises(ValidationError):
            ExpenseAuditLog.objects.filter(pk=log_obj.pk).update(reason="دستکاری")
        with self.assertRaises(ValidationError):
            ExpenseAuditLog.objects.filter(pk=log_obj.pk).delete()

    def test_idempotency_replay_and_conflict(self):
        payload = {
            "category": self.cat_cafe.pk,
            "scope": "cafe",
            "title": "لیوان بیرون‌بر",
            "amount_toman": 450000,
            "payment_method": "card_to_card",
            "incurred_on": "2026-12-22",
        }
        r1 = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY="exp-idem-001",
        )
        self.assertEqual(r1.status_code, 201)
        self.assertFalse(r1.data["idempotent_replay"])

        r2 = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY="exp-idem-001",
        )
        self.assertEqual(r2.status_code, 200)
        self.assertTrue(r2.data["idempotent_replay"])
        self.assertEqual(r2.data["expense"]["id"], r1.data["expense"]["id"])
        self.assertEqual(Expense.objects.count(), 1)

        # Same key with different payload -> 409 Conflict with no-store
        diff_payload = {**payload, "amount_toman": 500000}
        r3 = self.mgr_client.post(
            "/api/v1/manage/expenses/",
            diff_payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY="exp-idem-001",
        )
        self.assertEqual(r3.status_code, 409)
        self.assertEqual(r3["Cache-Control"], "no-store")
        self.assertEqual(Expense.objects.count(), 1)

    def test_pagination_over_100_expenses_date_filters_and_summary(self):
        rows = []
        for idx in range(1, 106):
            is_event = idx % 5 == 0
            day = 1 + (idx % 28)
            rows.append(
                Expense(
                    expense_number=idx,
                    expense_code=f"EXP-{idx:06d}",
                    category=self.cat_event if is_event else self.cat_cafe,
                    scope=Expense.Scope.EVENT if is_event else Expense.Scope.CAFE,
                    title=f"هزینه شماره {idx}",
                    amount_toman=10000 * idx,
                    payment_method=Expense.PaymentMethod.CASH,
                    incurred_on=date(2026, 12, day),
                    status=Expense.Status.ACTIVE,
                    created_by=self.manager,
                    updated_by=self.manager,
                )
            )
        Expense.objects.bulk_create(rows)

        p1 = self.mgr_client.get("/api/v1/manage/expenses/?page=1&page_size=25")
        self.assertEqual(p1.status_code, 200)
        self.assertEqual(p1.data["pagination"]["total_filtered"], 105)
        self.assertEqual(p1.data["pagination"]["total_pages"], 5)
        self.assertEqual(len(p1.data["expenses"]), 25)

        p5 = self.mgr_client.get("/api/v1/manage/expenses/?page=5&page_size=25")
        self.assertEqual(p5.status_code, 200)
        self.assertEqual(len(p5.data["expenses"]), 5)

        # Scope filter + summary check
        ev_only = self.mgr_client.get("/api/v1/manage/expenses/?scope=event&page_size=50")
        self.assertEqual(ev_only.status_code, 200)
        self.assertEqual(ev_only.data["pagination"]["total_filtered"], 21)
        self.assertEqual(ev_only.data["summary"]["cafe_active_toman"], 0)
        self.assertGreater(ev_only.data["summary"]["event_active_toman"], 0)

        # Date range filter (ISO & Jalali)
        r_date = self.mgr_client.get("/api/v1/manage/expenses/?date_from=2026-12-01&date_to=2026-12-05")
        self.assertEqual(r_date.status_code, 200)
        for item in r_date.data["expenses"]:
            self.assertGreaterEqual(item["incurred_on"], "2026-12-01")
            self.assertLessEqual(item["incurred_on"], "2026-12-05")

        # Invalid pagination & inverted date range -> 400 with no-store
        for bad_q in (
            "?page=0",
            "?page=abc",
            "?page_size=101",
            "?date_from=invalid-date",
            "?date_from=2026-12-20&date_to=2026-12-10",
            "?scope=invalid",
        ):
            bad_res = self.mgr_client.get(f"/api/v1/manage/expenses/{bad_q}")
            self.assertEqual(bad_res.status_code, 400, f"Expected 400 for query {bad_q}")
            self.assertEqual(bad_res["Cache-Control"], "no-store")

    def test_pr09_rbac_isolation_matrix_real_sessions_and_permissions(self):
        from django.contrib.auth.models import Permission
        from django.core.cache import cache
        from apps.catalog.models import MenuCategory, MenuItem, PublicSiteSettings
        from apps.sales.models import Customer, DiscountCampaign, Purchase, PurchasePayment

        def login_session_client(username: str, password: str) -> tuple[APIClient, str]:
            cache.clear()
            c = APIClient(enforce_csrf_checks=True)
            csrf = c.get("/api/v1/auth/csrf/").json()["csrfToken"]
            login_res = c.post(
                "/api/v1/auth/login/",
                {"username": username, "password": password},
                format="json",
                HTTP_X_CSRFTOKEN=csrf,
            )
            self.assertEqual(login_res.status_code, 200, f"Login failed for {username}: {login_res.content}")
            return c, login_res.json()["csrfToken"]

        pw = "RbacIsolationPass!987"
        exp_perm = Permission.objects.get(
            content_type__app_label="expenses",
            codename="manage_expenses",
        )
        sales_perm = Permission.objects.get(
            content_type__app_label="sales",
            codename="manage_sales_financials",
        )

        # A. Expense-only manager (explicit expenses.manage_expenses only, NO sales perm, NO groups)
        expense_only_user = User.objects.create_user(
            username="rbac_expense_only",
            password=pw,
            is_staff=True,
            is_superuser=False,
        )
        expense_only_user.user_permissions.add(exp_perm)

        # B. Sales-only manager (explicit sales.manage_sales_financials only, NO expense perm, NO groups)
        sales_only_user = User.objects.create_user(
            username="rbac_sales_only",
            password=pw,
            is_staff=True,
            is_superuser=False,
        )
        sales_only_user.user_permissions.add(sales_perm)

        # C. Ordinary staff (zero extra permissions/groups)
        plain_staff = User.objects.create_user(
            username="rbac_plain_staff",
            password=pw,
            is_staff=True,
            is_superuser=False,
        )

        # D. Superuser
        super_user = User.objects.create_user(
            username="rbac_superuser",
            password=pw,
            is_staff=True,
            is_superuser=True,
        )

        # Seed sales/site fixtures
        PublicSiteSettings.objects.get_or_create(
            singleton_key="site",
            defaults={"name": "سینادیا", "phone": "02188887777", "address": "مشهد", "hours": "۹ تا ۲۳"},
        )
        mcat = MenuCategory.objects.create(name="قهوه تست RBAC", position=1)
        mitem = MenuItem.objects.create(category=mcat, name="اسپرسو RBAC", price_toman=190000, position=1)
        customer = Customer.objects.create(name="مشتری تست", phone="09151112233")
        purchase = Purchase.objects.create(
            purchase_number=901,
            receipt_code="SN-000901",
            customer=customer,
            is_anonymous=False,
            customer_name_snapshot=customer.name,
            customer_phone_snapshot=customer.phone,
            financial_status=Purchase.FinancialStatus.PAID,
            payment_method_summary=Purchase.PaymentSummary.CASH,
            subtotal_toman=190000,
            final_payable_toman=190000,
            paid_amount_toman=190000,
            remaining_balance_toman=0,
            created_by=plain_staff,
            updated_by=plain_staff,
        )
        PurchasePayment.objects.create(
            purchase=purchase,
            method=PurchasePayment.Method.CASH,
            amount_toman=190000,
            recorded_by=plain_staff,
        )
        campaign = DiscountCampaign.objects.create(
            name="کمپین تست RBAC",
            scope=DiscountCampaign.Scope.PURCHASE,
            discount_type=DiscountCampaign.DiscountType.PERCENTAGE,
            percentage=10,
            is_active=False,
        )

        # === A. Expense-only manager ===
        exp_c, exp_csrf = login_session_client(expense_only_user.username, pw)
        me_exp = exp_c.get("/api/v1/auth/me/").json()["user"]
        self.assertFalse(me_exp["is_manager"])
        self.assertTrue(me_exp["is_expense_manager"])

        # Allowed: category create/update + expense create/edit/void
        cat_res = exp_c.post(
            "/api/v1/manage/expenses/categories/",
            {"name": "دسته مجاز مدیر هزینه", "scope": "cafe"},
            format="json",
            HTTP_X_CSRFTOKEN=exp_csrf,
        )
        self.assertEqual(cat_res.status_code, 201)
        cid = cat_res.json()["category"]["id"]
        self.assertEqual(
            exp_c.patch(
                f"/api/v1/manage/expenses/categories/{cid}/",
                {"name": "دسته ویرایش‌شده مدیر هزینه"},
                format="json",
                HTTP_X_CSRFTOKEN=exp_csrf,
            ).status_code,
            200,
        )
        e_res = exp_c.post(
            "/api/v1/manage/expenses/",
            {
                "category": cid,
                "scope": "cafe",
                "title": "هزینه مجاز",
                "amount_toman": 120000,
                "payment_method": "cash",
                "incurred_on": "2026-12-22",
            },
            format="json",
            HTTP_X_CSRFTOKEN=exp_csrf,
        )
        self.assertEqual(e_res.status_code, 201)
        eid = e_res.json()["expense"]["id"]
        self.assertEqual(
            exp_c.patch(
                f"/api/v1/manage/expenses/{eid}/",
                {"amount_toman": 130000, "reason": "اصلاح مدیر هزینه"},
                format="json",
                HTTP_X_CSRFTOKEN=exp_csrf,
            ).status_code,
            200,
        )
        self.assertEqual(
            exp_c.post(
                f"/api/v1/manage/expenses/{eid}/void/",
                {"reason": "ابطال مدیر هزینه"},
                format="json",
                HTTP_X_CSRFTOKEN=exp_csrf,
            ).status_code,
            200,
        )

        # Forbidden (403): sales corrections, refunds, loyalty, campaigns, preview, customer phone, site settings
        forbidden_for_expense_only = [
            ("post", f"/api/v1/manage/sales/purchases/{purchase.pk}/correct/", {"note": "x", "reason": "r"}),
            ("post", f"/api/v1/manage/sales/purchases/{purchase.pk}/refund/", {"full_refund": True, "reason": "r"}),
            ("patch", "/api/v1/manage/sales/loyalty/settings/", {"threshold_purchases": 6}),
            ("post", "/api/v1/manage/sales/campaigns/", {"name": "غیرمجاز", "scope": "purchase", "percentage": 10}),
            ("patch", f"/api/v1/manage/sales/campaigns/{campaign.pk}/", {"name": "تغییر غیرمجاز"}),
            ("post", "/api/v1/manage/sales/campaigns/preview/", {"campaign_id": campaign.pk}),
            ("patch", f"/api/v1/manage/sales/customers/{customer.pk}/", {"phone": "09159998877"}),
            ("patch", "/api/v1/manage/site-settings/", {"name": "تغییر غیرمجاز سایت"}),
            (
                "put",
                "/api/v1/manage/site-settings/",
                {"name": "تغییر غیرمجاز", "phone": "02188887777", "address": "مشهد", "hours": "۹ تا ۲۳", "instagram": "sinadia"},
            ),
        ]
        for method, url, payload in forbidden_for_expense_only:
            r = getattr(exp_c, method)(url, payload, format="json", HTTP_X_CSRFTOKEN=exp_csrf)
            self.assertEqual(r.status_code, 403, f"Expense-only manager MUST get 403 for {method.upper()} {url}, got {r.status_code}")

        # === B. Sales-only manager ===
        sales_c, sales_csrf = login_session_client(sales_only_user.username, pw)
        me_sales = sales_c.get("/api/v1/auth/me/").json()["user"]
        self.assertTrue(me_sales["is_manager"])
        self.assertTrue(me_sales["is_expense_manager"])

        self.assertEqual(
            sales_c.post(
                f"/api/v1/manage/sales/purchases/{purchase.pk}/correct/",
                {"note": "اصلاح مدیر فروش", "reason": "تست مجوز"},
                format="json",
                HTTP_X_CSRFTOKEN=sales_csrf,
            ).status_code,
            200,
        )
        self.assertEqual(
            sales_c.patch(
                "/api/v1/manage/sales/loyalty/settings/",
                {"threshold_purchases": 5},
                format="json",
                HTTP_X_CSRFTOKEN=sales_csrf,
            ).status_code,
            200,
        )
        self.assertEqual(
            sales_c.post(
                "/api/v1/manage/sales/campaigns/preview/",
                {"campaign_id": campaign.pk},
                format="json",
                HTTP_X_CSRFTOKEN=sales_csrf,
            ).status_code,
            200,
        )
        self.assertEqual(
            sales_c.patch(
                f"/api/v1/manage/sales/customers/{customer.pk}/",
                {"phone": "09152223344"},
                format="json",
                HTTP_X_CSRFTOKEN=sales_csrf,
            ).status_code,
            200,
        )
        self.assertEqual(
            sales_c.patch(
                "/api/v1/manage/site-settings/",
                {"hours": "۹ تا ۲۳:۳۰"},
                format="json",
                HTTP_X_CSRFTOKEN=sales_csrf,
            ).status_code,
            200,
        )
        self.assertEqual(
            sales_c.post(
                "/api/v1/manage/expenses/",
                {
                    "category": self.cat_cafe.pk,
                    "scope": "cafe",
                    "title": "هزینه ثبت‌شده توسط مدیر فروش",
                    "amount_toman": 80000,
                    "payment_method": "cash",
                    "incurred_on": "2026-12-22",
                },
                format="json",
                HTTP_X_CSRFTOKEN=sales_csrf,
            ).status_code,
            201,
        )

        # === C. Ordinary staff ===
        staff_c, staff_csrf = login_session_client(plain_staff.username, pw)
        me_staff = staff_c.get("/api/v1/auth/me/").json()["user"]
        self.assertFalse(me_staff["is_manager"])
        self.assertFalse(me_staff["is_expense_manager"])
        self.assertEqual(staff_c.get("/api/v1/manage/expenses/").status_code, 200)
        self.assertEqual(staff_c.get("/api/v1/manage/site-settings/").status_code, 200)
        self.assertEqual(
            staff_c.post(
                "/api/v1/manage/expenses/",
                {
                    "category": self.cat_cafe.pk,
                    "scope": "cafe",
                    "title": "غیرمجاز",
                    "amount_toman": 50000,
                    "payment_method": "cash",
                    "incurred_on": "2026-12-22",
                },
                format="json",
                HTTP_X_CSRFTOKEN=staff_csrf,
            ).status_code,
            403,
        )
        self.assertEqual(
            staff_c.patch(
                "/api/v1/manage/site-settings/",
                {"hours": "غیرمجاز"},
                format="json",
                HTTP_X_CSRFTOKEN=staff_csrf,
            ).status_code,
            403,
        )

        # === D. Superuser ===
        sup_c, sup_csrf = login_session_client(super_user.username, pw)
        me_sup = sup_c.get("/api/v1/auth/me/").json()["user"]
        self.assertTrue(me_sup["is_manager"])
        self.assertTrue(me_sup["is_expense_manager"])
        self.assertEqual(
            sup_c.post(
                "/api/v1/manage/expenses/",
                {
                    "category": self.cat_cafe.pk,
                    "scope": "cafe",
                    "title": "هزینه سوپریوزر",
                    "amount_toman": 90000,
                    "payment_method": "cash",
                    "incurred_on": "2026-12-22",
                },
                format="json",
                HTTP_X_CSRFTOKEN=sup_csrf,
            ).status_code,
            201,
        )
        self.assertEqual(
            sup_c.post(
                f"/api/v1/manage/sales/purchases/{purchase.pk}/refund/",
                {"full_refund": True, "reason": "استرداد سوپریوزر"},
                format="json",
                HTTP_X_CSRFTOKEN=sup_csrf,
            ).status_code,
            200,
        )


class ExpenseConcurrencyIdempotencyTests(TransactionTestCase):
    def setUp(self) -> None:
        self.manager = User.objects.create_user(
            username="exp_conc_mgr",
            password="ManagerPassword!123",
            is_staff=True,
            is_superuser=False,
        )
        mgr_group, _ = Group.objects.get_or_create(name="sales_manager")
        self.manager.groups.add(mgr_group)
        self.cat_cafe = ExpenseCategory.objects.create(name="مواد اولیه همزمان", scope="cafe", position=1)

    def test_concurrent_identical_expense_creation_is_race_safe(self):
        payload = {
            "category": self.cat_cafe.pk,
            "scope": "cafe",
            "title": "خرید همزمان دانه قهوه",
            "amount_toman": 950000,
            "payment_method": "pos_terminal",
            "incurred_on": "2026-12-22",
        }
        idem_key = "concurrent-exp-pg18-001"

        def submit_one():
            connections.close_all()
            c = APIClient()
            c.force_authenticate(user=self.manager)
            try:
                res = c.post(
                    "/api/v1/manage/expenses/",
                    payload,
                    format="json",
                    HTTP_IDEMPOTENCY_KEY=idem_key,
                )
                return res.status_code, res.data.get("expense", {}).get("id")
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=4) as pool:
            results = [f.result() for f in [pool.submit(submit_one) for _ in range(4)]]

        statuses = sorted(r[0] for r in results)
        ids = {r[1] for r in results}
        self.assertEqual(statuses.count(201), 1, f"Expected exactly one 201, got {results}")
        self.assertEqual(statuses.count(200), 3, f"Expected three 200 replays, got {results}")
        self.assertEqual(len(ids), 1)
        self.assertEqual(Expense.objects.count(), 1)
        self.assertEqual(ExpenseAuditLog.objects.count(), 1)
