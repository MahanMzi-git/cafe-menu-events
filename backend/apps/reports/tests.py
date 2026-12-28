"""Comprehensive PostgreSQL 18 tests for PR10 Management Reports & Persian PDF Export."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.test import TestCase
from rest_framework.test import APIClient

from apps.catalog.models import MenuCategory, MenuItem
from apps.expenses.models import Expense, ExpenseCategory
from apps.sales.models import Purchase, PurchaseItem, PurchasePayment

User = get_user_model()
TEHRAN = ZoneInfo("Asia/Tehran")
UTC = ZoneInfo("UTC")


class FinancialReportsTests(TestCase):
    def setUp(self):
        self.superuser = User.objects.create_superuser(
            username="rep_super",
            email="rep_super@sinadia.local",
            password="SuperReportPassword123!",
        )
        self.sales_manager = User.objects.create_user(
            username="rep_sales_mgr",
            email="rep_sales@sinadia.local",
            password="SalesReportPassword123!",
            is_staff=True,
        )
        sales_group, _ = Group.objects.get_or_create(name="sales_manager")
        self.sales_manager.groups.add(sales_group)

        self.expense_manager = User.objects.create_user(
            username="rep_exp_mgr",
            email="rep_exp@sinadia.local",
            password="ExpenseReportPassword123!",
            is_staff=True,
        )
        exp_perm = Permission.objects.get(content_type__app_label="expenses", codename="manage_expenses")
        self.expense_manager.user_permissions.add(exp_perm)

        self.reports_only_staff = User.objects.create_user(
            username="rep_only",
            email="rep_only@sinadia.local",
            password="OnlyReportPassword123!",
            is_staff=True,
        )
        rep_perm = Permission.objects.get(content_type__app_label="reports", codename="view_management_reports")
        self.reports_only_staff.user_permissions.add(rep_perm)

        self.ordinary_staff = User.objects.create_user(
            username="rep_staff",
            email="rep_staff@sinadia.local",
            password="StaffReportPassword123!",
            is_staff=True,
        )

        self.cat_coffee = MenuCategory.objects.create(name="قهوه تخصصی", position=1)
        self.cat_pastry = MenuCategory.objects.create(name="شیرینی خانگی", position=2)
        self.item_latte = MenuItem.objects.create(
            category=self.cat_coffee, name="لاته سینادیا", price_toman=120000, position=1
        )
        self.item_cake = MenuItem.objects.create(
            category=self.cat_pastry, name="کیک هویج", price_toman=90000, position=2
        )

        self.exp_cat_cafe = ExpenseCategory.objects.create(name="مواد اولیه کافه", scope="cafe", position=1)
        self.exp_cat_event = ExpenseCategory.objects.create(name="تدارکات رویداد", scope="event", position=2)

    def _client(self, user=None) -> APIClient:
        client = APIClient()
        if user is not None:
            client.force_authenticate(user=user)
        return client

    def _make_purchase(
        self,
        *,
        number: int,
        created_at: datetime,
        items: list[tuple[MenuItem, int, int]],
        payments: list[tuple[str, int]],
        purchase_discount_toman: int = 0,
        refunded_toman: int = 0,
        financial_status: str = Purchase.FinancialStatus.PAID,
        payment_summary: str = Purchase.PaymentSummary.POS_TERMINAL,
    ) -> Purchase:
        subtotal = sum(item.price_toman * qty for item, qty, _ in items)
        item_disc = sum(disc for _, _, disc in items)
        total_disc = item_disc + purchase_discount_toman
        final_payable = max(0, subtotal - total_disc)
        paid = sum(amt for _, amt in payments)
        remaining = max(0, final_payable - paid)

        purchase = Purchase.objects.create(
            purchase_number=number,
            receipt_code=f"SND-R-{number:04d}",
            subtotal_toman=subtotal,
            item_discount_toman=item_disc,
            purchase_discount_toman=purchase_discount_toman,
            total_discount_toman=total_disc,
            final_payable_toman=final_payable,
            paid_amount_toman=paid,
            refunded_amount_toman=refunded_toman,
            remaining_balance_toman=remaining,
            financial_status=financial_status,
            payment_method_summary=payment_summary,
            created_by=self.sales_manager,
            updated_by=self.sales_manager,
        )
        Purchase.objects.filter(pk=purchase.pk).update(created_at=created_at)
        purchase.refresh_from_db()

        for idx, (menu_item, qty, disc) in enumerate(items, start=1):
            line_sub = menu_item.price_toman * qty
            PurchaseItem.objects.create(
                purchase=purchase,
                menu_item=menu_item,
                product_name_snapshot=menu_item.name,
                category_name_snapshot=menu_item.category.name,
                unit_price_toman_snapshot=menu_item.price_toman,
                quantity=qty,
                line_subtotal_toman=line_sub,
                discount_amount_toman=disc,
                final_line_toman=max(0, line_sub - disc),
                position=idx,
            )

        for method, amt in payments:
            PurchasePayment.objects.create(
                purchase=purchase,
                method=method,
                amount_toman=amt,
                recorded_by=self.sales_manager,
            )
        return purchase

    def _make_expense(
        self,
        *,
        number: int,
        category: ExpenseCategory,
        scope: str,
        amount_toman: int,
        incurred_on: date,
        status: str = Expense.Status.ACTIVE,
    ) -> Expense:
        return Expense.objects.create(
            expense_number=number,
            expense_code=f"EXP-R-{number:04d}",
            category=category,
            scope=scope,
            title=f"هزینه شماره {number}",
            amount_toman=amount_toman,
            payment_method=Expense.PaymentMethod.POS_TERMINAL,
            incurred_on=incurred_on,
            status=status,
            created_by=self.expense_manager,
            updated_by=self.expense_manager,
        )

    def test_authorization_and_no_store_headers(self):
        endpoints = [
            "/api/v1/manage/reports/financial/",
            "/api/v1/manage/reports/financial/pdf/",
            "/api/v1/manage/reports/filter-options/",
        ]
        # Anonymous -> 403 + no-store
        anon = self._client()
        for url in endpoints:
            res = anon.get(url)
            self.assertEqual(res.status_code, 403)
            self.assertEqual(res.headers.get("Cache-Control"), "no-store")

        # Ordinary staff -> 403 + no-store
        staff = self._client(self.ordinary_staff)
        for url in endpoints:
            res = staff.get(url)
            self.assertEqual(res.status_code, 403)
            self.assertEqual(res.headers.get("Cache-Control"), "no-store")

        # Authorized roles -> 200 + no-store
        for user in (self.sales_manager, self.expense_manager, self.reports_only_staff, self.superuser):
            client = self._client(user)
            res_json = client.get("/api/v1/manage/reports/financial/")
            self.assertEqual(res_json.status_code, 200)
            self.assertEqual(res_json.headers.get("Cache-Control"), "no-store")

            res_pdf = client.get("/api/v1/manage/reports/financial/pdf/")
            self.assertEqual(res_pdf.status_code, 200)
            self.assertEqual(res_pdf.headers.get("Cache-Control"), "no-store")
            self.assertEqual(res_pdf["Content-Type"], "application/pdf")
            self.assertTrue(res_pdf.content.startswith(b"%PDF-"))

    def test_reports_only_staff_does_not_get_sales_or_expense_mutation_access(self):
        client = self._client(self.reports_only_staff)
        res_exp = client.post(
            "/api/v1/manage/expenses/categories/",
            {"name": "تست غیرمجاز", "scope": "cafe"},
            format="json",
        )
        self.assertEqual(res_exp.status_code, 403)
        res_loyalty = client.patch(
            "/api/v1/manage/sales/loyalty/settings/",
            {"threshold_purchases": 8},
            format="json",
        )
        self.assertEqual(res_loyalty.status_code, 403)

    def test_financial_accuracy_refunds_discounts_mixed_payments_and_tehran_boundaries(self):
        # Target date: 2026-12-10 in Asia/Tehran
        # 2026-12-09 21:00 UTC == 2026-12-10 00:30 Asia/Tehran (MUST be included in Dec 10!)
        boundary_in = datetime(2026, 12, 9, 21, 0, tzinfo=UTC)
        # 2026-12-09 20:00 UTC == 2026-12-09 23:30 Asia/Tehran (belongs to previous period Dec 9!)
        boundary_prev = datetime(2026, 12, 9, 20, 0, tzinfo=UTC)

        # Purchase 1 (in period, split/mixed payment + discount + partial refund):
        # 2x Latte (240,000) + 1x Cake (90,000) = 330,000; item_disc=10,000; purchase_disc=20,000 -> final=300,000
        # Paid: 180,000 POS + 120,000 Cash = 300,000; Partial refund = 50,000 -> net = 250,000
        self._make_purchase(
            number=1,
            created_at=boundary_in,
            items=[(self.item_latte, 2, 10000), (self.item_cake, 1, 0)],
            payments=[(PurchasePayment.Method.POS_TERMINAL, 180000), (PurchasePayment.Method.CASH, 120000)],
            purchase_discount_toman=20000,
            refunded_toman=50000,
            financial_status=Purchase.FinancialStatus.PARTIALLY_REFUNDED,
            payment_summary=Purchase.PaymentSummary.MIXED,
        )

        # Purchase 2 (in period, full refund): 1x Cake (90,000) paid 90,000, refunded 90,000 -> net 0
        self._make_purchase(
            number=2,
            created_at=datetime(2026, 12, 10, 14, 15, tzinfo=TEHRAN),
            items=[(self.item_cake, 1, 0)],
            payments=[(PurchasePayment.Method.CARD_TO_CARD, 90000)],
            refunded_toman=90000,
            financial_status=Purchase.FinancialStatus.REFUNDED,
            payment_summary=Purchase.PaymentSummary.CARD_TO_CARD,
        )

        # Purchase 3 (previous period Dec 9 in Tehran): 1x Latte (120,000) paid 120,000
        self._make_purchase(
            number=3,
            created_at=boundary_prev,
            items=[(self.item_latte, 1, 0)],
            payments=[(PurchasePayment.Method.CASH, 120000)],
            financial_status=Purchase.FinancialStatus.PAID,
            payment_summary=Purchase.PaymentSummary.CASH,
        )

        # Expenses on Dec 10: 80,000 cafe (active) + 40,000 event (active) + 50,000 cafe (voided - excluded!)
        self._make_expense(number=1, category=self.exp_cat_cafe, scope="cafe", amount_toman=80000, incurred_on=date(2026, 12, 10))
        self._make_expense(number=2, category=self.exp_cat_event, scope="event", amount_toman=40000, incurred_on=date(2026, 12, 10))
        self._make_expense(
            number=3,
            category=self.exp_cat_cafe,
            scope="cafe",
            amount_toman=50000,
            incurred_on=date(2026, 12, 10),
            status=Expense.Status.VOIDED,
        )

        client = self._client(self.sales_manager)
        res = client.get("/api/v1/manage/reports/financial/?date_from=2026-12-10&date_to=2026-12-10")
        self.assertEqual(res.status_code, 200)
        data = res.json()

        # Verify sales math (no double counting on multi-item / multi-payment Purchase 1)
        sales = data["sales"]
        self.assertEqual(sales["total_purchase_count"], 2)
        self.assertEqual(sales["active_purchase_count"], 1)  # Purchase 2 is fully refunded
        self.assertEqual(sales["subtotal_toman"], 420000)
        self.assertEqual(sales["total_discount_toman"], 30000)
        self.assertEqual(sales["paid_amount_toman"], 390000)
        self.assertEqual(sales["refunded_amount_toman"], 140000)
        self.assertEqual(sales["net_sales_toman"], 250000)
        self.assertEqual(sales["average_purchase_toman"], 250000)
        self.assertEqual(sales["refunds_and_cancellations"]["partial_refund_count"], 1)
        self.assertEqual(sales["refunds_and_cancellations"]["full_refund_count"], 1)

        # Verify expenses & operating balance (voided expense excluded)
        exp = data["expenses"]
        self.assertEqual(exp["cafe_expenses_toman"], 80000)
        self.assertEqual(exp["event_expenses_toman"], 40000)
        self.assertEqual(exp["total_expenses_toman"], 120000)
        self.assertEqual(exp["voided_expenses_count"], 1)

        overview = data["operating_overview"]
        self.assertEqual(overview["approximate_operating_balance_toman"], 130000)
        self.assertFalse(overview["is_formal_accounting_profit"])
        self.assertIn("حسابداری رسمی", overview["disclaimer"])

        # Verify previous period comparison (Dec 9 Tehran had Purchase 3 = 120,000)
        comp = data["comparison"]
        self.assertEqual(comp["previous_date_from"], "2026-12-09")
        self.assertEqual(comp["previous_net_sales_toman"], 120000)
        self.assertEqual(comp["net_sales_delta_toman"], 130000)

        # Verify split payment breakdown
        pay_map = {row["method"]: row["amount_toman"] for row in data["payment_breakdown"]}
        self.assertEqual(pay_map["pos_terminal"], 180000)
        self.assertEqual(pay_map["cash"], 120000)
        self.assertEqual(pay_map["card_to_card"], 90000)
        self.assertEqual(data["mixed_purchase_count"], 1)

        # Verify top products exclude fully refunded Purchase 2
        self.assertEqual(len(data["top_products"]), 2)
        self.assertEqual(data["top_products"][0]["product_name"], "لاته سینادیا")
        self.assertEqual(data["top_products"][0]["quantity_sold"], 2)

        # Verify PDF export with active data succeeds and produces valid PDF bytes
        pdf_res = client.get("/api/v1/manage/reports/financial/pdf/?date_from=2026-12-10&date_to=2026-12-10")
        self.assertEqual(pdf_res.status_code, 200)
        self.assertTrue(pdf_res.content.startswith(b"%PDF-"))
        self.assertGreater(len(pdf_res.content), 2000)

    def test_report_boundaries_follow_selected_end_or_tehran_today(self):
        from datetime import timedelta
        from apps.reports.services import tehran_today

        today = tehran_today()
        client = self._client(self.sales_manager)
        for params, start, end in [
            ({}, today - timedelta(days=29), today),
            ({"date_from": today.isoformat()}, today, today),
            ({"date_to": "2024-03-01"}, "2024-02-01", "2024-03-01"),
            ({"date_from": "2024-02-29", "date_to": "2024-03-01"}, "2024-02-29", "2024-03-01"),
        ]:
            with self.subTest(params=params):
                result = client.get("/api/v1/manage/reports/financial/", params)
                self.assertEqual(result.status_code, 200)
                filters = result.json()["filters"]
                self.assertEqual((filters["date_from"], filters["date_to"]), (str(start), str(end)))

    def test_invalid_filter_parameters_return_400_with_no_store(self):
        client = self._client(self.sales_manager)
        # Reversed date range
        res1 = client.get("/api/v1/manage/reports/financial/?date_from=2026-12-20&date_to=2026-12-10")
        self.assertEqual(res1.status_code, 400)
        self.assertEqual(res1.headers.get("Cache-Control"), "no-store")

        # Span > 366 days
        res2 = client.get("/api/v1/manage/reports/financial/?date_from=2024-01-01&date_to=2026-12-10")
        self.assertEqual(res2.status_code, 400)

        # Invalid payment method
        res3 = client.get("/api/v1/manage/reports/financial/?payment_method=bitcoin")
        self.assertEqual(res3.status_code, 400)

        # Invalid PDF params
        res4 = client.get("/api/v1/manage/reports/financial/pdf/?date_from=2026-12-20&date_to=2026-12-10")
        self.assertEqual(res4.status_code, 400)
        self.assertEqual(res4.headers.get("Cache-Control"), "no-store")

    def test_category_product_payment_expense_scope_and_jalali_filters(self):
        # 2026-12-10 == 1405-09-19 in Jalali
        self._make_purchase(
            number=10,
            created_at=datetime(2026, 12, 10, 11, 0, tzinfo=TEHRAN),
            items=[(self.item_latte, 1, 0)],
            payments=[(PurchasePayment.Method.CASH, 120000)],
            payment_summary=Purchase.PaymentSummary.CASH,
        )
        self._make_purchase(
            number=11,
            created_at=datetime(2026, 12, 10, 16, 0, tzinfo=TEHRAN),
            items=[(self.item_cake, 2, 0)],
            payments=[(PurchasePayment.Method.POS_TERMINAL, 180000)],
            payment_summary=Purchase.PaymentSummary.POS_TERMINAL,
        )
        self._make_expense(number=10, category=self.exp_cat_cafe, scope="cafe", amount_toman=30000, incurred_on=date(2026, 12, 10))
        self._make_expense(number=11, category=self.exp_cat_event, scope="event", amount_toman=70000, incurred_on=date(2026, 12, 10))

        client = self._client(self.sales_manager)
        # Jalali date input + category filter + expense_scope=cafe
        res = client.get(
            f"/api/v1/manage/reports/financial/?date_from=1405-09-19&date_to=1405-09-19&category={self.cat_coffee.pk}&expense_scope=cafe"
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["sales"]["net_sales_toman"], 120000)
        self.assertEqual(data["sales"]["active_purchase_count"], 1)
        self.assertEqual(data["expenses"]["cafe_expenses_toman"], 30000)
        self.assertEqual(data["expenses"]["event_expenses_toman"], 0)
        self.assertEqual(data["expenses"]["total_expenses_toman"], 30000)
        self.assertEqual(data["operating_overview"]["approximate_operating_balance_toman"], 90000)

        url = "/api/v1/manage/sales/purchases/"
        params = {"report_filters": "1", "category": self.cat_coffee.pk, "product": self.item_latte.pk,
                  "payment_method": "cash", "page_size": 1, "date_from": "2026-12-10", "date_to": "2026-12-10",
                  "filtered_summary": "1"}
        rows = client.get(url, params).json()
        self.assertEqual(rows["pagination"]["total_filtered"], 1)
        self.assertEqual(rows["summary"]["net_sales_toman"], 120000)
        self.assertEqual(client.get(url, {**params, "product": self.item_cake.pk}).json()["purchases"], [])
        self.assertEqual(client.get(url, {**params, "category": "-1"}).status_code, 400)
        self.assertEqual(self._client(self.ordinary_staff).get(url, params).status_code, 403)

        # Filter options endpoint
        opt_res = client.get("/api/v1/manage/reports/filter-options/")
        self.assertEqual(opt_res.status_code, 200)
        opts = opt_res.json()
        self.assertEqual(len(opts["categories"]), 2)
        self.assertEqual(len(opts["products"]), 2)

    def test_pdf_editorial_design_persian_glyph_coverage_logo_and_multipage(self):
        import arabic_reshaper
        from reportlab.pdfbase.ttfonts import TTFontFile

        from apps.reports.pdf_export import (
            FONT_DIR,
            FONT_REGULAR,
            LOGO_PATH,
            _ensure_fonts,
            _wrap_rtl_lines,
            render_financial_report_pdf,
        )

        # 1. Original Sinadia logo asset is bundled and non-empty
        self.assertTrue(LOGO_PATH.is_file())
        self.assertGreater(LOGO_PATH.stat().st_size, 10_000)

        # 2. All bundled Vazirmatn TTFs cover 100% of reshaped Persian financial glyphs (regression for MarkaziText missing glyphs)
        sample = "خانه سینادیا — گزارش جامع مدیریت مالی | فروش خالص، تخفیف، استرداد، کارت‌خوان، کارت‌به‌کارت، نقدی، دمنوش، رویداد، تومان، ۰۱۲۳۴۵۶۷۸۹٪،؛"
        reshaped = arabic_reshaper.reshape(sample)
        needed = {ord(ch) for ch in reshaped if not ch.isspace()}
        for font_file in ("Vazirmatn-Regular.ttf", "Vazirmatn-SemiBold.ttf", "Vazirmatn-Bold.ttf"):
            ff = TTFontFile(str(FONT_DIR / font_file), validate=0)
            missing = needed - set(ff.charToGlyph.keys())
            self.assertEqual(missing, set(), f"{font_file} is missing Persian presentation glyphs: {missing}")

        # 3. Logical-first multi-line RTL wrapping keeps Line 1 at top (never reversed)
        _ensure_fonts()
        wrapped = _wrap_rtl_lines("تراز عملیاتی تقریبی صرفاً حاصل کسر هزینه‌های فعال از فروش خالص است.", FONT_REGULAR, 9.0, 120.0)
        self.assertGreaterEqual(len(wrapped), 2)
        self.assertTrue(wrapped[0].startswith("تراز عملیاتی"))
        self.assertTrue(wrapped[-1].endswith("است."))

        # 4. Multi-day report with purchases & expenses generates valid embedded-font PDF through the real API
        for day_offset in range(12):
            d = date(2026, 11, 25) + timedelta(days=day_offset)
            self._make_purchase(
                number=200 + day_offset,
                created_at=datetime(d.year, d.month, d.day, 17, 15, tzinfo=TEHRAN),
                items=[(self.item_latte, 2, 0), (self.item_cake, 1, 0)],
                payments=[(PurchasePayment.Method.POS_TERMINAL, 330000)],
                payment_summary=Purchase.PaymentSummary.POS_TERMINAL,
            )
            self._make_expense(
                number=200 + day_offset,
                category=self.exp_cat_cafe,
                scope="cafe",
                amount_toman=95000,
                incurred_on=d,
            )

        client = self._client(self.sales_manager)
        pdf_res = client.get("/api/v1/manage/reports/financial/pdf/?date_from=2026-11-25&date_to=2026-12-06")
        self.assertEqual(pdf_res.status_code, 200)
        self.assertEqual(pdf_res["Content-Type"], "application/pdf")
        self.assertEqual(pdf_res.headers.get("Cache-Control"), "no-store")
        self.assertTrue(pdf_res.content.startswith(b"%PDF-"))
        self.assertIn(b"Vazirmatn-Regular", pdf_res.content)
        self.assertIn(b"Vazirmatn-Bold", pdf_res.content)
        self.assertGreater(len(pdf_res.content), 40_000)

        # Direct renderer also handles empty-data report gracefully
        empty_report = client.get("/api/v1/manage/reports/financial/?date_from=2026-01-01&date_to=2026-01-01").json()
        empty_pdf = render_financial_report_pdf(empty_report)
        self.assertTrue(empty_pdf.startswith(b"%PDF-"))
