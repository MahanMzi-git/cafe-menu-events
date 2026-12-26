"""Comprehensive PostgreSQL tests for Sinadia Sales, Payments, CRM, Loyalty, Campaigns & Audit."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import threading

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.db import connections
from django.db.models import Sum
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.catalog.models import MenuCategory, MenuItem
from .models import (
    Customer,
    DiscountCampaign,
    LoyaltyLedger,
    LoyaltySettings,
    Purchase,
    PurchaseAuditLog,
    PurchasePayment,
)
from .services import FinancialRuleError, compute_purchase_pricing

User = get_user_model()


class SalesFoundationAPITests(TestCase):
    def setUp(self) -> None:
        self.staff = User.objects.create_user(
            username="cashier_staff",
            password="StaffTestPassword!123",
            is_staff=True,
            is_superuser=False,
        )
        self.manager = User.objects.create_user(
            username="cafe_manager",
            password="ManagerTestPassword!123",
            is_staff=True,
            is_superuser=True,
        )
        self.cat = MenuCategory.objects.create(name="اسپرسو بار", position=1)
        self.espresso = MenuItem.objects.create(
            category=self.cat,
            name="اسپرسو",
            price_toman=190000,
            position=1,
            is_available=True,
        )
        self.latte = MenuItem.objects.create(
            category=self.cat,
            name="لاته",
            price_toman=255000,
            position=2,
            is_available=True,
        )
        self.cake = MenuItem.objects.create(
            category=self.cat,
            name="کیک هویج",
            price_toman=240000,
            position=3,
            is_available=True,
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.staff)

    def _auth_manager(self):
        c = APIClient()
        c.force_authenticate(user=self.manager)
        return c

    def test_unauthenticated_blocked_and_obsolete_pos_routes_return_404(self):
        anon = APIClient()
        self.assertEqual(anon.get("/api/v1/manage/sales/purchases/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/manage/pos/orders/").status_code, 404)
        self.assertEqual(self.client.get("/api/v1/manage/pos/settings/").status_code, 404)

    def test_anonymous_purchase_preserves_snapshots_and_earns_no_loyalty_stamp(self):
        res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [
                    {"menu_item_id": self.espresso.pk, "quantity": 2},
                    {"menu_item_id": self.latte.pk, "quantity": 1},
                ],
                "payments": [{"method": "cash", "amount_toman": 635000}],
                "idempotency_key": "anon-buy-001",
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201)
        data = res.data["purchase"]
        self.assertTrue(data["is_anonymous"])
        self.assertIsNone(data["customer_id"])
        self.assertEqual(data["subtotal_toman"], 635000)
        self.assertEqual(data["final_payable_toman"], 635000)
        self.assertEqual(data["paid_amount_toman"], 635000)
        self.assertEqual(data["remaining_balance_toman"], 0)
        self.assertEqual(data["financial_status"], "paid")
        self.assertEqual(data["payment_method_summary"], "cash")
        self.assertEqual(LoyaltyLedger.objects.count(), 0)

        # Idempotency replay with IDENTICAL payload returns 200 idempotent_replay=True
        replay = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [
                    {"menu_item_id": self.espresso.pk, "quantity": 2},
                    {"menu_item_id": self.latte.pk, "quantity": 1},
                ],
                "payments": [{"method": "cash", "amount_toman": 635000}],
                "idempotency_key": "anon-buy-001",
            },
            format="json",
        )
        self.assertEqual(replay.status_code, 200)
        self.assertTrue(replay.data["idempotent_replay"])
        self.assertEqual(Purchase.objects.count(), 1)

        # Reusing same idempotency_key with DIFFERENT payload returns 409 Conflict
        conflict = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [{"method": "cash", "amount_toman": 190000}],
                "idempotency_key": "anon-buy-001",
            },
            format="json",
        )
        self.assertEqual(conflict.status_code, 409)
        self.assertEqual(Purchase.objects.count(), 1)

        # Historical snapshot survives catalog name/price mutation
        self.espresso.name = "اسپرسو جدید"
        self.espresso.price_toman = 999000
        self.espresso.save()
        detail = self.client.get(f"/api/v1/manage/sales/purchases/{data['id']}/")
        self.assertEqual(detail.data["purchase"]["items"][0]["product_name_snapshot"], "اسپرسو")
        self.assertEqual(detail.data["purchase"]["items"][0]["unit_price_toman_snapshot"], 190000)

    def test_customer_deduplication_and_manager_only_phone_edit(self):
        c1 = self.client.post(
            "/api/v1/manage/sales/customers/",
            {"name": "مریم کاظمی", "phone": "+98 915-888-7766", "note": "شیر بادام"},
            format="json",
        )
        self.assertEqual(c1.status_code, 201)
        cid = c1.data["customer"]["id"]

        # Duplicate phone in Persian digits returns existing customer
        c2 = self.client.post(
            "/api/v1/manage/sales/customers/",
            {"name": "نام تکراری", "phone": "۰۹۱۵۸۸۸۷۷۶۶"},
            format="json",
        )
        self.assertEqual(c2.status_code, 200)
        self.assertTrue(c2.data["existing"])
        self.assertEqual(c2.data["customer"]["id"], cid)

        # Regular staff can edit note, NOT phone
        note_res = self.client.patch(
            f"/api/v1/manage/sales/customers/{cid}/",
            {"note": "کم‌شکر و داغ"},
            format="json",
        )
        self.assertEqual(note_res.status_code, 200)
        self.assertEqual(note_res.data["customer"]["note"], "کم‌شکر و داغ")

        phone_staff = self.client.patch(
            f"/api/v1/manage/sales/customers/{cid}/",
            {"phone": "09159990011"},
            format="json",
        )
        self.assertEqual(phone_staff.status_code, 403)

        # Manager CAN edit phone
        mgr = self._auth_manager()
        phone_mgr = mgr.patch(
            f"/api/v1/manage/sales/customers/{cid}/",
            {"phone": "09159990011"},
            format="json",
        )
        self.assertEqual(phone_mgr.status_code, 200)
        self.assertEqual(phone_mgr.data["customer"]["normalized_phone"], "09159990011")

    def test_split_payment_partial_settlement_and_overpayment_prevention(self):
        cust = Customer.objects.create(name="سارا", phone="09151112233")
        # Total: 190,000 + 255,000 = 445,000. Pay 200,000 cash initially -> partially_paid
        res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_id": cust.pk,
                "items": [
                    {"menu_item_id": self.espresso.pk, "quantity": 1},
                    {"menu_item_id": self.latte.pk, "quantity": 1},
                ],
                "payments": [{"method": "cash", "amount_toman": 200000}],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201)
        pid = res.data["purchase"]["id"]
        self.assertEqual(res.data["purchase"]["financial_status"], "partially_paid")
        self.assertEqual(res.data["purchase"]["remaining_balance_toman"], 245000)
        # Partially paid purchase does NOT earn loyalty stamp yet
        self.assertEqual(LoyaltyLedger.objects.filter(customer=cust).count(), 0)

        # Overpayment strictly rejected
        over = self.client.post(
            f"/api/v1/manage/sales/purchases/{pid}/payments/",
            {"method": "pos_terminal", "amount_toman": 250000},
            format="json",
        )
        self.assertEqual(over.status_code, 400)

        # Exact remaining balance via POS terminal -> mixed payment summary + paid + 1 loyalty stamp
        settle = self.client.post(
            f"/api/v1/manage/sales/purchases/{pid}/payments/",
            {"method": "pos_terminal", "amount_toman": 245000, "idempotency_key": "pay-settle-1"},
            format="json",
        )
        self.assertEqual(settle.status_code, 201)
        self.assertEqual(settle.data["purchase"]["financial_status"], "paid")
        self.assertEqual(settle.data["purchase"]["payment_method_summary"], "mixed")
        self.assertEqual(settle.data["purchase"]["remaining_balance_toman"], 0)
        self.assertEqual(LoyaltyLedger.objects.filter(customer=cust, delta_stamps=1).count(), 1)

        # Duplicate payment idempotency key does not double-charge
        dup_pay = self.client.post(
            f"/api/v1/manage/sales/purchases/{pid}/payments/",
            {"method": "pos_terminal", "amount_toman": 245000, "idempotency_key": "pay-settle-1"},
            format="json",
        )
        self.assertEqual(dup_pay.status_code, 200)
        self.assertTrue(dup_pay.data["idempotent_replay"])
        self.assertEqual(PurchasePayment.objects.filter(purchase_id=pid).count(), 2)

    def test_non_stackable_discounts_and_server_side_calculation(self):
        # Espresso (190,000) has 10% item discount -> 19,000 off = 171,000
        # Cake (240,000) has 0% item discount -> eligible for 20% purchase discount -> 48,000 off = 192,000
        # Espresso MUST NOT receive purchase discount again (already discounted)
        res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [
                    {"menu_item_id": self.espresso.pk, "quantity": 1, "discount_percent": 10},
                    {"menu_item_id": self.cake.pk, "quantity": 1, "discount_percent": 0},
                ],
                "purchase_discount_percent": 20,
                "payments": [{"method": "card_to_card", "amount_toman": 363000}],
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201)
        p = res.data["purchase"]
        self.assertEqual(p["subtotal_toman"], 430000)
        self.assertEqual(p["item_discount_toman"], 19000)
        self.assertEqual(p["purchase_discount_toman"], 48000)
        self.assertEqual(p["total_discount_toman"], 67000)
        self.assertEqual(p["final_payable_toman"], 363000)

    def test_manager_only_correction_refund_audit_and_loyalty_reversal(self):
        cust = Customer.objects.create(name="آرش", phone="09154445566")
        create_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_id": cust.pk,
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [{"method": "pos_terminal", "amount_toman": 190000}],
            },
            format="json",
        )
        pid = create_res.data["purchase"]["id"]
        self.assertEqual(LoyaltyLedger.objects.filter(customer=cust, delta_stamps=1).count(), 1)

        # Regular staff CANNOT correct or refund
        self.assertEqual(
            self.client.post(
                f"/api/v1/manage/sales/purchases/{pid}/correct/",
                {"reason": "تست", "note": "تغییر"},
                format="json",
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                f"/api/v1/manage/sales/purchases/{pid}/refund/",
                {"reason": "تست", "full_refund": True},
                format="json",
            ).status_code,
            403,
        )

        # Manager correction requires mandatory reason and writes before/after audit log
        mgr = self._auth_manager()
        no_reason = mgr.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {"reason": "", "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}]},
            format="json",
        )
        self.assertEqual(no_reason.status_code, 400)

        # Manager correction increasing total moves paid -> partially_paid and REVERSES loyalty stamp (F-03)
        corr = mgr.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {
                "reason": "مشتری یک اسپرسوی اضافه دریافت کرد",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}],
            },
            format="json",
        )
        self.assertEqual(corr.status_code, 200)
        self.assertEqual(corr.data["purchase"]["final_payable_toman"], 380000)
        self.assertEqual(corr.data["purchase"]["remaining_balance_toman"], 190000)
        self.assertEqual(corr.data["purchase"]["financial_status"], "partially_paid")
        self.assertEqual(corr.data["purchase"]["current_revision"], 2)
        self.assertEqual(corr.data["loyalty_delta_stamps"], -1)
        audit = PurchaseAuditLog.objects.filter(purchase_id=pid, action="corrected").first()
        self.assertIsNotNone(audit)
        self.assertEqual(audit.amount_delta_toman, 190000)
        self.assertEqual(audit.before_snapshot["final_payable_toman"], 190000)
        self.assertEqual(audit.after_snapshot["final_payable_toman"], 380000)

        # Subsequent settlement restores paid -> awards loyalty stamp (+1) again
        settle = self.client.post(
            f"/api/v1/manage/sales/purchases/{pid}/payments/",
            {"method": "cash", "amount_toman": 190000},
            format="json",
        )
        self.assertEqual(settle.status_code, 201)
        self.assertEqual(settle.data["purchase"]["financial_status"], "paid")

        # Partial refund retains loyalty stamp (no reversal)
        part_ref = mgr.post(
            f"/api/v1/manage/sales/purchases/{pid}/refund/",
            {"reason": "استرداد جزئی به‌دلیل تاخیر", "amount_toman": 50000},
            format="json",
        )
        self.assertEqual(part_ref.status_code, 200)
        self.assertEqual(part_ref.data["purchase"]["financial_status"], "partially_refunded")
        self.assertFalse(part_ref.data["loyalty_stamp_reversed"])

        # Remaining full refund reverses the loyalty stamp (-1)
        full_ref = mgr.post(
            f"/api/v1/manage/sales/purchases/{pid}/refund/",
            {"reason": "لغو و استرداد کامل فاکتور", "full_refund": True},
            format="json",
        )
        self.assertEqual(full_ref.status_code, 200)
        self.assertEqual(full_ref.data["purchase"]["financial_status"], "refunded")
        self.assertTrue(full_ref.data["loyalty_stamp_reversed"])

        # Customer CRM metrics reflect 0 successful purchases & 0 net loyalty stamps after full refund
        metrics_res = self.client.get(f"/api/v1/manage/sales/customers/{cust.pk}/")
        self.assertEqual(metrics_res.data["customer"]["metrics"]["successful_purchase_count"], 0)
        self.assertEqual(metrics_res.data["customer"]["metrics"]["loyalty_stamps"], 0)

    def test_loyalty_settings_and_campaign_manager_permissions(self):
        self.assertEqual(
            self.client.patch("/api/v1/manage/sales/loyalty/settings/", {"threshold_purchases": 7}, format="json").status_code,
            403,
        )
        mgr = self._auth_manager()
        upd = mgr.patch(
            "/api/v1/manage/sales/loyalty/settings/",
            {"threshold_purchases": 6, "reward_title": "کیک رایگان"},
            format="json",
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(LoyaltySettings.get_solo().threshold_purchases, 6)

        camp = mgr.post(
            "/api/v1/manage/sales/campaigns/",
            {"name": "تخفیف پاییزی", "scope": "purchase", "percentage": 15, "stackable": False},
            format="json",
        )
        self.assertEqual(camp.status_code, 201)
        self.assertEqual(DiscountCampaign.objects.count(), 1)

    def test_f02_campaign_schedule_boundaries_and_validation(self):
        now = timezone.now()
        items_in = [{"menu_item_id": self.espresso.pk, "quantity": 1, "discount_percent": 0}]
        menu_map = {self.espresso.pk: self.espresso}

        # 1. Not yet started -> rejected
        future_camp = DiscountCampaign.objects.create(
            name="آینده", scope="purchase", percentage=10, is_active=True,
            starts_at=now + timedelta(hours=1), ends_at=now + timedelta(days=2),
        )
        with self.assertRaises(FinancialRuleError):
            compute_purchase_pricing(items_input=items_in, menu_map=menu_map, campaign=future_camp, now=now)

        # 2. Exactly at starts_at boundary -> accepted
        at_start = DiscountCampaign.objects.create(
            name="شروع دقیق", scope="purchase", percentage=10, is_active=True,
            starts_at=now, ends_at=now + timedelta(days=1),
        )
        res_start = compute_purchase_pricing(items_input=items_in, menu_map=menu_map, campaign=at_start, now=now)
        self.assertEqual(res_start.purchase_discount_toman, 19000)

        # 3. Currently active -> accepted
        active = DiscountCampaign.objects.create(
            name="فعال", scope="purchase", percentage=20, is_active=True,
            starts_at=now - timedelta(hours=2), ends_at=now + timedelta(hours=2),
        )
        res_active = compute_purchase_pricing(items_input=items_in, menu_map=menu_map, campaign=active, now=now)
        self.assertEqual(res_active.purchase_discount_toman, 38000)

        # 4. Exactly at ends_at boundary -> accepted
        at_end = DiscountCampaign.objects.create(
            name="پایان دقیق", scope="purchase", percentage=10, is_active=True,
            starts_at=now - timedelta(days=1), ends_at=now,
        )
        res_end = compute_purchase_pricing(items_input=items_in, menu_map=menu_map, campaign=at_end, now=now)
        self.assertEqual(res_end.purchase_discount_toman, 19000)

        # 5. Expired -> rejected (both service & HTTP API)
        expired = DiscountCampaign.objects.create(
            name="منقضی", scope="purchase", percentage=15, is_active=True,
            starts_at=now - timedelta(days=5), ends_at=now - timedelta(minutes=1),
        )
        api_expired = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {"items": items_in, "campaign_id": expired.pk, "payments": [{"method": "cash", "amount_toman": 190000}]},
            format="json",
        )
        self.assertEqual(api_expired.status_code, 400)

        # 6 & 7. Open start (starts_at=None) & Open end (ends_at=None) -> accepted
        no_start = DiscountCampaign.objects.create(name="بدون شروع", scope="purchase", percentage=10, is_active=True, ends_at=now + timedelta(days=1))
        self.assertEqual(compute_purchase_pricing(items_input=items_in, menu_map=menu_map, campaign=no_start, now=now).purchase_discount_toman, 19000)
        no_end = DiscountCampaign.objects.create(name="بدون پایان", scope="purchase", percentage=10, is_active=True, starts_at=now - timedelta(days=1))
        self.assertEqual(compute_purchase_pricing(items_input=items_in, menu_map=menu_map, campaign=no_end, now=now).purchase_discount_toman, 19000)

        # 8. Inactive campaign -> rejected (400)
        inactive = DiscountCampaign.objects.create(name="غیرفعال", scope="purchase", percentage=10, is_active=False)
        api_inactive = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {"items": items_in, "campaign_id": inactive.pk, "payments": [{"method": "cash", "amount_toman": 190000}]},
            format="json",
        )
        self.assertEqual(api_inactive.status_code, 400)

        # 9. Invalid schedule (ends_at < starts_at) -> rejected by API serializer
        mgr = self._auth_manager()
        bad_sched = mgr.post(
            "/api/v1/manage/sales/campaigns/",
            {
                "name": "بازه نامعتبر",
                "scope": "purchase",
                "percentage": 10,
                "starts_at": (now + timedelta(days=2)).isoformat(),
                "ends_at": (now + timedelta(days=1)).isoformat(),
            },
            format="json",
        )
        self.assertEqual(bad_sched.status_code, 400)

    def test_f03_loyalty_downward_correction_and_repeated_correction_idempotency(self):
        cust = Customer.objects.create(name="نیلوفر", phone="09152223344")
        # Create partially paid purchase (2 espressos = 380,000, paid 190,000 -> 0 stamps)
        res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_id": cust.pk,
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}],
                "payments": [{"method": "cash", "amount_toman": 190000}],
            },
            format="json",
        )
        pid = res.data["purchase"]["id"]
        self.assertEqual(LoyaltyLedger.objects.filter(customer=cust).count(), 0)

        # Downward correction to 1 espresso (190,000) restores PAID -> awards +1 stamp
        mgr = self._auth_manager()
        down = mgr.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {"reason": "حذف یک اسپرسوی اضافه", "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}]},
            format="json",
        )
        self.assertEqual(down.status_code, 200)
        self.assertEqual(down.data["purchase"]["financial_status"], "paid")
        self.assertEqual(down.data["loyalty_delta_stamps"], 1)
        self.assertEqual(LoyaltyLedger.objects.filter(customer=cust).count(), 1)

        # Repeated note-only correction while already PAID creates ZERO duplicate loyalty entries
        repeat = mgr.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {"reason": "تکمیل توضیح فاکتور", "note": "تایید شد"},
            format="json",
        )
        self.assertEqual(repeat.status_code, 200)
        self.assertEqual(repeat.data["loyalty_delta_stamps"], 0)
        self.assertEqual(LoyaltyLedger.objects.filter(customer=cust).count(), 1)

    def test_a01_non_superuser_manager_rbac_matrix(self):
        # Create non-superuser manager with explicit sales.manage_sales_financials permission
        perm_mgr = User.objects.create_user(
            username="perm_manager",
            password="MgrPassword!123",
            is_staff=True,
            is_superuser=False,
        )
        perm = Permission.objects.get(codename="manage_sales_financials")
        perm_mgr.user_permissions.add(perm)

        # Create non-superuser manager via controlled 'sales_manager' group
        grp, _ = Group.objects.get_or_create(name="sales_manager")
        grp_mgr = User.objects.create_user(
            username="group_manager",
            password="GrpPassword!123",
            is_staff=True,
            is_superuser=False,
        )
        grp_mgr.groups.add(grp)

        cust = Customer.objects.create(name="کیان", phone="09157778899")
        p_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_id": cust.pk,
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [{"method": "cash", "amount_toman": 190000}],
            },
            format="json",
        )
        pid = p_res.data["purchase"]["id"]

        # Verify /auth/me reports is_manager=False for regular staff, is_manager=True & is_superuser=False for perm_mgr
        staff_me = self.client.get("/api/v1/auth/me/")
        self.assertFalse(staff_me.data["user"]["is_manager"])

        pm_client = APIClient()
        pm_client.force_authenticate(user=perm_mgr)
        pm_me = pm_client.get("/api/v1/auth/me/")
        self.assertTrue(pm_me.data["user"]["is_manager"])
        self.assertFalse(pm_me.data["user"]["is_superuser"])

        # Non-superuser perm_mgr can execute all 5 protected manager operations
        self.assertEqual(
            pm_client.patch(f"/api/v1/manage/sales/customers/{cust.pk}/", {"phone": "09157770000"}, format="json").status_code,
            200,
        )
        self.assertEqual(
            pm_client.patch("/api/v1/manage/sales/loyalty/settings/", {"threshold_purchases": 4}, format="json").status_code,
            200,
        )
        self.assertEqual(
            pm_client.post(
                "/api/v1/manage/sales/campaigns/",
                {"name": "کمپین مدیر", "scope": "purchase", "percentage": 10},
                format="json",
            ).status_code,
            201,
        )
        self.assertEqual(
            pm_client.post(
                f"/api/v1/manage/sales/purchases/{pid}/correct/",
                {"reason": "اصلاح توسط مدیر غیرابرکاربر", "note": "تایید مدیر"},
                format="json",
            ).status_code,
            200,
        )

        # Group-based non-superuser manager can issue refund
        gm_client = APIClient()
        gm_client.force_authenticate(user=grp_mgr)
        self.assertEqual(
            gm_client.post(
                f"/api/v1/manage/sales/purchases/{pid}/refund/",
                {"reason": "استرداد توسط مدیر گروهی", "full_refund": True},
                format="json",
            ).status_code,
            200,
        )

    def test_r01_loyalty_eligibility_after_partial_refund_and_full_lifecycle(self):
        from apps.sales.services import reconcile_purchase_loyalty

        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)

        # 1. Partially paid purchase followed by partial refund -> MUST NOT earn a stamp
        cust_underpaid = Customer.objects.create(name="مشتری نیمه‌پرداخت", phone="09151112201")
        p_partial = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_id": cust_underpaid.pk,
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}],  # 380,000
                "payments": [{"method": "cash", "amount_toman": 190000}],
            },
            format="json",
        )
        self.assertEqual(p_partial.status_code, 201)
        p_partial_id = p_partial.data["purchase"]["id"]
        self.assertEqual(p_partial.data["purchase"]["financial_status"], "partially_paid")
        self.assertEqual(LoyaltyLedger.objects.filter(customer=cust_underpaid).count(), 0)

        pr_underpaid = mgr_client.post(
            f"/api/v1/manage/sales/purchases/{p_partial_id}/refund/",
            {"amount_toman": 50000, "reason": "استرداد جزئی پیش‌پرداخت"},
            format="json",
        )
        self.assertEqual(pr_underpaid.status_code, 200)
        self.assertEqual(pr_underpaid.data["purchase"]["financial_status"], "partially_refunded")
        self.assertEqual(pr_underpaid.data["purchase"]["remaining_balance_toman"], 190000)
        self.assertEqual(LoyaltyLedger.objects.filter(customer=cust_underpaid).count(), 0)
        cust_detail_u = self.client.get(f"/api/v1/manage/sales/customers/{cust_underpaid.pk}/")
        self.assertEqual(cust_detail_u.data["customer"]["metrics"]["loyalty_stamps"], 0)
        self.assertEqual(cust_detail_u.data["customer"]["metrics"]["successful_purchase_count"], 0)

        # 2. Fully paid purchase followed by partial refund -> preserves existing 1 stamp
        cust_paid = Customer.objects.create(name="مشتری تسویه‌شده", phone="09151112202")
        p_full = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_id": cust_paid.pk,
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}],  # 380,000
                "payments": [{"method": "pos_terminal", "amount_toman": 380000}],
            },
            format="json",
        )
        self.assertEqual(p_full.status_code, 201)
        p_full_id = p_full.data["purchase"]["id"]
        self.assertEqual(LoyaltyLedger.objects.filter(purchase_id=p_full_id).count(), 1)

        pr_paid = mgr_client.post(
            f"/api/v1/manage/sales/purchases/{p_full_id}/refund/",
            {"amount_toman": 50000, "reason": "استرداد جزئی فاکتور تسویه‌شده"},
            format="json",
        )
        self.assertEqual(pr_paid.status_code, 200)
        self.assertEqual(pr_paid.data["purchase"]["financial_status"], "partially_refunded")
        self.assertEqual(pr_paid.data["purchase"]["remaining_balance_toman"], 0)
        self.assertFalse(pr_paid.data["loyalty_stamp_reversed"])
        self.assertEqual(
            LoyaltyLedger.objects.filter(purchase_id=p_full_id).aggregate(s=Sum("delta_stamps"))["s"],
            1,
        )
        self.assertEqual(LoyaltyLedger.objects.filter(purchase_id=p_full_id).count(), 1)

        # 3. Subsequent full refund of the remaining amount -> reverses stamp to 0
        fr_paid = mgr_client.post(
            f"/api/v1/manage/sales/purchases/{p_full_id}/refund/",
            {"full_refund": True, "reason": "استرداد کامل باقیمانده"},
            format="json",
        )
        self.assertEqual(fr_paid.status_code, 200)
        self.assertEqual(fr_paid.data["purchase"]["financial_status"], "refunded")
        self.assertTrue(fr_paid.data["loyalty_stamp_reversed"])
        self.assertEqual(
            LoyaltyLedger.objects.filter(purchase_id=p_full_id).aggregate(s=Sum("delta_stamps"))["s"],
            0,
        )

        # 4. Upward correction -> reverses -1; settlement -> awards +1 again
        cust_corr = Customer.objects.create(name="مشتری اصلاح", phone="09151112203")
        p_corr = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_id": cust_corr.pk,
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [{"method": "cash", "amount_toman": 190000}],
            },
            format="json",
        )
        p_corr_id = p_corr.data["purchase"]["id"]
        self.assertEqual(
            LoyaltyLedger.objects.filter(purchase_id=p_corr_id).aggregate(s=Sum("delta_stamps"))["s"],
            1,
        )
        up_res = mgr_client.post(
            f"/api/v1/manage/sales/purchases/{p_corr_id}/correct/",
            {"reason": "افزودن آیتم", "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}]},
            format="json",
        )
        self.assertEqual(up_res.status_code, 200)
        self.assertEqual(up_res.data["loyalty_delta_stamps"], -1)
        self.assertEqual(
            LoyaltyLedger.objects.filter(purchase_id=p_corr_id).aggregate(s=Sum("delta_stamps"))["s"],
            0,
        )
        settle_res = self.client.post(
            f"/api/v1/manage/sales/purchases/{p_corr_id}/payments/",
            {"method": "cash", "amount_toman": 190000},
            format="json",
        )
        self.assertEqual(settle_res.status_code, 201)
        self.assertEqual(
            LoyaltyLedger.objects.filter(purchase_id=p_corr_id).aggregate(s=Sum("delta_stamps"))["s"],
            1,
        )

        # 5. Repeated reconciliation & retry must not duplicate ledger entries
        purchase_obj = Purchase.objects.get(pk=p_corr_id)
        before_count = LoyaltyLedger.objects.filter(purchase_id=p_corr_id).count()
        self.assertEqual(reconcile_purchase_loyalty(purchase_obj, reason="تکرار", actor=self.manager), 0)
        self.assertEqual(reconcile_purchase_loyalty(purchase_obj, reason="تکرار ۲", actor=self.manager), 0)
        self.assertEqual(LoyaltyLedger.objects.filter(purchase_id=p_corr_id).count(), before_count)

        # 6. Anonymous purchase never earns stamps across paid / partial refund / full refund
        anon_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [{"method": "cash", "amount_toman": 190000}],
            },
            format="json",
        )
        anon_id = anon_res.data["purchase"]["id"]
        mgr_client.post(
            f"/api/v1/manage/sales/purchases/{anon_id}/refund/",
            {"amount_toman": 50000, "reason": "استرداد ناشناس"},
            format="json",
        )
        self.assertEqual(LoyaltyLedger.objects.filter(purchase_id=anon_id).count(), 0)

    def test_r03_configurable_inactive_customer_threshold_and_boundaries(self):
        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)

        # Default threshold is 60 days
        settings_res = self.client.get("/api/v1/manage/sales/loyalty/settings/")
        self.assertEqual(settings_res.status_code, 200)
        self.assertEqual(settings_res.data["loyalty_settings"]["inactive_customer_days"], 60)

        # Non-manager cannot modify inactive_customer_days
        staff_patch = self.client.patch(
            "/api/v1/manage/sales/loyalty/settings/",
            {"inactive_customer_days": 45},
            format="json",
        )
        self.assertEqual(staff_patch.status_code, 403)

        # Invalid values rejected (0, negative, > 3650)
        for bad_val in (0, -5, 3651):
            bad_res = mgr_client.patch(
                "/api/v1/manage/sales/loyalty/settings/",
                {"inactive_customer_days": bad_val},
                format="json",
            )
            self.assertEqual(bad_res.status_code, 400, f"Expected 400 for inactive_customer_days={bad_val}")

        # Create customers at exact date boundaries relative to now
        now = timezone.now()
        c_59 = Customer.objects.create(name="فعال ۵۹ روزه", phone="09152220059")
        c_60 = Customer.objects.create(name="غیرفعال ۶۰ روزه", phone="09152220060")
        c_13 = Customer.objects.create(name="فعال ۱۳ روزه", phone="09152220013")
        c_15 = Customer.objects.create(name="مرزی ۱۵ روزه", phone="09152220015")

        for cust, delta_days in (
            (c_59, timedelta(days=59)),
            (c_60, timedelta(days=60, minutes=1)),
            (c_13, timedelta(days=13)),
            (c_15, timedelta(days=15)),
        ):
            r = self.client.post(
                "/api/v1/manage/sales/purchases/",
                {
                    "customer_id": cust.pk,
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "payments": [{"method": "cash", "amount_toman": 190000}],
                },
                format="json",
            )
            self.assertEqual(r.status_code, 201)
            Purchase.objects.filter(pk=r.data["purchase"]["id"]).update(created_at=now - delta_days)

        # Under default 60 days: only c_60 is inactive
        m_default = self.client.get("/api/v1/manage/sales/customers/metrics/")
        self.assertEqual(m_default.status_code, 200)
        self.assertEqual(m_default.data["summary"]["inactive_threshold_days"], 60)
        self.assertEqual(m_default.data["summary"]["inactive_customers"], 1)
        by_id_def = {c["id"]: c["metrics"] for c in m_default.data["customers"]}
        self.assertFalse(by_id_def[c_59.pk]["is_inactive"])
        self.assertTrue(by_id_def[c_60.pk]["is_inactive"])
        self.assertFalse(by_id_def[c_15.pk]["is_inactive"])
        self.assertEqual(by_id_def[c_59.pk]["inactive_threshold_days"], 60)

        # Consistency with customer list & detail endpoints
        d_60 = self.client.get(f"/api/v1/manage/sales/customers/{c_60.pk}/")
        self.assertTrue(d_60.data["customer"]["metrics"]["is_inactive"])
        d_59 = self.client.get(f"/api/v1/manage/sales/customers/{c_59.pk}/")
        self.assertFalse(d_59.data["customer"]["metrics"]["is_inactive"])

        # Manager configures threshold to 14 days
        upd = mgr_client.patch(
            "/api/v1/manage/sales/loyalty/settings/",
            {"inactive_customer_days": 14},
            format="json",
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.data["loyalty_settings"]["inactive_customer_days"], 14)

        # Under 14 days: c_13 active, c_15 / c_59 / c_60 all inactive (3 inactive)
        m_14 = self.client.get("/api/v1/manage/sales/customers/metrics/")
        self.assertEqual(m_14.status_code, 200)
        self.assertEqual(m_14.data["summary"]["inactive_threshold_days"], 14)
        self.assertEqual(m_14.data["summary"]["inactive_customers"], 3)
        by_id_14 = {c["id"]: c["metrics"] for c in m_14.data["customers"]}
        self.assertFalse(by_id_14[c_13.pk]["is_inactive"])
        self.assertTrue(by_id_14[c_15.pk]["is_inactive"])
        self.assertTrue(by_id_14[c_59.pk]["is_inactive"])
        self.assertTrue(by_id_14[c_60.pk]["is_inactive"])

        # Customer list endpoint reflects the same 14-day threshold
        list_res = self.client.get("/api/v1/manage/sales/customers/", {"phone": "09152220015"})
        self.assertEqual(list_res.status_code, 200)
        self.assertTrue(list_res.data["customers"][0]["metrics"]["is_inactive"])
        self.assertEqual(list_res.data["customers"][0]["metrics"]["inactive_threshold_days"], 14)

    def test_f04_provision_staff_sales_manager_is_non_superuser_and_idempotent(self):
        import os
        from io import StringIO
        from django.core.management import call_command

        os.environ["TEST_E2E_MGR_PW"] = "Sinadia-E2E-Manager-Pass-2026!"
        try:
            out1 = StringIO()
            call_command(
                "provision_staff",
                "--username",
                "ci_e2e_manager",
                "--password-env",
                "TEST_E2E_MGR_PW",
                "--sales-manager",
                "--update",
                stdout=out1,
            )
            # Idempotent re-run
            out2 = StringIO()
            call_command(
                "provision_staff",
                "--username",
                "ci_e2e_manager",
                "--password-env",
                "TEST_E2E_MGR_PW",
                "--sales-manager",
                "--update",
                stdout=out2,
            )
        finally:
            os.environ.pop("TEST_E2E_MGR_PW", None)

        mgr_user = User.objects.get(username="ci_e2e_manager")
        self.assertTrue(mgr_user.is_active)
        self.assertTrue(mgr_user.is_staff)
        self.assertFalse(mgr_user.is_superuser)

        mc = APIClient()
        mc.force_authenticate(user=mgr_user)
        me = mc.get("/api/v1/auth/me/")
        self.assertEqual(me.status_code, 200)
        self.assertTrue(me.data["user"]["is_manager"])
        self.assertFalse(me.data["user"]["is_superuser"])

        # Manager-only endpoints succeed; staff client is rejected with 403
        self.assertEqual(
            mc.patch("/api/v1/manage/sales/loyalty/settings/", {"inactive_customer_days": 45}, format="json").status_code,
            200,
        )
        self.assertEqual(
            self.client.patch("/api/v1/manage/sales/loyalty/settings/", {"inactive_customer_days": 30}, format="json").status_code,
            403,
        )

    def test_f06_crm_metrics_full_population_over_200_customers_and_pagination(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        now = timezone.now()
        old_dt = now - timedelta(days=75)
        recent_dt = now - timedelta(days=5)

        # Create 235 customers (> 200)
        bulk_customers = [
            Customer(name=f"مشتری {i:03d}", phone=f"0916{i:07d}", normalized_phone=f"0916{i:07d}")
            for i in range(1, 236)
        ]
        Customer.objects.bulk_create(bulk_customers)
        all_custs = list(Customer.objects.filter(normalized_phone__startswith="0916").order_by("pk"))
        self.assertEqual(len(all_custs), 235)

        # Categorize across the full 235 population (including records well past index 200):
        # - 0..29 (30 customers): inactive (1 paid purchase 75 days ago, 100k each)
        # - 30..49 (20 customers): returning & active (2 paid purchases 5 days ago, 150k each -> 300k)
        # - 50..59 (10 customers): partially paid ONLY (must NOT count as successful or inactive)
        # - 60..69 (10 customers): fully refunded ONLY (must NOT count as successful or inactive)
        # - 70..74 (5 customers): fully paid + partial refund (counts as successful, net = paid - refunded)
        # - 230..234 (5 customers past row 200!):
        #     230..233 (4 customers): inactive VIPs (75 days ago, 500k each)
        #     234 (top spender #1!): 2 paid purchases of 1,000,000 each -> 2,000,000 net spent (active, returning)
        # - Remaining customers (155): 0 purchases
        # Plus 3 anonymous paid purchases (must NOT be counted in customer totals)
        purchases_to_create = []
        p_num = 1000

        def add_p(cust, *, final, paid, refunded, remaining, fin_status, dt):
            nonlocal p_num
            p_num += 1
            purchases_to_create.append(
                Purchase(
                    purchase_number=p_num,
                    receipt_code=f"SIN-F06-{p_num}",
                    customer=cust,
                    is_anonymous=cust is None,
                    subtotal_toman=final,
                    final_payable_toman=final,
                    paid_amount_toman=paid,
                    refunded_amount_toman=refunded,
                    remaining_balance_toman=remaining,
                    financial_status=fin_status,
                    payment_method_summary=Purchase.PaymentSummary.CASH if paid else Purchase.PaymentSummary.UNPAID,
                    created_by=self.staff,
                    updated_by=self.staff,
                )
            )
            return p_num, dt

        dt_by_pnum = {}
        for c in all_custs[0:30]:
            pn, dt = add_p(c, final=100000, paid=100000, refunded=0, remaining=0, fin_status=Purchase.FinancialStatus.PAID, dt=old_dt)
            dt_by_pnum[pn] = dt
        for c in all_custs[30:50]:
            for _ in range(2):
                pn, dt = add_p(c, final=150000, paid=150000, refunded=0, remaining=0, fin_status=Purchase.FinancialStatus.PAID, dt=recent_dt)
                dt_by_pnum[pn] = dt
        for c in all_custs[50:60]:
            pn, dt = add_p(c, final=200000, paid=100000, refunded=0, remaining=100000, fin_status=Purchase.FinancialStatus.PARTIALLY_PAID, dt=old_dt)
            dt_by_pnum[pn] = dt
        for c in all_custs[60:70]:
            pn, dt = add_p(c, final=200000, paid=200000, refunded=200000, remaining=0, fin_status=Purchase.FinancialStatus.REFUNDED, dt=old_dt)
            dt_by_pnum[pn] = dt
        for c in all_custs[70:75]:
            pn, dt = add_p(c, final=200000, paid=200000, refunded=50000, remaining=0, fin_status=Purchase.FinancialStatus.PARTIALLY_REFUNDED, dt=recent_dt)
            dt_by_pnum[pn] = dt
        for c in all_custs[230:234]:
            pn, dt = add_p(c, final=500000, paid=500000, refunded=0, remaining=0, fin_status=Purchase.FinancialStatus.PAID, dt=old_dt)
            dt_by_pnum[pn] = dt
        # Top spender at index 234
        top_cust = all_custs[234]
        for _ in range(2):
            pn, dt = add_p(top_cust, final=1000000, paid=1000000, refunded=0, remaining=0, fin_status=Purchase.FinancialStatus.PAID, dt=recent_dt)
            dt_by_pnum[pn] = dt
        # 3 anonymous purchases
        for _ in range(3):
            pn, dt = add_p(None, final=120000, paid=120000, refunded=0, remaining=0, fin_status=Purchase.FinancialStatus.PAID, dt=recent_dt)
            dt_by_pnum[pn] = dt

        Purchase.objects.bulk_create(purchases_to_create)
        old_pnums = [pn for pn, dt in dt_by_pnum.items() if dt == old_dt]
        recent_pnums = [pn for pn, dt in dt_by_pnum.items() if dt == recent_dt]
        Purchase.objects.filter(purchase_number__in=old_pnums).update(created_at=old_dt)
        Purchase.objects.filter(purchase_number__in=recent_pnums).update(created_at=recent_dt)

        # Expected across ALL 235 customers:
        # - total_customers = 235
        # - inactive_customers = 30 + 4 = 34 (past-200 VIPs included!)
        # - returning_customers = 20 + 1 = 21
        # - new_customers (exactly 1 successful purchase) = 30 + 5 + 4 = 39
        with CaptureQueriesContext(connection) as ctx:
            page1 = self.client.get("/api/v1/manage/sales/customers/metrics/?page=1&page_size=20")
        self.assertEqual(page1.status_code, 200)
        self.assertLessEqual(len(ctx), 10, f"Expected constant bounded query count, got {len(ctx)}")

        s1 = page1.data["summary"]
        self.assertEqual(s1["total_customers"], 235)
        self.assertEqual(s1["inactive_customers"], 34)
        self.assertEqual(s1["returning_customers"], 21)
        self.assertEqual(s1["new_customers"], 39)
        self.assertEqual(len(page1.data["customers"]), 20)
        # Top spender (index 234, beyond old 200 cap) MUST be ranked #1
        self.assertEqual(page1.data["customers"][0]["id"], top_cust.pk)
        self.assertEqual(page1.data["customers"][0]["metrics"]["total_spent_toman"], 2000000)

        # Page 2 must preserve identical global summary
        page2 = self.client.get("/api/v1/manage/sales/customers/metrics/?page=2&page_size=20")
        self.assertEqual(page2.status_code, 200)
        self.assertEqual(page2.data["summary"], s1)
        self.assertEqual(page2.data["pagination"]["page"], 2)

        # Inactive filter across full population returns all 34 inactive customers (including past-200 VIPs ranked first)
        inact = self.client.get("/api/v1/manage/sales/customers/metrics/?status=inactive&page=1&page_size=50")
        self.assertEqual(inact.status_code, 200)
        self.assertEqual(inact.data["summary"]["inactive_customers"], 34)
        self.assertEqual(inact.data["pagination"]["total_filtered"], 34)
        self.assertEqual(len(inact.data["customers"]), 34)
        self.assertIn(all_custs[230].pk, {c["id"] for c in inact.data["customers"]})
        self.assertTrue(all(c["metrics"]["is_inactive"] for c in inact.data["customers"]))

        # Consistency with customer detail endpoint
        det = self.client.get(f"/api/v1/manage/sales/customers/{all_custs[230].pk}/")
        self.assertEqual(det.status_code, 200)
        self.assertTrue(det.data["customer"]["metrics"]["is_inactive"])
        self.assertEqual(det.data["customer"]["metrics"]["total_spent_toman"], 500000)

    def test_f07_campaign_crud_exclusions_preview_activation_and_purchase_consistency(self):
        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)

        tea_cat = MenuCategory.objects.create(name="چای و دمنوش", position=2)
        tea_item = MenuItem.objects.create(category=tea_cat, name="چای سیاه", price_toman=120000, position=99, is_available=True)

        # 1. Ordinary staff cannot create, edit, preview, or activate campaigns
        self.assertEqual(
            self.client.post(
                "/api/v1/manage/sales/campaigns/preview/",
                {"name": "تست", "scope": "purchase", "percentage": 10},
                format="json",
            ).status_code,
            403,
        )

        # 2. Manager creates a DRAFT campaign (is_active=False) with excluded_items=[latte]
        now = timezone.now()
        create_res = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {
                "name": "کمپین پاییزی قهوه",
                "description": "۲۰ درصد تخفیف روی همه آیتم‌ها به‌جز لاته",
                "scope": "purchase",
                "discount_type": "percentage",
                "percentage": 20,
                "stackable": False,
                "is_active": False,
                "excluded_items": [self.latte.pk],
                "starts_at": (now - timedelta(hours=1)).isoformat(),
                "ends_at": (now + timedelta(days=5)).isoformat(),
            },
            format="json",
        )
        self.assertEqual(create_res.status_code, 201)
        camp_id = create_res.data["campaign"]["id"]
        self.assertFalse(create_res.data["campaign"]["is_active"])
        self.assertEqual(create_res.data["campaign"]["status_code"], "inactive")

        # 3. Manager previews the draft campaign -> MUST NOT activate it, and returns exact pricing & exclusions
        sample_items = [
            {"menu_item_id": self.espresso.pk, "quantity": 1, "discount_percent": 0},  # 190,000 (eligible)
            {"menu_item_id": self.latte.pk, "quantity": 1, "discount_percent": 0},     # 255,000 (excluded)
        ]
        prev_res = mgr_client.post(
            "/api/v1/manage/sales/campaigns/preview/",
            {"campaign_id": camp_id, "sample_items": sample_items},
            format="json",
        )
        self.assertEqual(prev_res.status_code, 200)
        prev = prev_res.data["preview"]
        self.assertTrue(prev["can_activate"])
        self.assertFalse(DiscountCampaign.objects.get(pk=camp_id).is_active)  # Preview NEVER activates!
        inelig_ids = {it["id"]: it["reason_code"] for it in prev["ineligible_items"]}
        self.assertEqual(inelig_ids.get(self.latte.pk), "excluded_item")
        # 20% of 190,000 = 38,000; latte (255,000) excluded -> final = 445,000 - 38,000 = 407,000
        self.assertEqual(prev["sample_calculation"]["subtotal_toman"], 445000)
        self.assertEqual(prev["sample_calculation"]["total_discount_toman"], 38000)
        self.assertEqual(prev["sample_calculation"]["final_payable_toman"], 407000)

        # 4. Draft campaign cannot be applied to a purchase before explicit activation
        draft_purchase = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": sample_items,
                "campaign_id": camp_id,
                "payments": [{"method": "cash", "amount_toman": 407000}],
            },
            format="json",
        )
        self.assertEqual(draft_purchase.status_code, 400)

        # 5. Manager explicitly activates campaign with signed preview_token -> purchase matches preview EXACTLY
        act_res = mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{camp_id}/",
            {"is_active": True, "preview_token": prev["preview_token"]},
            format="json",
        )
        self.assertEqual(act_res.status_code, 200)
        self.assertTrue(act_res.data["campaign"]["is_active"])
        self.assertEqual(act_res.data["campaign"]["status_code"], "active")

        live_purchase = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": sample_items,
                "campaign_id": camp_id,
                "payments": [{"method": "cash", "amount_toman": 407000}],
            },
            format="json",
        )
        self.assertEqual(live_purchase.status_code, 201)
        p_data = live_purchase.data["purchase"]
        self.assertEqual(p_data["total_discount_toman"], prev["sample_calculation"]["total_discount_toman"])
        self.assertEqual(p_data["final_payable_toman"], prev["sample_calculation"]["final_payable_toman"])
        self.assertEqual(p_data["discount_details"]["campaign_name"], "کمپین پاییزی قهوه")

        # 6. Non-stackable campaign rejects manual purchase discount
        stack_rej = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "campaign_id": camp_id,
                "purchase_discount_percent": 10,
            },
            format="json",
        )
        self.assertEqual(stack_rej.status_code, 400)

        # 7. Editing or deactivating campaign does NOT rewrite historical purchase
        edit_res = mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{camp_id}/",
            {"percentage": 50, "is_active": False},
            format="json",
        )
        self.assertEqual(edit_res.status_code, 200)
        hist = Purchase.objects.get(pk=p_data["id"])
        self.assertEqual(hist.total_discount_toman, 38000)
        self.assertEqual(hist.final_payable_toman, 407000)

        # 8. Expired campaign cannot be activated & fixed_toman + stackable campaign works
        exp_camp = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {
                "name": "کمپین منقضی",
                "scope": "purchase",
                "discount_type": "fixed_toman",
                "fixed_amount_toman": 30000,
                "is_active": False,
                "starts_at": (now - timedelta(days=5)).isoformat(),
                "ends_at": (now - timedelta(days=1)).isoformat(),
            },
            format="json",
        )
        self.assertEqual(exp_camp.status_code, 201)
        exp_id = exp_camp.data["campaign"]["id"]
        exp_prev = mgr_client.post(
            "/api/v1/manage/sales/campaigns/preview/",
            {"campaign_id": exp_id},
            format="json",
        )
        self.assertFalse(exp_prev.data["preview"]["can_activate"])
        self.assertEqual(
            mgr_client.patch(f"/api/v1/manage/sales/campaigns/{exp_id}/", {"is_active": True}, format="json").status_code,
            400,
        )

        # Fixed-toman stackable campaign excluding tea_cat (created as draft -> preview -> activate)
        fixed_camp = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {
                "name": "کد ۳۰ هزار تومانی",
                "scope": "purchase",
                "discount_type": "fixed_toman",
                "fixed_amount_toman": 30000,
                "stackable": True,
                "excluded_categories": [tea_cat.pk],
            },
            format="json",
        )
        self.assertEqual(fixed_camp.status_code, 201)
        fixed_id = fixed_camp.data["campaign"]["id"]
        fixed_prev = mgr_client.post(
            "/api/v1/manage/sales/campaigns/preview/",
            {"campaign_id": fixed_id},
            format="json",
        )
        self.assertEqual(fixed_prev.status_code, 200)
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{fixed_id}/",
                {"is_active": True, "preview_token": fixed_prev.data["preview"]["preview_token"]},
                format="json",
            ).status_code,
            200,
        )
        fixed_p = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [
                    {"menu_item_id": self.espresso.pk, "quantity": 1},  # 190k eligible
                    {"menu_item_id": tea_item.pk, "quantity": 1},       # 120k excluded by category
                ],
                "campaign_id": fixed_id,
                "purchase_discount_percent": 10,  # 10% of 310k = 31k + 30k fixed = 61k
                "settlement_mode": "cash",
            },
            format="json",
        )
        self.assertEqual(fixed_p.status_code, 201)
        self.assertEqual(fixed_p.data["purchase"]["total_discount_toman"], 61000)
        self.assertEqual(fixed_p.data["purchase"]["final_payable_toman"], 249000)

    def test_f08_stackable_campaign_with_exclusions_manual_discount_attribution(self):
        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)

        elig_item = MenuItem.objects.create(category=self.cat, name="آیتم مشمول ۲۰۰هزار", price_toman=200000, position=101, is_available=True)
        excl_item = MenuItem.objects.create(category=self.cat, name="آیتم مستثنی ۳۰۰هزار", price_toman=300000, position=102, is_available=True)

        # 1. Stackable 20% purchase campaign excluding excl_item + 10% manual purchase discount
        # Subtotal = 500,000; manual 10% = 50,000; manual on eligible (200,000) = 20,000;
        # remaining campaign base = 200,000 - 20,000 = 180,000; campaign 20% = 36,000 (NOT 30,000!).
        # Total discount = 50,000 + 36,000 = 86,000; final payable = 414,000.
        c_pct = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {
                "name": "کمپین تجمیعی ۲۰٪",
                "scope": "purchase",
                "discount_type": "percentage",
                "percentage": 20,
                "stackable": True,
                "excluded_items": [excl_item.pk],
            },
            format="json",
        )
        self.assertEqual(c_pct.status_code, 201)
        cid_pct = c_pct.data["campaign"]["id"]
        sample_items = [
            {"menu_item_id": elig_item.pk, "quantity": 1, "discount_percent": 0},
            {"menu_item_id": excl_item.pk, "quantity": 1, "discount_percent": 0},
        ]
        prev_pct = mgr_client.post(
            "/api/v1/manage/sales/campaigns/preview/",
            {"campaign_id": cid_pct, "sample_items": sample_items, "purchase_discount_percent": 10},
            format="json",
        )
        self.assertEqual(prev_pct.status_code, 200)
        sc = prev_pct.data["preview"]["sample_calculation"]
        self.assertEqual(sc["subtotal_toman"], 500000)
        self.assertEqual(sc["total_discount_toman"], 86000)
        self.assertEqual(sc["final_payable_toman"], 414000)
        self.assertEqual(sc["discount_details"]["manual_purchase_discount_toman"], 50000)
        self.assertEqual(sc["discount_details"]["manual_discount_on_campaign_eligible_toman"], 20000)
        self.assertEqual(sc["discount_details"]["campaign_discount_toman"], 36000)

        act_pct = mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid_pct}/",
            {"is_active": True, "preview_token": prev_pct.data["preview"]["preview_token"]},
            format="json",
        )
        self.assertEqual(act_pct.status_code, 200)

        live_pct = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": sample_items,
                "campaign_id": cid_pct,
                "purchase_discount_percent": 10,
                "payments": [{"method": "cash", "amount_toman": 414000}],
            },
            format="json",
        )
        self.assertEqual(live_pct.status_code, 201)
        self.assertEqual(live_pct.data["purchase"]["total_discount_toman"], 86000)
        self.assertEqual(live_pct.data["purchase"]["final_payable_toman"], 414000)
        self.assertEqual(live_pct.data["purchase"]["discount_details"]["campaign_discount_toman"], 36000)

        # 2. Fixed-toman stackable campaign where excluded manual discount previously wiped out eligible base
        # Eligible = 100,000, Excluded = 400,000, Manual 20% (= 100,000 total, 20,000 on eligible), Fixed = 90,000.
        # Remaining eligible base = 100,000 - 20,000 = 80,000 -> campaign = min(80,000, 90,000) = 80,000 (NOT 0!).
        # Total discount = 100,000 + 80,000 = 180,000; final = 320,000.
        elig_100 = MenuItem.objects.create(category=self.cat, name="آیتم مشمول ۱۰۰هزار", price_toman=100000, position=103, is_available=True)
        excl_400 = MenuItem.objects.create(category=self.cat, name="آیتم مستثنی ۴۰۰هزار", price_toman=400000, position=104, is_available=True)
        c_fix = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {
                "name": "کمپین ثابت ۹۰هزار تجمیعی",
                "scope": "purchase",
                "discount_type": "fixed_toman",
                "fixed_amount_toman": 90000,
                "stackable": True,
                "excluded_items": [excl_400.pk],
            },
            format="json",
        )
        cid_fix = c_fix.data["campaign"]["id"]
        fix_items = [
            {"menu_item_id": elig_100.pk, "quantity": 1, "discount_percent": 0},
            {"menu_item_id": excl_400.pk, "quantity": 1, "discount_percent": 0},
        ]
        prev_fix = mgr_client.post(
            "/api/v1/manage/sales/campaigns/preview/",
            {"campaign_id": cid_fix, "sample_items": fix_items, "purchase_discount_percent": 20},
            format="json",
        )
        self.assertEqual(prev_fix.status_code, 200)
        self.assertEqual(prev_fix.data["preview"]["sample_calculation"]["total_discount_toman"], 180000)
        self.assertEqual(prev_fix.data["preview"]["sample_calculation"]["final_payable_toman"], 320000)
        self.assertEqual(prev_fix.data["preview"]["sample_calculation"]["discount_details"]["campaign_discount_toman"], 80000)

        mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid_fix}/",
            {"is_active": True, "preview_token": prev_fix.data["preview"]["preview_token"]},
            format="json",
        )
        live_fix = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": fix_items,
                "campaign_id": cid_fix,
                "purchase_discount_percent": 20,
                "settlement_mode": "cash",
            },
            format="json",
        )
        self.assertEqual(live_fix.status_code, 201)
        self.assertEqual(live_fix.data["purchase"]["total_discount_toman"], 180000)
        self.assertEqual(live_fix.data["purchase"]["final_payable_toman"], 320000)

        # 3. Non-stackable campaign still rejects manual purchase discount
        c_ns = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {"name": "غیرتجمیعی", "scope": "purchase", "percentage": 15, "stackable": False},
            format="json",
        )
        cid_ns = c_ns.data["campaign"]["id"]
        p_ns = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid_ns}, format="json")
        mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid_ns}/",
            {"is_active": True, "preview_token": p_ns.data["preview"]["preview_token"]},
            format="json",
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/manage/sales/purchases/",
                {"items": [{"menu_item_id": elig_item.pk, "quantity": 1}], "campaign_id": cid_ns, "purchase_discount_percent": 5},
                format="json",
            ).status_code,
            400,
        )

    def test_f09_mandatory_preview_draft_creation_active_edit_deactivation_and_stale_token(self):
        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)
        other_mgr = User.objects.create_user(
            username="second_mgr",
            password="SecondMgrPassword!123",
            is_staff=True,
            is_superuser=True,
        )
        other_client = APIClient()
        other_client.force_authenticate(user=other_mgr)

        # 1. Direct active creation rejected with 400
        direct_active = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {"name": "مستقیم فعال", "scope": "purchase", "percentage": 10, "is_active": True},
            format="json",
        )
        self.assertEqual(direct_active.status_code, 400)
        self.assertEqual(DiscountCampaign.objects.filter(name="مستقیم فعال").count(), 0)

        # 2. POST without is_active creates inactive draft
        draft = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {"name": "پیش‌نویس امن", "scope": "purchase", "percentage": 10},
            format="json",
        )
        self.assertEqual(draft.status_code, 201)
        cid = draft.data["campaign"]["id"]
        self.assertFalse(draft.data["campaign"]["is_active"])

        # 3. Activation without preview_token, with forged token, or with another manager's token is rejected
        self.assertEqual(
            mgr_client.patch(f"/api/v1/manage/sales/campaigns/{cid}/", {"is_active": True}, format="json").status_code,
            400,
        )
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": "forged-token"},
                format="json",
            ).status_code,
            400,
        )
        other_prev = other_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": other_prev.data["preview"]["preview_token"]},
                format="json",
            ).status_code,
            400,
        )

        # 4. Valid preview -> explicit activation succeeds
        prev1 = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        token1 = prev1.data["preview"]["preview_token"]
        self.assertTrue(bool(token1))
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": token1},
                format="json",
            ).status_code,
            200,
        )
        self.assertTrue(DiscountCampaign.objects.get(pk=cid).is_active)

        # 5. Editing active campaign while keeping is_active=True is rejected
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"percentage": 25, "is_active": True},
                format="json",
            ).status_code,
            400,
        )
        self.assertEqual(DiscountCampaign.objects.get(pk=cid).percentage, 10)

        # 6. Editing active campaign transitions it safely into inactive draft
        edit_active = mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid}/",
            {"percentage": 25},
            format="json",
        )
        self.assertEqual(edit_active.status_code, 200)
        self.assertFalse(edit_active.data["campaign"]["is_active"])
        self.assertTrue(edit_active.data["deactivated_for_repreview"])
        self.assertEqual(DiscountCampaign.objects.get(pk=cid).percentage, 25)

        # 7. Stale token1 from before the edit CANNOT reactivate the changed campaign
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": token1},
                format="json",
            ).status_code,
            400,
        )

        # 8. Fresh preview -> new token2 activates updated version cleanly
        prev2 = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        token2 = prev2.data["preview"]["preview_token"]
        self.assertNotEqual(token1, token2)
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": token2},
                format="json",
            ).status_code,
            200,
        )
        self.assertTrue(DiscountCampaign.objects.get(pk=cid).is_active)

        # 9. Ordinary staff blocked on create/edit/preview/activate
        self.assertEqual(
            self.client.post("/api/v1/manage/sales/campaigns/", {"name": "کارمند", "percentage": 5}, format="json").status_code,
            403,
        )
        self.assertEqual(
            self.client.patch(f"/api/v1/manage/sales/campaigns/{cid}/", {"is_active": False}, format="json").status_code,
            403,
        )

    def test_f10_campaign_preview_full_catalog_over_200_products(self):
        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)

        # Bulk-create 225 additional products (total >= 228, well past old 200 cap)
        bulk_items = [
            MenuItem(
                category=self.cat,
                name=f"محصول کاتالوگ {i:03d}",
                price_toman=150000 + (i * 100),
                position=200 + i,
                is_available=True,
            )
            for i in range(1, 226)
        ]
        MenuItem.objects.bulk_create(bulk_items)
        target_item = MenuItem.objects.get(position=425)  # 225th added item (well past first 200!)

        create_res = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {
                "name": "کمپین محصول شماره ۲۲۵",
                "scope": "product",
                "discount_type": "percentage",
                "percentage": 20,
                "included_items": [target_item.pk],
            },
            format="json",
        )
        self.assertEqual(create_res.status_code, 201)
        cid = create_res.data["campaign"]["id"]

        prev_res = mgr_client.post(
            "/api/v1/manage/sales/campaigns/preview/",
            {"campaign_id": cid},
            format="json",
        )
        self.assertEqual(prev_res.status_code, 200)
        prev = prev_res.data["preview"]
        self.assertGreaterEqual(prev["catalog_total_count"], 228)
        self.assertEqual(prev["eligible_count"], 1)
        self.assertEqual(prev["ineligible_count"], prev["catalog_total_count"] - 1)
        self.assertEqual(prev["display_limit"], 20)
        self.assertTrue(prev["ineligible_items_truncated"])
        self.assertFalse(prev["eligible_items_truncated"])
        self.assertTrue(prev["can_activate"])
        self.assertEqual(prev["eligible_items"][0]["id"], target_item.pk)

        act_res = mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid}/",
            {"is_active": True, "preview_token": prev["preview_token"]},
            format="json",
        )
        self.assertEqual(act_res.status_code, 200)

        live_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": target_item.pk, "quantity": 1}],
                "campaign_id": cid,
                "settlement_mode": "pos_terminal",
            },
            format="json",
        )
        self.assertEqual(live_res.status_code, 201)
        self.assertEqual(
            live_res.data["purchase"]["total_discount_toman"],
            prev["sample_calculation"]["total_discount_toman"],
        )
        self.assertEqual(
            live_res.data["purchase"]["final_payable_toman"],
            prev["sample_calculation"]["final_payable_toman"],
        )

    def test_f12_purchase_correction_preserves_immutable_campaign_snapshot(self):
        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)
        cust = Customer.objects.create(name="مشتری اصلاح کمپین", phone="09158881212")

        def create_and_activate(payload: dict) -> int:
            c_res = mgr_client.post("/api/v1/manage/sales/campaigns/", payload, format="json")
            self.assertEqual(c_res.status_code, 201)
            cid = c_res.data["campaign"]["id"]
            p_res = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
            self.assertEqual(p_res.status_code, 200)
            a_res = mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": p_res.data["preview"]["preview_token"]},
                format="json",
            )
            self.assertEqual(a_res.status_code, 200)
            return cid

        # 1. Fixed-Toman purchase-level campaign (50,000 off) -> paid (190k - 50k = 140k) -> qty corrected to 2 (380k - 50k = 330k)
        # Also covers #4 (edit/deactivate), #5 (deleted campaign), #6 (audit log deltas), #7 (balance/status), #8 (loyalty)
        fixed_cid = create_and_activate(
            {
                "name": "تخفیف ثابت ۵۰ هزار",
                "scope": "purchase",
                "discount_type": "fixed_toman",
                "fixed_amount_toman": 50000,
            }
        )
        p1_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_id": cust.pk,
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "campaign_id": fixed_cid,
                "payments": [{"method": "cash", "amount_toman": 140000}],
            },
            format="json",
        )
        self.assertEqual(p1_res.status_code, 201)
        p1_id = p1_res.data["purchase"]["id"]
        self.assertEqual(p1_res.data["purchase"]["final_payable_toman"], 140000)
        self.assertEqual(p1_res.data["purchase"]["total_discount_toman"], 50000)
        self.assertIsNotNone(p1_res.data["purchase"]["campaign_snapshot"])
        self.assertEqual(LoyaltyLedger.objects.filter(purchase_id=p1_id).aggregate(s=Sum("delta_stamps"))["s"], 1)

        # Edit, deactivate, AND DELETE the campaign from DB before correcting the historical purchase!
        mgr_client.patch(f"/api/v1/manage/sales/campaigns/{fixed_cid}/", {"fixed_amount_toman": 5000}, format="json")
        DiscountCampaign.objects.filter(pk=fixed_cid).delete()
        self.assertEqual(DiscountCampaign.objects.filter(pk=fixed_cid).count(), 0)

        corr1 = mgr_client.post(
            f"/api/v1/manage/sales/purchases/{p1_id}/correct/",
            {
                "reason": "افزایش تعداد اسپرسو پس از حذف کمپین",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}],
            },
            format="json",
        )
        self.assertEqual(corr1.status_code, 200)
        c1_p = corr1.data["purchase"]
        # 2 * 190,000 = 380,000; original 50,000 fixed campaign preserved -> final = 330,000; paid = 140,000; remaining = 190,000
        self.assertEqual(c1_p["subtotal_toman"], 380000)
        self.assertEqual(c1_p["total_discount_toman"], 50000)
        self.assertEqual(c1_p["final_payable_toman"], 330000)
        self.assertEqual(c1_p["remaining_balance_toman"], 190000)
        self.assertEqual(c1_p["financial_status"], "partially_paid")
        self.assertEqual(corr1.data["loyalty_delta_stamps"], -1)
        self.assertEqual(LoyaltyLedger.objects.filter(purchase_id=p1_id).aggregate(s=Sum("delta_stamps"))["s"], 0)

        # Audit log before/after snapshot & delta
        audit = PurchaseAuditLog.objects.filter(purchase_id=p1_id, action=PurchaseAuditLog.Action.CORRECTED).last()
        self.assertIsNotNone(audit)
        self.assertEqual(audit.before_snapshot["final_payable_toman"], 140000)
        self.assertEqual(audit.after_snapshot["final_payable_toman"], 330000)
        self.assertEqual(audit.amount_delta_toman, 190000)

        # Settle remaining 190,000 -> paid & loyalty +1 restored
        settle1 = self.client.post(
            f"/api/v1/manage/sales/purchases/{p1_id}/payments/",
            {"method": "pos_terminal", "amount_toman": 190000},
            format="json",
        )
        self.assertEqual(settle1.status_code, 201)
        self.assertEqual(settle1.data["purchase"]["financial_status"], "paid")
        self.assertEqual(LoyaltyLedger.objects.filter(purchase_id=p1_id).aggregate(s=Sum("delta_stamps"))["s"], 1)

        # 2. Percentage purchase-level campaign (20%) with excluded product (latte) -> correction preserves exclusion!
        pct_cid = create_and_activate(
            {
                "name": "تخفیف ۲۰٪ به‌جز لاته",
                "scope": "purchase",
                "discount_type": "percentage",
                "percentage": 20,
                "excluded_items": [self.latte.pk],
            }
        )
        p2_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [
                    {"menu_item_id": self.espresso.pk, "quantity": 1},  # 190k eligible -> 38k off
                    {"menu_item_id": self.latte.pk, "quantity": 1},     # 255k excluded -> 0 off
                ],
                "campaign_id": pct_cid,
                "payments": [{"method": "cash", "amount_toman": 407000}],
            },
            format="json",
        )
        self.assertEqual(p2_res.status_code, 201)
        p2_id = p2_res.data["purchase"]["id"]
        self.assertEqual(p2_res.data["purchase"]["final_payable_toman"], 407000)

        # Deactivate campaign, then correct to 2 espressos + 1 latte:
        # Eligible = 380k -> 20% = 76k; excluded latte = 255k -> subtotal 635k, final = 559k (NOT 20% of 635k!)
        mgr_client.patch(f"/api/v1/manage/sales/campaigns/{pct_cid}/", {"is_active": False}, format="json")
        corr2 = mgr_client.post(
            f"/api/v1/manage/sales/purchases/{p2_id}/correct/",
            {
                "reason": "افزودن اسپرسو دوم با حفظ استثنای لاته",
                "items": [
                    {"menu_item_id": self.espresso.pk, "quantity": 2},
                    {"menu_item_id": self.latte.pk, "quantity": 1},
                ],
            },
            format="json",
        )
        self.assertEqual(corr2.status_code, 200)
        self.assertEqual(corr2.data["purchase"]["subtotal_toman"], 635000)
        self.assertEqual(corr2.data["purchase"]["total_discount_toman"], 76000)
        self.assertEqual(corr2.data["purchase"]["final_payable_toman"], 559000)

        # 3. Fixed-Toman product-level campaign (30,000 off espresso) -> correction preserves per-unit discount!
        prod_cid = create_and_activate(
            {
                "name": "تخفیف ۳۰هزار اسپرسو",
                "scope": "product",
                "discount_type": "fixed_toman",
                "fixed_amount_toman": 30000,
                "included_items": [self.espresso.pk],
            }
        )
        p3_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "campaign_id": prod_cid,
                "payments": [{"method": "cash", "amount_toman": 160000}],
            },
            format="json",
        )
        self.assertEqual(p3_res.status_code, 201)
        p3_id = p3_res.data["purchase"]["id"]
        self.assertEqual(p3_res.data["purchase"]["final_payable_toman"], 160000)

        corr3 = mgr_client.post(
            f"/api/v1/manage/sales/purchases/{p3_id}/correct/",
            {
                "reason": "تغییر تعداد اسپرسو به ۲ عدد",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}],
            },
            format="json",
        )
        self.assertEqual(corr3.status_code, 200)
        # 2 * (190,000 - 30,000) = 320,000; total discount = 60,000
        self.assertEqual(corr3.data["purchase"]["total_discount_toman"], 60000)
        self.assertEqual(corr3.data["purchase"]["final_payable_toman"], 320000)

        # 9. Backward compatibility: legacy purchase with campaign_snapshot=None remains correctable
        p_legacy = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "purchase_discount_percent": 10,
                "payments": [{"method": "cash", "amount_toman": 171000}],
            },
            format="json",
        )
        self.assertEqual(p_legacy.status_code, 201)
        p_leg_id = p_legacy.data["purchase"]["id"]
        self.assertIsNone(p_legacy.data["purchase"]["campaign_snapshot"])
        corr_leg = mgr_client.post(
            f"/api/v1/manage/sales/purchases/{p_leg_id}/correct/",
            {
                "reason": "اصلاح خرید قدیمی بدون کمپین",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}],
            },
            format="json",
        )
        self.assertEqual(corr_leg.status_code, 200)
        # 10% of 380,000 = 38,000 -> final = 342,000
        self.assertEqual(corr_leg.data["purchase"]["total_discount_toman"], 38000)
        self.assertEqual(corr_leg.data["purchase"]["final_payable_toman"], 342000)

    def test_f13_preview_token_catalog_binding_and_single_use_replay_protection(self):
        from apps.sales.services import extract_campaign_spec, verify_campaign_preview_token

        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)
        other_mgr = User.objects.create_user(
            username="f13_other_mgr",
            password="OtherMgrPassword!123",
            is_staff=True,
            is_superuser=True,
        )
        other_client = APIClient()
        other_client.force_authenticate(user=other_mgr)

        alt_cat = MenuCategory.objects.create(name="دسته جایگزین F13", position=50)

        c_res = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {"name": "کمپین F13", "scope": "purchase", "percentage": 15},
            format="json",
        )
        self.assertEqual(c_res.status_code, 201)
        cid = c_res.data["campaign"]["id"]

        # 2. Product price change after preview -> old token rejected
        prev_price = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        tok_price = prev_price.data["preview"]["preview_token"]
        self.espresso.price_toman = 210000
        self.espresso.save(update_fields=["price_toman"])
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": tok_price},
                format="json",
            ).status_code,
            400,
        )

        # 3. Product category change after preview -> old token rejected
        prev_cat = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        tok_cat = prev_cat.data["preview"]["preview_token"]
        self.latte.category = alt_cat
        self.latte.save(update_fields=["category"])
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": tok_cat},
                format="json",
            ).status_code,
            400,
        )

        # 4. Inclusion/exclusion state change after preview -> old token rejected
        prev_exc = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        tok_exc = prev_exc.data["preview"]["preview_token"]
        mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid}/",
            {"excluded_items": [self.latte.pk]},
            format="json",
        )
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": tok_exc},
                format="json",
            ).status_code,
            400,
        )

        # 6, 7, 8. Expired token, another manager's token, tampered token -> all rejected
        prev_valid = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        tok_valid = prev_valid.data["preview"]["preview_token"]
        camp_obj = DiscountCampaign.objects.get(pk=cid)
        ok_expired, _ = verify_campaign_preview_token(
            token=tok_valid,
            spec=extract_campaign_spec(camp_obj),
            manager_user_id=self.manager.pk,
            expected_nonce=camp_obj.last_preview_nonce,
            already_consumed=camp_obj.last_preview_consumed,
            max_age=-1,
        )
        self.assertFalse(ok_expired)
        self.assertEqual(
            other_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": tok_valid},
                format="json",
            ).status_code,
            400,
        )
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": tok_valid + "tampered"},
                format="json",
            ).status_code,
            400,
        )

        # 1 & 5. Fresh preview after catalog/rule modifications -> activation succeeds
        act_ok = mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid}/",
            {"is_active": True, "preview_token": tok_valid},
            format="json",
        )
        self.assertEqual(act_ok.status_code, 200)
        self.assertTrue(DiscountCampaign.objects.get(pk=cid).is_active)

        # 10. Single-use replay rejection: deactivate campaign, then replay tok_valid -> MUST be rejected (400)!
        self.assertEqual(
            mgr_client.patch(f"/api/v1/manage/sales/campaigns/{cid}/", {"is_active": False}, format="json").status_code,
            200,
        )
        replay_res = mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid}/",
            {"is_active": True, "preview_token": tok_valid},
            format="json",
        )
        self.assertEqual(replay_res.status_code, 400)
        self.assertFalse(DiscountCampaign.objects.get(pk=cid).is_active)

    def test_f14_catalog_fingerprint_covers_position_price_category_availability_and_category_attrs(self):
        from apps.sales.services import compute_catalog_fingerprint

        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)

        # 1. Unchanged catalog produces identical fingerprint
        fp0 = compute_catalog_fingerprint()
        self.assertEqual(fp0, compute_catalog_fingerprint())

        # Create draft campaign & obtain preview token before reorder
        c_res = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {"name": "کمپین F14", "scope": "purchase", "percentage": 15},
            format="json",
        )
        self.assertEqual(c_res.status_code, 201)
        cid = c_res.data["campaign"]["id"]
        prev0 = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        tok0 = prev0.data["preview"]["preview_token"]

        # 2. Reordering MenuItem positions changes fingerprint and invalidates tok0
        reorder_res = mgr_client.post(
            "/api/v1/manage/menu-items/reorder/",
            {"ids": [self.cake.pk, self.latte.pk, self.espresso.pk]},
            format="json",
        )
        self.assertEqual(reorder_res.status_code, 200)
        fp_pos = compute_catalog_fingerprint()
        self.assertNotEqual(fp_pos, fp0)
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": tok0},
                format="json",
            ).status_code,
            400,
        )

        # Fresh preview after position change succeeds
        prev_pos = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        self.assertEqual(
            mgr_client.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": prev_pos.data["preview"]["preview_token"]},
                format="json",
            ).status_code,
            200,
        )

        # 3. Price change changes fingerprint
        self.espresso.price_toman = 205000
        self.espresso.save(update_fields=["price_toman"])
        fp_price = compute_catalog_fingerprint()
        self.assertNotEqual(fp_price, fp_pos)

        # 4. Category change changes fingerprint
        alt_cat = MenuCategory.objects.create(name="دسته جدید F14", position=2)
        self.latte.category = alt_cat
        self.latte.save(update_fields=["category"])
        fp_cat = compute_catalog_fingerprint()
        self.assertNotEqual(fp_cat, fp_price)

        # 5. Availability change changes fingerprint
        self.cake.is_available = False
        self.cake.save(update_fields=["is_available"])
        fp_avail = compute_catalog_fingerprint()
        self.assertNotEqual(fp_avail, fp_cat)

        # 6. Category attribute (name & position) changes fingerprint
        alt_cat.name = "دسته تغییرنام‌یافته F14"
        alt_cat.save(update_fields=["name"])
        fp_cat_name = compute_catalog_fingerprint()
        self.assertNotEqual(fp_cat_name, fp_avail)

        cat_reorder = mgr_client.post(
            "/api/v1/manage/menu-categories/reorder/",
            {"ids": [alt_cat.pk, self.cat.pk]},
            format="json",
        )
        self.assertEqual(cat_reorder.status_code, 200)
        fp_cat_pos = compute_catalog_fingerprint()
        self.assertNotEqual(fp_cat_pos, fp_cat_name)

    def test_pr09_sec01_sales_no_store_and_data01_purchase_pagination_over_100(self):
        # SEC-01: Cache-Control: no-store on success and error responses across sales endpoints
        anon = APIClient()
        anon_res = anon.get("/api/v1/manage/sales/purchases/")
        self.assertEqual(anon_res.status_code, 403)
        self.assertEqual(anon_res["Cache-Control"], "no-store")

        bad_page = self.client.get("/api/v1/manage/sales/purchases/?page=0")
        self.assertEqual(bad_page.status_code, 400)
        self.assertEqual(bad_page["Cache-Control"], "no-store")

        bad_size = self.client.get("/api/v1/manage/sales/purchases/?page_size=101")
        self.assertEqual(bad_size.status_code, 400)
        self.assertEqual(bad_size["Cache-Control"], "no-store")

        bad_dates = self.client.get("/api/v1/manage/sales/purchases/?date_from=2026-12-25&date_to=2026-12-20")
        self.assertEqual(bad_dates.status_code, 400)
        self.assertEqual(bad_dates["Cache-Control"], "no-store")

        not_found = self.client.get("/api/v1/manage/sales/purchases/999999/")
        self.assertEqual(not_found.status_code, 404)
        self.assertEqual(not_found["Cache-Control"], "no-store")

        # DATA-01: Create 105 purchases and verify pagination beyond 100 + date range filters
        now = timezone.now()
        bulk_rows = []
        for idx in range(1, 106):
            bulk_rows.append(
                Purchase(
                    purchase_number=idx,
                    receipt_code=f"SN-{idx:06d}",
                    is_anonymous=True,
                    financial_status=Purchase.FinancialStatus.PAID,
                    payment_method_summary=Purchase.PaymentSummary.CASH,
                    subtotal_toman=100000,
                    final_payable_toman=100000,
                    paid_amount_toman=100000,
                    remaining_balance_toman=0,
                    created_by=self.staff,
                    updated_by=self.staff,
                )
            )
        Purchase.objects.bulk_create(bulk_rows)

        p1 = self.client.get("/api/v1/manage/sales/purchases/?page=1&page_size=25")
        self.assertEqual(p1.status_code, 200)
        self.assertEqual(p1["Cache-Control"], "no-store")
        self.assertEqual(p1.data["pagination"]["total_filtered"], 105)
        self.assertEqual(p1.data["pagination"]["total_pages"], 5)
        self.assertEqual(len(p1.data["purchases"]), 25)

        p5 = self.client.get("/api/v1/manage/sales/purchases/?page=5&page_size=25")
        self.assertEqual(p5.status_code, 200)
        self.assertEqual(len(p5.data["purchases"]), 5)

        # Date-range filtering (ISO today returns all 105; past date returns 0)
        today_iso = timezone.localdate(now).isoformat()
        same_day = self.client.get(f"/api/v1/manage/sales/purchases/?date_from={today_iso}&date_to={today_iso}")
        self.assertEqual(same_day.status_code, 200)
        self.assertEqual(same_day.data["pagination"]["total_filtered"], 105)

        past_day = self.client.get("/api/v1/manage/sales/purchases/?date_from=2020-01-01&date_to=2020-01-02")
        self.assertEqual(past_day.status_code, 200)
        self.assertEqual(past_day.data["pagination"]["total_filtered"], 0)
        self.assertEqual(len(past_day.data["purchases"]), 0)

    def test_pr_a1_explicit_settlement_modes_campaign_and_idempotency(self):
        """PR-A1: Explicit settlement_mode (cash/pos_terminal/card_to_card/unpaid), campaigns, validation & idempotency."""
        items_in = [{"menu_item_id": self.espresso.pk, "quantity": 1}]  # 190,000 Toman

        # 1-3. Full settlement for each explicit payment method (non-campaign)
        for method in ("cash", "pos_terminal", "card_to_card"):
            res = self.client.post(
                "/api/v1/manage/sales/purchases/",
                {
                    "items": items_in,
                    "settlement_mode": method,
                    "final_payable_toman": 1,  # Must be ignored by authoritative server pricing
                },
                format="json",
            )
            self.assertEqual(res.status_code, 201, res.data)
            p = res.data["purchase"]
            self.assertEqual(p["final_payable_toman"], 190000)
            self.assertEqual(p["paid_amount_toman"], 190000)
            self.assertEqual(p["remaining_balance_toman"], 0)
            self.assertEqual(p["financial_status"], "paid")
            self.assertEqual(p["payment_method_summary"], method)
            self.assertEqual(len(p["payments"]), 1)
            self.assertEqual(p["payments"][0]["method"], method)
            self.assertEqual(p["payments"][0]["amount_toman"], 190000)

        # 4. Explicit unpaid checkout creates 0 payment rows
        unpaid_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {"items": items_in, "settlement_mode": "unpaid"},
            format="json",
        )
        self.assertEqual(unpaid_res.status_code, 201, unpaid_res.data)
        up = unpaid_res.data["purchase"]
        self.assertEqual(up["financial_status"], "unpaid")
        self.assertEqual(up["payment_method_summary"], "unpaid")
        self.assertEqual(up["paid_amount_toman"], 0)
        self.assertEqual(up["remaining_balance_toman"], 190000)
        self.assertEqual(len(up["payments"]), 0)

        # 5-6. Campaign (10% off 190,000 -> 171,000) + each settlement mode + unpaid
        campaign = DiscountCampaign.objects.create(
            name="کمپین ۱۰٪ نوروز",
            scope=DiscountCampaign.Scope.PURCHASE,
            discount_type=DiscountCampaign.DiscountType.PERCENTAGE,
            percentage=10,
            is_active=True,
        )
        for method in ("cash", "pos_terminal", "card_to_card"):
            cres = self.client.post(
                "/api/v1/manage/sales/purchases/",
                {"items": items_in, "campaign_id": campaign.pk, "settlement_mode": method},
                format="json",
            )
            self.assertEqual(cres.status_code, 201, cres.data)
            cp = cres.data["purchase"]
            self.assertEqual(cp["final_payable_toman"], 171000)
            self.assertEqual(cp["paid_amount_toman"], 171000)
            self.assertEqual(cp["remaining_balance_toman"], 0)
            self.assertEqual(cp["financial_status"], "paid")
            self.assertEqual(cp["payment_method_summary"], method)
            self.assertEqual(len(cp["payments"]), 1)
            self.assertEqual(cp["payments"][0]["amount_toman"], 171000)

        camp_unpaid = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {"items": items_in, "campaign_id": campaign.pk, "settlement_mode": "unpaid"},
            format="json",
        )
        self.assertEqual(camp_unpaid.status_code, 201, camp_unpaid.data)
        self.assertEqual(camp_unpaid.data["purchase"]["final_payable_toman"], 171000)
        self.assertEqual(camp_unpaid.data["purchase"]["paid_amount_toman"], 0)
        self.assertEqual(camp_unpaid.data["purchase"]["financial_status"], "unpaid")
        self.assertEqual(len(camp_unpaid.data["purchase"]["payments"]), 0)

        # 7-9. Empty or contradictory settlement payloads rejected with 400
        empty_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {"items": items_in, "payments": []},
            format="json",
        )
        self.assertEqual(empty_res.status_code, 400)

        omitted_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {"items": items_in, "campaign_id": campaign.pk},
            format="json",
        )
        self.assertEqual(omitted_res.status_code, 400)

        contradictory_paid = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": items_in,
                "settlement_mode": "cash",
                "payments": [{"method": "cash", "amount_toman": 190000}],
            },
            format="json",
        )
        self.assertEqual(contradictory_paid.status_code, 400)

        contradictory_unpaid = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": items_in,
                "settlement_mode": "unpaid",
                "payments": [{"method": "cash", "amount_toman": 100000}],
            },
            format="json",
        )
        self.assertEqual(contradictory_unpaid.status_code, 400)

        # 10. Split-payment regression (no settlement_mode, explicit payments)
        split_res = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": items_in,
                "payments": [
                    {"method": "cash", "amount_toman": 90000},
                    {"method": "pos_terminal", "amount_toman": 100000},
                ],
            },
            format="json",
        )
        self.assertEqual(split_res.status_code, 201, split_res.data)
        self.assertEqual(split_res.data["purchase"]["financial_status"], "paid")
        self.assertEqual(split_res.data["purchase"]["payment_method_summary"], "mixed")

        # 11-12. Idempotency replay on identical settlement_mode, 409 conflict on changed settlement_mode
        idem_first = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": items_in,
                "campaign_id": campaign.pk,
                "settlement_mode": "cash",
                "idempotency_key": "pr-a1-idem-001",
            },
            format="json",
        )
        self.assertEqual(idem_first.status_code, 201)
        idem_replay = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": items_in,
                "campaign_id": campaign.pk,
                "settlement_mode": "cash",
                "idempotency_key": "pr-a1-idem-001",
            },
            format="json",
        )
        self.assertEqual(idem_replay.status_code, 200)
        self.assertTrue(idem_replay.data["idempotent_replay"])
        self.assertEqual(idem_replay.data["purchase"]["id"], idem_first.data["purchase"]["id"])

        for conflict_mode in ("pos_terminal", "unpaid"):
            idem_conflict = self.client.post(
                "/api/v1/manage/sales/purchases/",
                {
                    "items": items_in,
                    "campaign_id": campaign.pk,
                    "settlement_mode": conflict_mode,
                    "idempotency_key": "pr-a1-idem-001",
                },
                format="json",
            )
            self.assertEqual(idem_conflict.status_code, 409)

        # 13. Permission & CSRF enforcement regression
        anon = APIClient()
        self.assertIn(
            anon.post(
                "/api/v1/manage/sales/purchases/",
                {"items": items_in, "settlement_mode": "cash"},
                format="json",
            ).status_code,
            (401, 403),
        )
        csrf_client = APIClient(enforce_csrf_checks=True)
        csrf_client.force_authenticate(user=self.staff)
        # Session auth enforces CSRF on unsafe POST
        csrf_client.force_authenticate(user=None)
        csrf_client.force_login(self.staff)
        no_csrf = csrf_client.post(
            "/api/v1/manage/sales/purchases/",
            {"items": items_in, "settlement_mode": "cash"},
            format="json",
        )
        self.assertEqual(no_csrf.status_code, 403)

    def test_pr_a1_zero_payable_100_percent_discount_settlement(self):
        """100%-discounted zero-payable purchases succeed cleanly under explicit settlement modes with 0 payment rows."""
        mgr_client = APIClient()
        mgr_client.force_authenticate(user=self.manager)
        camp_res = mgr_client.post(
            "/api/v1/manage/sales/campaigns/",
            {
                "name": "کمپین ۱۰۰٪ رایگان تست",
                "scope": "purchase",
                "discount_type": "percentage",
                "percentage": 100,
                "is_active": False,
            },
            format="json",
        )
        self.assertEqual(camp_res.status_code, 201)
        cid = camp_res.data["campaign"]["id"]
        preview = mgr_client.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        self.assertEqual(preview.status_code, 200)
        act = mgr_client.patch(
            f"/api/v1/manage/sales/campaigns/{cid}/",
            {"is_active": True, "preview_token": preview.data["preview"]["preview_token"]},
            format="json",
        )
        self.assertEqual(act.status_code, 200)

        for mode in ("cash", "unpaid"):
            res = self.client.post(
                "/api/v1/manage/sales/purchases/",
                {
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "campaign_id": cid,
                    "settlement_mode": mode,
                },
                format="json",
            )
            self.assertEqual(res.status_code, 201, res.data)
            purchase = res.data["purchase"]
            self.assertEqual(purchase["final_payable_toman"], 0)
            self.assertEqual(purchase["paid_amount_toman"], 0)
            self.assertEqual(purchase["remaining_balance_toman"], 0)
            self.assertEqual(purchase["financial_status"], "paid")
            self.assertEqual(len(purchase["payments"]), 0)
            # Zero-paid purchase must reject phantom refunds
            refund_res = mgr_client.post(
                f"/api/v1/manage/sales/purchases/{purchase['id']}/refund/",
                {"amount_toman": 1000, "method": "cash", "reason": "phantom refund check"},
                format="json",
            )
            self.assertEqual(refund_res.status_code, 400)

    def test_aud001_rejected_purchase_never_commits_customer_or_partial_records(self):
        """AUD-001: Rejected purchase requests (400/404) must never leak orphaned or duplicate Customer rows."""
        from datetime import timedelta
        from django.utils import timezone
        from apps.sales.models import LoyaltyLedger, PurchaseAuditLog

        inactive_camp = DiscountCampaign.objects.create(
            name="کمپین غیرفعال AUD001",
            scope=DiscountCampaign.Scope.PURCHASE,
            discount_type=DiscountCampaign.DiscountType.PERCENTAGE,
            percentage=15,
            is_active=False,
        )
        expired_camp = DiscountCampaign.objects.create(
            name="کمپین منقضی AUD001",
            scope=DiscountCampaign.Scope.PURCHASE,
            discount_type=DiscountCampaign.DiscountType.PERCENTAGE,
            percentage=10,
            is_active=True,
            ends_at=timezone.now() - timedelta(days=1),
        )
        non_stack_camp = DiscountCampaign.objects.create(
            name="کمپین غیرتجمیعی AUD001",
            scope=DiscountCampaign.Scope.PURCHASE,
            discount_type=DiscountCampaign.DiscountType.PERCENTAGE,
            percentage=10,
            stackable=False,
            is_active=True,
        )

        def snapshot_counts():
            return (
                Customer.objects.count(),
                Purchase.objects.count(),
                PurchasePayment.objects.count(),
                LoyaltyLedger.objects.count(),
                PurchaseAuditLog.objects.count(),
            )

        base_counts = snapshot_counts()

        # 6.1 New phone customer + overpayment -> 400, zero writes committed
        r1 = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_name": "مشتری تلفن اضافه پرداخت",
                "customer_phone": "09158887766",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [{"method": "cash", "amount_toman": 999999}],
            },
            format="json",
        )
        self.assertEqual(r1.status_code, 400)
        self.assertEqual(snapshot_counts(), base_counts)

        # 6.2 Name-only customer + overpayment -> 400, zero writes committed
        r2 = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_name": "مشتری فقط نام اضافه پرداخت",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [{"method": "pos_terminal", "amount_toman": 999999}],
            },
            format="json",
        )
        self.assertEqual(r2.status_code, 400)
        self.assertEqual(snapshot_counts(), base_counts)

        # 6.3 Inactive campaign repeated twice (both phone and name-only) -> 400, zero customers / zero duplicates
        for _ in range(2):
            r3a = self.client.post(
                "/api/v1/manage/sales/purchases/",
                {
                    "customer_name": "مشتری کمپین غیرفعال",
                    "customer_phone": "09157776655",
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "campaign_id": inactive_camp.pk,
                    "settlement_mode": "cash",
                },
                format="json",
            )
            self.assertEqual(r3a.status_code, 400)
            r3b = self.client.post(
                "/api/v1/manage/sales/purchases/",
                {
                    "customer_name": "مشتری نام‌دار تکراری AUD001",
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "campaign_id": inactive_camp.pk,
                    "settlement_mode": "cash",
                },
                format="json",
            )
            self.assertEqual(r3b.status_code, 400)
        self.assertEqual(snapshot_counts(), base_counts)

        # 6.4 Expired campaign + non-stackable conflict + nonexistent campaign
        for bad_payload, expected_code in [
            (
                {
                    "customer_name": "مشتری منقضی",
                    "customer_phone": "09156665544",
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "campaign_id": expired_camp.pk,
                    "settlement_mode": "cash",
                },
                400,
            ),
            (
                {
                    "customer_name": "مشتری غیرتجمیعی",
                    "customer_phone": "09155554433",
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "purchase_discount_percent": 5,
                    "campaign_id": non_stack_camp.pk,
                    "settlement_mode": "cash",
                },
                400,
            ),
            (
                {
                    "customer_name": "مشتری کمپین ناموجود",
                    "customer_phone": "09154443322",
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "campaign_id": 999999,
                    "settlement_mode": "cash",
                },
                404,
            ),
        ]:
            res = self.client.post("/api/v1/manage/sales/purchases/", bad_payload, format="json")
            self.assertEqual(res.status_code, expected_code)
            self.assertEqual(snapshot_counts(), base_counts)

        # 6.5 Negative payment, contradictory settlement + payments, empty payments
        for bad_pay in [
            {
                "customer_name": "مشتری منفی",
                "customer_phone": "09153332211",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [{"method": "cash", "amount_toman": -5000}],
            },
            {
                "customer_name": "مشتری متناقض",
                "customer_phone": "09152221100",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "settlement_mode": "cash",
                "payments": [{"method": "cash", "amount_toman": 10000}],
            },
            {
                "customer_name": "مشتری مبهم",
                "customer_phone": "09151110099",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "payments": [],
            },
        ]:
            res = self.client.post("/api/v1/manage/sales/purchases/", bad_pay, format="json")
            self.assertEqual(res.status_code, 400)
            self.assertEqual(snapshot_counts(), base_counts)

        # 6.6 Valid purchases still work cleanly for new phone, name-only, and existing customer
        ok_phone = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_name": "مشتری معتبر تلفن",
                "customer_phone": "09158887766",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "settlement_mode": "cash",
            },
            format="json",
        )
        self.assertEqual(ok_phone.status_code, 201, ok_phone.data)
        self.assertEqual(Customer.objects.filter(normalized_phone="09158887766").count(), 1)

        ok_name = self.client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_name": "مشتری معتبر فقط نام",
                "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                "settlement_mode": "pos_terminal",
            },
            format="json",
        )
        self.assertEqual(ok_name.status_code, 201, ok_name.data)
        self.assertEqual(Customer.objects.filter(name="مشتری معتبر فقط نام").count(), 1)


class SalesConcurrencyIdempotencyTests(TransactionTestCase):
    """Genuine multi-threaded PostgreSQL concurrency tests for F-01 idempotency safety."""

    def setUp(self) -> None:
        self.staff = User.objects.create_user(
            username="conc_staff",
            password="ConcStaffPassword!123",
            is_staff=True,
            is_superuser=False,
        )
        self.cat = MenuCategory.objects.create(name="قهوه همزمان", position=1)
        self.espresso = MenuItem.objects.create(
            category=self.cat,
            name="اسپرسو",
            price_toman=190000,
            position=1,
            is_available=True,
        )

    def test_f01_concurrent_identical_purchase_and_payment_requests(self):
        # 1. Two genuinely simultaneous identical purchase requests with same idempotency_key
        barrier = threading.Barrier(2)
        payload = {
            "items": [{"menu_item_id": self.espresso.pk, "quantity": 2}],
            "payments": [{"method": "cash", "amount_toman": 190000}],
            "idempotency_key": "concurrent-purchase-key-001",
        }

        def send_purchase():
            connections.close_all()
            c = APIClient()
            c.force_authenticate(user=self.staff)
            barrier.wait(timeout=5)
            try:
                res = c.post("/api/v1/manage/sales/purchases/", payload, format="json")
                return res.status_code, res.data.get("idempotent_replay"), res.data.get("purchase", {}).get("id")
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(send_purchase)
            f2 = pool.submit(send_purchase)
            r1, r2 = f1.result(), f2.result()

        statuses = sorted([r1[0], r2[0]])
        self.assertEqual(statuses, [200, 201], f"Expected one 201 and one 200 replay, got {(r1, r2)}")
        self.assertEqual(r1[2], r2[2])
        self.assertEqual(Purchase.objects.count(), 1)
        pid = r1[2]

        # 2. Two genuinely simultaneous identical settlement payment requests with same idempotency_key
        pay_barrier = threading.Barrier(2)
        pay_payload = {
            "method": "pos_terminal",
            "amount_toman": 190000,
            "idempotency_key": "concurrent-payment-key-001",
        }

        def send_payment():
            connections.close_all()
            c = APIClient()
            c.force_authenticate(user=self.staff)
            pay_barrier.wait(timeout=5)
            try:
                res = c.post(f"/api/v1/manage/sales/purchases/{pid}/payments/", pay_payload, format="json")
                return res.status_code, res.data.get("idempotent_replay")
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            p1 = pool.submit(send_payment)
            p2 = pool.submit(send_payment)
            pr1, pr2 = p1.result(), p2.result()

        self.assertEqual(sorted([pr1[0], pr2[0]]), [200, 201], f"Expected one 201 and one 200 replay, got {(pr1, pr2)}")
        self.assertEqual(PurchasePayment.objects.filter(purchase_id=pid).count(), 2)

        # 3. Same payment idempotency_key with different payload -> 409 Conflict, DB intact
        c = APIClient()
        c.force_authenticate(user=self.staff)
        conflict_pay = c.post(
            f"/api/v1/manage/sales/purchases/{pid}/payments/",
            {"method": "cash", "amount_toman": 50000, "idempotency_key": "concurrent-payment-key-001"},
            format="json",
        )
        self.assertEqual(conflict_pay.status_code, 409)
        self.assertEqual(PurchasePayment.objects.filter(purchase_id=pid).count(), 2)
        refreshed = Purchase.objects.get(pk=pid)
        self.assertEqual(refreshed.paid_amount_toman, 380000)
        self.assertEqual(refreshed.financial_status, Purchase.FinancialStatus.PAID)

    def test_r02_concurrent_customer_create_and_phone_patch_integrity_safety(self):
        # 1. Two genuinely simultaneous POST /customers/ with the same normalized phone
        create_barrier = threading.Barrier(2)

        def create_customer(phone_raw: str, name: str):
            connections.close_all()
            c = APIClient()
            c.force_authenticate(user=self.staff)
            create_barrier.wait(timeout=5)
            try:
                res = c.post(
                    "/api/v1/manage/sales/customers/",
                    {"name": name, "phone": phone_raw},
                    format="json",
                )
                return res.status_code, res.data.get("existing"), res.data.get("customer", {}).get("id")
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(create_customer, "0915-999-8877", "مشتری همزمان ۱")
            f2 = pool.submit(create_customer, "09159998877", "مشتری همزمان ۲")
            r1, r2 = f1.result(), f2.result()

        self.assertEqual(sorted([r1[0], r2[0]]), [200, 201], f"Expected one 201 and one 200 existing, got {(r1, r2)}")
        self.assertEqual(sorted([r1[1], r2[1]]), [False, True])
        self.assertEqual(r1[2], r2[2])
        self.assertEqual(Customer.objects.filter(normalized_phone="09159998877").count(), 1)

        # 2. Two genuinely simultaneous PATCH /customers/<id>/ trying to claim the same new phone
        mgr = User.objects.create_user(
            username="conc_mgr",
            password="ConcMgrPassword!123",
            is_staff=True,
            is_superuser=True,
        )
        c_a = Customer.objects.create(name="مشتری الف", phone="09151000001")
        c_b = Customer.objects.create(name="مشتری ب", phone="09151000002")
        patch_barrier = threading.Barrier(2)

        def patch_customer(cid: int):
            connections.close_all()
            c = APIClient()
            c.force_authenticate(user=mgr)
            patch_barrier.wait(timeout=5)
            try:
                res = c.patch(
                    f"/api/v1/manage/sales/customers/{cid}/",
                    {"phone": "09150001122"},
                    format="json",
                )
                return res.status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=2) as pool:
            p1 = pool.submit(patch_customer, c_a.pk)
            p2 = pool.submit(patch_customer, c_b.pk)
            s1, s2 = p1.result(), p2.result()

        self.assertEqual(sorted([s1, s2]), [200, 400], f"Expected one 200 and one 400 conflict, got {(s1, s2)}")
        self.assertEqual(Customer.objects.filter(normalized_phone="09150001122").count(), 1)

    def test_f15_catalog_consistency_lock_scenarios_a_b_c(self):
        import time
        from unittest.mock import patch
        from django.db import connection, transaction as db_tx
        from apps.catalog import manage_views as catalog_manage_views
        from apps.catalog.locks import acquire_catalog_consistency_lock
        from apps.sales import views as sales_views

        self.assertEqual(
            connection.vendor,
            "postgresql",
            "F-15 advisory lock-wait proof requires a real PostgreSQL backend.",
        )

        def get_current_backend_pid() -> int:
            with connection.cursor() as cur:
                cur.execute("SELECT pg_backend_pid()")
                row = cur.fetchone()
                self.assertIsNotNone(row, "Failed to read pg_backend_pid() from PostgreSQL")
                return int(row[0])

        def wait_for_pg_lock_wait(target_pid: int, timeout_s: float = 5.0) -> tuple[str | None, str | None, str | None]:
            """Observe PostgreSQL pg_stat_activity on an independent observer connection until target_pid waits on Lock."""
            obs_conn = connection.get_new_connection(connection.get_connection_params())
            try:
                obs_conn.autocommit = True
                with obs_conn.cursor() as obs_cur:
                    obs_cur.execute("SELECT pg_backend_pid()")
                    obs_pid = int(obs_cur.fetchone()[0])
                    self.assertNotEqual(
                        obs_pid,
                        target_pid,
                        "Observer must use an independent PostgreSQL backend session.",
                    )
                    deadline = time.monotonic() + timeout_s
                    last_row = None
                    while time.monotonic() < deadline:
                        obs_cur.execute(
                            "SELECT state, wait_event_type, wait_event "
                            "FROM pg_stat_activity "
                            "WHERE pid = %s",
                            [target_pid],
                        )
                        last_row = obs_cur.fetchone()
                        if last_row is not None and last_row[1] == "Lock":
                            return last_row[0], last_row[1], last_row[2]
                        time.sleep(0.02)
                    self.fail(
                        f"Timed out after {timeout_s:.1f}s waiting for PostgreSQL backend pid={target_pid} "
                        f"to enter wait_event_type='Lock' in pg_stat_activity; last_row={last_row!r}"
                    )
            finally:
                obs_conn.close()

        mgr = User.objects.create_user(
            username="f15_mgr",
            password="F15MgrPassword!123",
            is_staff=True,
            is_superuser=True,
        )
        mc = APIClient()
        mc.force_authenticate(user=mgr)

        # Create draft campaign
        c_res = mc.post(
            "/api/v1/manage/sales/campaigns/",
            {"name": "کمپین همزمان F15", "scope": "purchase", "percentage": 15},
            format="json",
        )
        self.assertEqual(c_res.status_code, 201)
        cid = c_res.data["campaign"]["id"]

        # === Scenario A: PostgreSQL pg_stat_activity Lock-Wait Proof — Catalog mutation wins lock first ===
        prev_a = mc.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        tok_a = prev_a.data["preview"]["preview_token"]

        writer_holds_lock = threading.Event()
        activation_at_lock = threading.Event()
        activation_completed = threading.Event()
        activation_pid_box: dict[str, int | None] = {"pid": None}
        events_a: list[str] = []
        orig_sales_lock = sales_views.acquire_catalog_consistency_lock

        def tracked_activation_lock():
            activation_pid_box["pid"] = get_current_backend_pid()
            events_a.append("activation_reaching_lock")
            activation_at_lock.set()
            return orig_sales_lock()

        def catalog_writer_first():
            connections.close_all()
            try:
                with db_tx.atomic():
                    acquire_catalog_consistency_lock()
                    writer_pid = get_current_backend_pid()
                    events_a.append("writer_acquired")
                    writer_holds_lock.set()
                    got_signal = activation_at_lock.wait(timeout=5)
                    self.assertTrue(got_signal, "Activation thread never reached catalog lock acquisition")
                    competing_pid = activation_pid_box["pid"]
                    self.assertIsNotNone(competing_pid, "Activation thread did not expose its PostgreSQL backend PID")
                    self.assertNotEqual(competing_pid, writer_pid, "Activation must use its own PostgreSQL connection")
                    # Observe real PostgreSQL lock wait on an independent observer connection BEFORE releasing lock
                    obs_state, obs_wait_type, obs_wait_event = wait_for_pg_lock_wait(competing_pid, timeout_s=5.0)
                    self.assertEqual(obs_wait_type, "Lock")
                    self.assertEqual(obs_wait_event, "advisory")
                    self.assertEqual(obs_state, "active")
                    events_a.append("activation_observed_pg_lock_wait")
                    self.assertFalse(
                        activation_completed.is_set(),
                        "Activation must not complete while catalog writer holds the advisory lock",
                    )
                    MenuItem.objects.filter(pk=self.espresso.pk).update(price_toman=230000)
                    events_a.append("writer_committing")
            finally:
                writer_holds_lock.set()
                connections.close_all()

        def activation_second():
            connections.close_all()
            c = APIClient()
            c.force_authenticate(user=mgr)
            try:
                got_writer = writer_holds_lock.wait(timeout=5)
                self.assertTrue(got_writer, "Writer thread never signaled lock acquisition")
                res = c.patch(
                    f"/api/v1/manage/sales/campaigns/{cid}/",
                    {"is_active": True, "preview_token": tok_a},
                    format="json",
                )
                events_a.append(f"activation_{res.status_code}")
                activation_completed.set()
                return res.status_code
            finally:
                activation_at_lock.set()
                connections.close_all()

        with patch.object(sales_views, "acquire_catalog_consistency_lock", side_effect=tracked_activation_lock):
            with ThreadPoolExecutor(max_workers=2) as pool:
                fa = pool.submit(catalog_writer_first)
                fb = pool.submit(activation_second)
                fa.result()
                act_status_a = fb.result()

        self.assertEqual(act_status_a, 400, f"Expected 400 after concurrent catalog mutation, events={events_a}")
        self.assertEqual(
            events_a,
            [
                "writer_acquired",
                "activation_reaching_lock",
                "activation_observed_pg_lock_wait",
                "writer_committing",
                "activation_400",
            ],
        )
        self.assertFalse(DiscountCampaign.objects.get(pk=cid).is_active)

        # Fresh preview succeeds after catalog change
        prev_a2 = mc.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        self.assertEqual(
            mc.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": prev_a2.data["preview"]["preview_token"]},
                format="json",
            ).status_code,
            200,
        )
        # Deactivate to prepare Scenario B
        self.assertEqual(
            mc.patch(f"/api/v1/manage/sales/campaigns/{cid}/", {"is_active": False}, format="json").status_code,
            200,
        )

        # === Scenario B: PostgreSQL pg_stat_activity Lock-Wait Proof — Activation wins lock first, writer waits ===
        prev_b = mc.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        tok_b = prev_b.data["preview"]["preview_token"]

        act_holds_lock = threading.Event()
        writer_at_lock = threading.Event()
        writer_completed = threading.Event()
        writer_pid_box: dict[str, int | None] = {"pid": None}
        events_b: list[str] = []
        orig_build_preview = sales_views.build_campaign_preview
        orig_catalog_lock = catalog_manage_views.acquire_catalog_consistency_lock

        def tracked_writer_lock():
            writer_pid_box["pid"] = get_current_backend_pid()
            events_b.append("writer_reaching_lock")
            writer_at_lock.set()
            return orig_catalog_lock()

        def paused_preview(*args, **kwargs):
            act_pid = get_current_backend_pid()
            events_b.append("activation_holds_lock")
            act_holds_lock.set()
            got_writer_signal = writer_at_lock.wait(timeout=5)
            self.assertTrue(got_writer_signal, "Catalog writer thread never reached catalog lock acquisition")
            competing_pid = writer_pid_box["pid"]
            self.assertIsNotNone(competing_pid, "Catalog writer thread did not expose its PostgreSQL backend PID")
            self.assertNotEqual(competing_pid, act_pid, "Catalog writer must use its own PostgreSQL connection")
            # Observe real PostgreSQL lock wait on an independent observer connection BEFORE releasing lock
            obs_state, obs_wait_type, obs_wait_event = wait_for_pg_lock_wait(competing_pid, timeout_s=5.0)
            self.assertEqual(obs_wait_type, "Lock")
            self.assertEqual(obs_wait_event, "advisory")
            self.assertEqual(obs_state, "active")
            events_b.append("writer_observed_pg_lock_wait")
            self.assertFalse(
                writer_completed.is_set(),
                "Catalog writer must remain blocked while activation holds the advisory lock",
            )
            return orig_build_preview(*args, **kwargs)

        def activation_first():
            connections.close_all()
            c = APIClient()
            c.force_authenticate(user=mgr)
            try:
                res = c.patch(
                    f"/api/v1/manage/sales/campaigns/{cid}/",
                    {"is_active": True, "preview_token": tok_b},
                    format="json",
                )
                events_b.append(f"activation_{res.status_code}")
                return res.status_code
            finally:
                act_holds_lock.set()
                connections.close_all()

        def catalog_writer_second():
            connections.close_all()
            c = APIClient()
            c.force_authenticate(user=mgr)
            try:
                got_act = act_holds_lock.wait(timeout=5)
                self.assertTrue(got_act, "Activation thread never signaled lock acquisition")
                res = c.patch(
                    f"/api/v1/manage/menu-items/{self.espresso.pk}/",
                    {"price_toman": 245000},
                    format="json",
                )
                events_b.append(f"writer_{res.status_code}")
                writer_completed.set()
                return res.status_code
            finally:
                writer_at_lock.set()
                connections.close_all()

        with patch.object(sales_views, "build_campaign_preview", side_effect=paused_preview), patch.object(
            catalog_manage_views, "acquire_catalog_consistency_lock", side_effect=tracked_writer_lock
        ):
            with ThreadPoolExecutor(max_workers=2) as pool:
                f_act = pool.submit(activation_first)
                f_wrt = pool.submit(catalog_writer_second)
                st_act = f_act.result()
                st_wrt = f_wrt.result()

        self.assertEqual(st_act, 200)
        self.assertEqual(st_wrt, 200)
        self.assertEqual(
            events_b,
            [
                "activation_holds_lock",
                "writer_reaching_lock",
                "writer_observed_pg_lock_wait",
                "activation_200",
                "writer_200",
            ],
        )
        self.assertTrue(DiscountCampaign.objects.get(pk=cid).is_active)
        self.assertEqual(MenuItem.objects.get(pk=self.espresso.pk).price_toman, 245000)

        # === Scenario C: Genuine transaction rollback AFTER real serializer.save() writes to PostgreSQL ===
        mc.patch(f"/api/v1/manage/sales/campaigns/{cid}/", {"is_active": False}, format="json")
        prev_c = mc.post("/api/v1/manage/sales/campaigns/preview/", {"campaign_id": cid}, format="json")
        tok_c = prev_c.data["preview"]["preview_token"]

        orig_save = sales_views.DiscountCampaignSerializer.save
        save_executed_before_raise = False

        def save_then_fail(serializer_self, *args, **kwargs):
            nonlocal save_executed_before_raise
            saved_obj = orig_save(serializer_self, *args, **kwargs)
            # Confirm real DB write occurred inside the uncommitted transaction before raising
            in_tx = DiscountCampaign.objects.get(pk=cid)
            self.assertTrue(in_tx.is_active)
            self.assertTrue(in_tx.last_preview_consumed)
            save_executed_before_raise = True
            raise RuntimeError("controlled-rollback-after-save")

        with patch.object(sales_views.DiscountCampaignSerializer, "save", save_then_fail):
            with self.assertRaises(RuntimeError):
                mc.patch(
                    f"/api/v1/manage/sales/campaigns/{cid}/",
                    {"is_active": True, "preview_token": tok_c},
                    format="json",
                )

        self.assertTrue(save_executed_before_raise, "Original serializer.save() must have executed before rollback")

        # Fresh DB reads prove full PostgreSQL rollback (no partial activation or consumed nonce)
        camp_after_fail = DiscountCampaign.objects.get(pk=cid)
        self.assertFalse(camp_after_fail.is_active)
        self.assertFalse(camp_after_fail.last_preview_consumed)

        # Valid retry with same tok_c succeeds and consumes nonce exactly once
        retry_res = mc.patch(
            f"/api/v1/manage/sales/campaigns/{cid}/",
            {"is_active": True, "preview_token": tok_c},
            format="json",
        )
        self.assertEqual(retry_res.status_code, 200)
        camp_after_retry = DiscountCampaign.objects.get(pk=cid)
        self.assertTrue(camp_after_retry.is_active)
        self.assertTrue(camp_after_retry.last_preview_consumed)

        # Deactivating and replaying tok_c is rejected (nonce consumed exactly once)
        self.assertEqual(
            mc.patch(f"/api/v1/manage/sales/campaigns/{cid}/", {"is_active": False}, format="json").status_code,
            200,
        )
        self.assertEqual(
            mc.patch(
                f"/api/v1/manage/sales/campaigns/{cid}/",
                {"is_active": True, "preview_token": tok_c},
                format="json",
            ).status_code,
            400,
        )

    def test_aud001_concurrent_rejected_purchases_leave_zero_customers(self):
        """AUD-001 (PG concurrency): 5 simultaneous rejected purchases with new customers commit zero rows."""
        from concurrent.futures import ThreadPoolExecutor
        from django.db import close_old_connections

        inactive = DiscountCampaign.objects.create(
            name="کمپین همزمان غیرفعال AUD001",
            scope=DiscountCampaign.Scope.PURCHASE,
            discount_type=DiscountCampaign.DiscountType.PERCENTAGE,
            percentage=15,
            is_active=False,
        )
        before_customers = Customer.objects.count()
        before_purchases = Purchase.objects.count()
        barrier = threading.Barrier(5)

        def worker(idx: int):
            close_old_connections()
            cli = APIClient()
            cli.force_authenticate(user=self.staff)
            barrier.wait(timeout=10)
            payload = (
                {
                    "customer_name": f"مشتری همزمان {idx}",
                    "customer_phone": f"0915900000{idx}",
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "payments": [{"method": "cash", "amount_toman": 999999}],
                }
                if idx % 2 == 0
                else {
                    "customer_name": "مشتری همزمان تکراری",
                    "items": [{"menu_item_id": self.espresso.pk, "quantity": 1}],
                    "campaign_id": inactive.pk,
                    "settlement_mode": "cash",
                }
            )
            res = cli.post("/api/v1/manage/sales/purchases/", payload, format="json")
            close_old_connections()
            return res.status_code

        with ThreadPoolExecutor(max_workers=5) as ex:
            statuses = list(ex.map(worker, range(5)))

        self.assertEqual(statuses, [400, 400, 400, 400, 400])
        self.assertEqual(Customer.objects.count(), before_customers)
        self.assertEqual(Purchase.objects.count(), before_purchases)


class PurchaseVoidAPITests(TestCase):
    """PR-A2 / SYS-P2-06A: Auditable unpaid purchase voiding and exclusion invariants."""

    def setUp(self):
        self.staff = User.objects.create_user(username="void_staff", password="p", is_staff=True)
        self.manager = User.objects.create_user(username="void_mgr", password="p", is_staff=True)
        perm = Permission.objects.get(codename="manage_sales_financials")
        self.manager.user_permissions.add(perm)

        self.cat = MenuCategory.objects.create(name="قهوه ابطال", position=1)
        self.item = MenuItem.objects.create(
            category=self.cat,
            name="اسپرسو ابطال",
            price_toman=120_000,
            position=1,
            is_available=True,
        )
        self.staff_client = APIClient()
        self.staff_client.force_authenticate(user=self.staff)
        self.manager_client = APIClient()
        self.manager_client.force_authenticate(user=self.manager)

    def _create_purchase(self, settlement_mode="unpaid", payments=None):
        payload = {
            "customer_name": "مشتری ابطال",
            "customer_phone": "09151112233",
            "items": [{"menu_item_id": self.item.pk, "quantity": 2}],
        }
        if payments is not None:
            payload["payments"] = payments
        else:
            payload["settlement_mode"] = settlement_mode
        res = self.staff_client.post("/api/v1/manage/sales/purchases/", payload, format="json")
        self.assertEqual(res.status_code, 201, res.data)
        return res.data["purchase"]

    def test_manager_can_void_unpaid_purchase_and_all_downstream_mutators_reject(self):
        p = self._create_purchase(settlement_mode="unpaid")
        pid = p["id"]
        self.assertEqual(p["financial_status"], "unpaid")
        self.assertEqual(p["final_payable_toman"], 240_000)

        # Non-manager staff receives 403
        res_403 = self.staff_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/void/",
            {"reason": "انصراف مشتری پیش از پرداخت"},
            format="json",
        )
        self.assertEqual(res_403.status_code, 403)

        # Short/empty reason receives 400
        res_short = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/void/",
            {"reason": "بد"},
            format="json",
        )
        self.assertEqual(res_short.status_code, 400)

        # Manager void succeeds
        res = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/void/",
            {"reason": "انصراف مشتری پیش از پرداخت"},
            format="json",
        )
        self.assertEqual(res.status_code, 200, res.data)
        vp = res.data["purchase"]
        self.assertEqual(vp["financial_status"], "voided")
        self.assertEqual(vp["remaining_balance_toman"], 0)
        self.assertEqual(vp["current_revision"], 2)

        logs = list(PurchaseAuditLog.objects.filter(purchase_id=pid).order_by("pk"))
        self.assertEqual(logs[-1].action, PurchaseAuditLog.Action.VOIDED)
        self.assertEqual(logs[-1].amount_delta_toman, -240_000)
        self.assertEqual(logs[-1].reason, "انصراف مشتری پیش از پرداخت")
        self.assertEqual(logs[-1].before_snapshot["financial_status"], "unpaid")
        self.assertEqual(logs[-1].after_snapshot["financial_status"], "voided")

        # Double void rejected 400
        res_dup = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/void/",
            {"reason": "تلاش مجدد برای ابطال"},
            format="json",
        )
        self.assertEqual(res_dup.status_code, 400)

        # Adding payment to voided purchase rejected 400
        res_pay = self.staff_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/payments/",
            {"method": "cash", "amount_toman": 100_000},
            format="json",
        )
        self.assertEqual(res_pay.status_code, 400)

        # Correcting voided purchase rejected 400
        res_corr = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {"reason": "تلاش اصلاح فاکتور باطل‌شده", "note": "تست"},
            format="json",
        )
        self.assertEqual(res_corr.status_code, 400)

        # Refunding voided purchase rejected 400
        res_ref = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/refund/",
            {"reason": "تلاش استرداد فاکتور باطل‌شده", "full_refund": True},
            format="json",
        )
        self.assertEqual(res_ref.status_code, 400)

    def test_paid_and_partially_paid_purchases_cannot_be_voided(self):
        paid_p = self._create_purchase(settlement_mode="pos_terminal")
        res_paid = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{paid_p['id']}/void/",
            {"reason": "تلاش ابطال فاکتور پرداخت‌شده"},
            format="json",
        )
        self.assertEqual(res_paid.status_code, 400)

        part_p = self._create_purchase(payments=[{"method": "cash", "amount_toman": 50_000}])
        res_part = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{part_p['id']}/void/",
            {"reason": "تلاش ابطال فاکتور پرداخت جزئی"},
            format="json",
        )
        self.assertEqual(res_part.status_code, 400)

    def test_voided_purchase_excluded_from_reports_sales_summary_and_crm(self):
        from apps.reports.services import build_financial_report

        paid_p = self._create_purchase(settlement_mode="pos_terminal")
        unpaid_p = self._create_purchase(settlement_mode="unpaid")
        res = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{unpaid_p['id']}/void/",
            {"reason": "ثبت اشتباه فاکتور"},
            format="json",
        )
        self.assertEqual(res.status_code, 200)

        # Sales summary excludes voided
        list_res = self.manager_client.get("/api/v1/manage/sales/purchases/")
        self.assertEqual(list_res.data["summary"]["successful_purchase_count"], 1)
        self.assertEqual(list_res.data["summary"]["net_sales_toman"], 240_000)

        # Status filter supports voided
        void_list = self.manager_client.get("/api/v1/manage/sales/purchases/?status=voided")
        self.assertEqual(len(void_list.data["purchases"]), 1)
        self.assertEqual(void_list.data["purchases"][0]["id"], unpaid_p["id"])

        # Financial report excludes voided from totals, active_count, and top_products
        report = build_financial_report({})
        self.assertEqual(report["sales"]["active_purchase_count"], 1)
        self.assertEqual(report["sales"]["total_purchase_count"], 1)
        self.assertEqual(report["sales"]["final_payable_toman"], 240_000)
        self.assertEqual(report["sales"]["net_sales_toman"], 240_000)
        self.assertEqual(report["sales"]["remaining_balance_toman"], 0)
        self.assertEqual(report["sales"]["refunds_and_cancellations"]["voided_count"], 1)
        self.assertEqual(report["sales"]["refunds_and_cancellations"]["voided_toman"], 240_000)
        self.assertEqual(report["top_products"][0]["quantity_sold"], 2)
        self.assertEqual(paid_p["financial_status"], "paid")


class PurchaseCorrectionIntegrityTests(TestCase):
    """PR #52 follow-up: Note-only price/deleted-item preservation & stackable campaign non-duplication."""

    def setUp(self):
        self.staff = User.objects.create_user(username="corr_staff", password="p", is_staff=True)
        self.manager = User.objects.create_user(username="corr_mgr", password="p", is_staff=True)
        perm = Permission.objects.get(codename="manage_sales_financials")
        self.manager.user_permissions.add(perm)

        self.cat = MenuCategory.objects.create(name="قهوه اصلاح", position=1)
        self.item = MenuItem.objects.create(
            category=self.cat, name="اسپرسو اصلاح", price_toman=100_000, position=1, is_available=True
        )
        self.deleted_item = MenuItem.objects.create(
            category=self.cat, name="آیتم قابل‌حذف", price_toman=50_000, position=2, is_available=True
        )
        self.staff_client = APIClient()
        self.staff_client.force_authenticate(user=self.staff)
        self.manager_client = APIClient()
        self.manager_client.force_authenticate(user=self.manager)

    def test_note_only_correction_preserves_historical_prices_and_deleted_items(self):
        res = self.staff_client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [
                    {"menu_item_id": self.item.pk, "quantity": 1},
                    {"menu_item_id": self.deleted_item.pk, "quantity": 1},
                ],
                "settlement_mode": "pos_terminal",
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)
        pid = res.data["purchase"]["id"]
        self.assertEqual(res.data["purchase"]["final_payable_toman"], 150_000)

        # Catalog price increases and second item is deleted
        self.item.price_toman = 250_000
        self.item.save()
        self.deleted_item.delete()

        # Staff cannot correct -> 403
        res_403 = self.staff_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {"reason": "تلاش کارمند", "note": "توضیح جدید"},
            format="json",
        )
        self.assertEqual(res_403.status_code, 403)

        # Manager note-only correction preserves both historical price and deleted item
        res_corr = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {"reason": "اصلاح توضیح فاکتور تاریخی", "note": "توضیح اصلاح‌شده"},
            format="json",
        )
        self.assertEqual(res_corr.status_code, 200, res_corr.data)
        p = res_corr.data["purchase"]
        self.assertEqual(p["final_payable_toman"], 150_000)
        self.assertEqual(len(p["items"]), 2)
        self.assertEqual(p["items"][0]["unit_price_toman_snapshot"], 100_000)
        self.assertIsNone(p["items"][1]["menu_item_id"])
        self.assertEqual(p["items"][1]["product_name_snapshot"], "آیتم قابل‌حذف")
        self.assertEqual(p["audit_logs"][-1]["amount_delta_toman"], 0)

        # Direct API discount-only correction without items MUST be rejected with 400 when deleted items exist
        before_rev = p["current_revision"]
        before_logs = PurchaseAuditLog.objects.filter(purchase_id=pid).count()
        res_bad_disc = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {"reason": "تلاش تغییر تخفیف بدون ارسال اقلام", "purchase_discount_percent": 10},
            format="json",
        )
        self.assertEqual(res_bad_disc.status_code, 400, res_bad_disc.data)
        purchase_db = Purchase.objects.get(pk=pid)
        self.assertEqual(purchase_db.current_revision, before_rev)
        self.assertEqual(purchase_db.final_payable_toman, 150_000)
        self.assertEqual(purchase_db.items.count(), 2)
        self.assertEqual(PurchaseAuditLog.objects.filter(purchase_id=pid).count(), before_logs)

        # Supplying a complete valid items payload still succeeds via normal correction flow
        res_valid_items = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{pid}/correct/",
            {
                "reason": "ارسال فهرست کامل اقلام معتبر",
                "items": [{"menu_item_id": self.item.pk, "quantity": 1, "discount_percent": 0}],
                "purchase_discount_percent": 0,
            },
            format="json",
        )
        self.assertEqual(res_valid_items.status_code, 200, res_valid_items.data)
        self.assertEqual(res_valid_items.data["purchase"]["final_payable_toman"], 250_000)
        self.assertEqual(len(res_valid_items.data["purchase"]["items"]), 1)

    def test_stackable_item_campaign_not_double_discounted_on_correction(self):
        campaign = DiscountCampaign.objects.create(
            name="کمپین تجمیعی ۲۰٪",
            scope=DiscountCampaign.Scope.PRODUCT,
            discount_type=DiscountCampaign.DiscountType.PERCENTAGE,
            percentage=20,
            stackable=True,
            is_active=True,
            menu_item=self.item,
        )
        # Create unpaid purchase with 0% manual discount + 20% stackable campaign -> 80,000
        res = self.staff_client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.item.pk, "quantity": 1, "discount_percent": 0}],
                "campaign_id": campaign.pk,
                "settlement_mode": "unpaid",
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)
        p = res.data["purchase"]
        self.assertEqual(p["final_payable_toman"], 80_000)

        # Correct purchase_discount_percent only (0% -> 10%): item campaign must NOT apply twice!
        # Expected: item 100,000 - 20% campaign = 80,000; then 10% purchase discount = 72,000 (NOT 64,000 - 10% = 57,600)
        res_corr = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{p['id']}/correct/",
            {"reason": "افزودن ۱۰٪ تخفیف فاکتور روی کمپین تجمیعی", "purchase_discount_percent": 10},
            format="json",
        )
        self.assertEqual(res_corr.status_code, 200, res_corr.data)
        cp = res_corr.data["purchase"]
        self.assertEqual(cp["final_payable_toman"], 72_000)
        self.assertEqual(cp["items"][0]["final_line_toman"], 80_000)

        # Correct quantity from 1 -> 2 with manual discount 0: must be 160,000 - 10% = 144,000
        res_qty = self.manager_client.post(
            f"/api/v1/manage/sales/purchases/{p['id']}/correct/",
            {
                "reason": "افزایش تعداد به ۲ عدد",
                "items": [{"menu_item_id": self.item.pk, "quantity": 2, "discount_percent": 0}],
            },
            format="json",
        )
        self.assertEqual(res_qty.status_code, 200, res_qty.data)
        qp = res_qty.data["purchase"]
        self.assertEqual(qp["items"][0]["final_line_toman"], 160_000)
        self.assertEqual(qp["final_payable_toman"], 144_000)


class PurchaseSearchAvailabilityZeroPayableTests(TestCase):
    """PR-A4 / SYS-P2-06C, SYS-P2-04, SYS-P2-05: History search, unavailable override RBAC, and zero-payable."""

    def setUp(self):
        self.staff = User.objects.create_user(username="a4_staff", password="p", is_staff=True)
        self.manager = User.objects.create_user(username="a4_mgr", password="p", is_staff=True)
        perm = Permission.objects.get(codename="manage_sales_financials")
        self.manager.user_permissions.add(perm)

        self.cat = MenuCategory.objects.create(name="دسر", position=1)
        self.avail_item = MenuItem.objects.create(
            category=self.cat, name="کیک شکلاتی", price_toman=150_000, position=1, is_available=True
        )
        self.unavail_item = MenuItem.objects.create(
            category=self.cat, name="تیرامیسو تمام‌شده", price_toman=200_000, position=2, is_available=False
        )
        self.staff_client = APIClient()
        self.staff_client.force_authenticate(user=self.staff)
        self.manager_client = APIClient()
        self.manager_client.force_authenticate(user=self.manager)

    def test_unavailable_item_blocked_by_default_and_requires_manager_override(self):
        # Default request without override -> 400
        res_400 = self.staff_client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.unavail_item.pk, "quantity": 1}],
                "settlement_mode": "pos_terminal",
            },
            format="json",
        )
        self.assertEqual(res_400.status_code, 400)
        self.assertEqual(res_400.data.get("code"), "unavailable_items")
        self.assertEqual(Purchase.objects.count(), 0)

        # Non-manager staff attempting override -> 403
        res_403 = self.staff_client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.unavail_item.pk, "quantity": 1}],
                "settlement_mode": "pos_terminal",
                "allow_unavailable_override": True,
            },
            format="json",
        )
        self.assertEqual(res_403.status_code, 403)
        self.assertEqual(Purchase.objects.count(), 0)

        # Manager with explicit override -> 201 + audit trail
        res_201 = self.manager_client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.unavail_item.pk, "quantity": 1}],
                "settlement_mode": "pos_terminal",
                "allow_unavailable_override": True,
            },
            format="json",
        )
        self.assertEqual(res_201.status_code, 201, res_201.data)
        p = res_201.data["purchase"]
        self.assertEqual(p["discount_details"]["unavailable_override"]["confirmed_by"], "a4_mgr")
        self.assertIn(self.unavail_item.pk, p["discount_details"]["unavailable_override"]["item_ids"])
        audit = PurchaseAuditLog.objects.get(purchase_id=p["id"], action=PurchaseAuditLog.Action.CREATED)
        self.assertIn("ناموجود", audit.reason)
        self.assertIn("تیرامیسو تمام‌شده", audit.reason)

    def test_zero_payable_purchase_uses_complementary_summary_with_zero_payments(self):
        res = self.staff_client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "items": [{"menu_item_id": self.avail_item.pk, "quantity": 1, "discount_percent": 100}],
                "settlement_mode": "pos_terminal",
            },
            format="json",
        )
        self.assertEqual(res.status_code, 201, res.data)
        p = res.data["purchase"]
        self.assertEqual(p["final_payable_toman"], 0)
        self.assertEqual(p["financial_status"], Purchase.FinancialStatus.PAID)
        self.assertEqual(p["payment_method_summary"], Purchase.PaymentSummary.COMPLEMENTARY)
        self.assertEqual(len(p["payments"]), 0)
        self.assertEqual(PurchasePayment.objects.filter(purchase_id=p["id"]).count(), 0)

    def test_sales_history_search_by_receipt_name_and_phone(self):
        r1 = self.staff_client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_name": "سارا رضایی",
                "customer_phone": "09152223344",
                "items": [{"menu_item_id": self.avail_item.pk, "quantity": 1}],
                "settlement_mode": "cash",
            },
            format="json",
        )
        r2 = self.staff_client.post(
            "/api/v1/manage/sales/purchases/",
            {
                "customer_name": "مهدی کریمی",
                "customer_phone": "09159998877",
                "items": [{"menu_item_id": self.avail_item.pk, "quantity": 1}],
                "settlement_mode": "pos_terminal",
            },
            format="json",
        )
        code1 = r1.data["purchase"]["receipt_code"]

        by_code = self.staff_client.get(f"/api/v1/manage/sales/purchases/?q={code1}")
        self.assertEqual(len(by_code.data["purchases"]), 1)
        self.assertEqual(by_code.data["purchases"][0]["receipt_code"], code1)

        by_name = self.staff_client.get("/api/v1/manage/sales/purchases/?q=سارا")
        self.assertEqual(len(by_name.data["purchases"]), 1)
        self.assertEqual(by_name.data["purchases"][0]["customer_name_snapshot"], "سارا رضایی")

        by_phone = self.staff_client.get("/api/v1/manage/sales/purchases/?q=9998877")
        self.assertEqual(len(by_phone.data["purchases"]), 1)
        self.assertEqual(by_phone.data["purchases"][0]["id"], r2.data["purchase"]["id"])

        # Persian & Arabic digits in receipt code and phone number
        persian_code = code1.translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))
        by_fa_code = self.staff_client.get(f"/api/v1/manage/sales/purchases/?q={persian_code}")
        self.assertEqual(len(by_fa_code.data["purchases"]), 1)
        self.assertEqual(by_fa_code.data["purchases"][0]["receipt_code"], code1)

        by_fa_phone = self.staff_client.get("/api/v1/manage/sales/purchases/?q=۰۹۱۵۹۹۹۸۸۷۷")
        self.assertEqual(len(by_fa_phone.data["purchases"]), 1)
        self.assertEqual(by_fa_phone.data["purchases"][0]["id"], r2.data["purchase"]["id"])

        by_ar_phone = self.staff_client.get("/api/v1/manage/sales/purchases/?q=٠٩١٥٢٢٢٣٣٤٤")
        self.assertEqual(len(by_ar_phone.data["purchases"]), 1)
        self.assertEqual(by_ar_phone.data["purchases"][0]["id"], r1.data["purchase"]["id"])
