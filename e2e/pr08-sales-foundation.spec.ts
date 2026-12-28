import { expect, test } from '@playwright/test';
import path from 'node:path';

const ADMIN_URL = process.env.E2E_ADMIN_MODEB_URL || 'http://127.0.0.1:5186/cafe-menu-events/admin/';
const STAFF_USER = process.env.E2E_STAFF_USERNAME || 'e2e_staff';
const STAFF_PASS = process.env.E2E_STAFF_PASSWORD || 'Sinadia-E2E-Staff-Pass-2026!';
const MANAGER_USER = process.env.E2E_MANAGER_USERNAME || 'e2e_manager';
const MANAGER_PASS = process.env.E2E_MANAGER_PASSWORD || 'Sinadia-E2E-Manager-Pass-2026!';
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || '';

test.describe('PR08 — Simple Sales & Customer Foundation Real Browser E2E', () => {
  test('executes all 10 financial sales, mixed payment, CRM, manager audit, refund & loyalty journeys', async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        // Deliberate unauthenticated /auth/me/ probe and negative RBAC 403 test log expected 403 resource messages in Chromium
        if (!txt.includes('status of 403 (Forbidden)')) {
          consoleErrors.push(txt);
        }
      }
    });

    // 1. Login as regular staff (non-manager)
    await page.goto(ADMIN_URL);
    await page.fill('input[autocomplete="username"]', STAFF_USER);
    await page.fill('input[autocomplete="current-password"]', STAFF_PASS);
    await page.click('button[type="submit"]');
    await page.waitForSelector('a[href="#/sales"]');

    // 10. Verify obsolete restaurant workflows are inaccessible
    await expect(page.locator('a[href="#/kitchen"]')).toHaveCount(0);
    await expect(page.locator('a[href="#/pos"]')).toHaveCount(0);
    await page.goto(`${ADMIN_URL}#/kitchen`);
    await expect(page.locator('body')).not.toContainText('آستانه تأخیر');
    await page.click('a[href="#/sales"]');
    await page.waitForSelector('[data-testid="sales-purchase-form"]');

    const runTag = `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 90 + 10)}`;
    const uniquePhone = `0915${String(Math.floor(1000000 + Math.random() * 8999999))}`;

    // 1. Complete an ANONYMOUS purchase
    await page.locator('[data-testid="sales-menu-grid"] button').first().click();
    await page.click('[data-testid="sales-submit-purchase"]');
    await expect(page.locator('[data-testid="sales-receipt-confirmation"]')).toBeVisible();
    await expect(page.locator('[data-testid="sales-purchase-history"]')).toContainText('خرید ناشناس');

    // 2, 3, 4. Complete a CUSTOMER-LINKED purchase with multiple products, quantities, and MIXED payment
    await page.fill('#sales-cust-name', `مشتری تست ${runTag}`);
    await page.fill('#sales-cust-phone', uniquePhone);
    const firstItemBtn = page.locator('[data-testid="sales-menu-grid"] button').first();
    const secondItemBtn = page.locator('[data-testid="sales-menu-grid"] button').nth(1);
    await firstItemBtn.click();
    await firstItemBtn.click();
    await secondItemBtn.click();

    await page.fill('[data-testid="sales-payment-amount-0"]', '100000');
    await page.click('[data-testid="sales-add-payment-row"]');
    await page.click('[data-testid="sales-submit-purchase"]');
    await expect(page.locator('[data-testid="sales-receipt-confirmation"]')).toBeVisible();
    await expect(page.locator('[data-testid="sales-purchase-history"]')).toContainText(`مشتری تست ${runTag}`);
    await expect(page.locator('[data-testid="sales-purchase-history"]')).toContainText('ترکیبی');

    // 5 & 6. Verify purchase appears in customer CRM history and sales metrics updated
    const purchaseCount = Number((await page.locator('[data-testid="kpi-purchase-count"]').textContent())?.replace(/[^\d]/g, '') || '0');
    expect(purchaseCount).toBeGreaterThanOrEqual(2);

    await page.click('[data-testid="sales-tab-customers"]');
    const customerCard = page.locator('[data-testid^="crm-customer-"]', { hasText: `مشتری تست ${runTag}` }).first();
    await expect(customerCard).toBeVisible();
    await expect(customerCard).toContainText('1 / 5');
    await customerCard.locator('[data-testid^="crm-history-btn-"]').click();
    await expect(page.locator('[data-testid="sales-customer-history-modal"]')).toContainText('SIN-');
    await page.keyboard.press('Escape');

    // 7. Verify regular staff CANNOT see or invoke manager correction (and API blocks it with 403)
    await page.click('[data-testid="sales-tab-register"]');
    const custPurchaseCard = page.locator('[data-testid^="sales-purchase-card-"]', { hasText: `مشتری تست ${runTag}` }).first();
    const purchaseId = (await custPurchaseCard.getAttribute('data-testid'))?.replace('sales-purchase-card-', '');
    await custPurchaseCard.locator('[data-testid^="sales-details-btn-"]').click();
    await expect(page.locator('[data-testid="sales-open-correct-btn"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="sales-open-refund-btn"]')).toHaveCount(0);

    const unauthCorrectStatus = await page.evaluate(async (pid) => {
      const csrfRes = await fetch('/api/v1/auth/csrf/', { credentials: 'include' });
      const { csrfToken } = await csrfRes.json();
      const res = await fetch(`/api/v1/manage/sales/purchases/${pid}/correct/`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
        body: JSON.stringify({ reason: 'unauthorized attempt', note: 'blocked' }),
      });
      return res.status;
    }, purchaseId);
    expect(unauthCorrectStatus).toBe(403);
    await page.keyboard.press('Escape');

    // Switch to MANAGER account to verify authorized correction + full refund + loyalty reversal
    await page.click('button:has-text("خروج از حساب")');
    await page.waitForSelector('input[autocomplete="username"]');
    await page.fill('input[autocomplete="username"]', MANAGER_USER);
    await page.fill('input[autocomplete="current-password"]', MANAGER_PASS);
    await page.click('button[type="submit"]');
    await page.waitForSelector('a[href="#/sales"]');
    await page.click('a[href="#/sales"]');

    // 8. Authorized manager correction with mandatory reason & audit trail
    const mgrCard = page.locator(`[data-testid="sales-purchase-card-${purchaseId}"]`);
    await mgrCard.locator('[data-testid^="sales-details-btn-"]').click();
    await page.click('[data-testid="sales-open-correct-btn"]');
    await page.fill('#correct-reason', 'اصلاح توضیح رسید با تایید مدیر');
    await page.fill('#correct-note', 'رسید بررسی و تایید شد');
    await page.click('[data-testid="sales-confirm-correct"]');
    await expect(page.locator('[data-testid="sales-audit-logs"]')).toContainText('اصلاح توضیح رسید با تایید مدیر');

    // 9. Manager full refund & loyalty stamp reversal
    await page.click('[data-testid="sales-open-refund-btn"]');
    await page.fill('#refund-reason', 'استرداد کامل با درخواست مشتری');
    await page.click('[data-testid="sales-confirm-refund"]');
    await expect(page.locator('[data-testid="sales-details-modal"]')).toContainText('مستردشده');
    await page.keyboard.press('Escape');

    // Verify customer loyalty stamp was reversed back to 0 / 5
    await page.click('[data-testid="sales-tab-customers"]');
    const refundedCustCard = page.locator('[data-testid^="crm-customer-"]', { hasText: `مشتری تست ${runTag}` }).first();
    await expect(refundedCustCard).toContainText('0 / 5');

    // 11. F-05 Inactive customer threshold UI & persistence across reload (manager only)
    await expect(page.locator('[data-testid="crm-threshold-form"]')).toBeVisible();
    await page.fill('[data-testid="crm-inactive-days-input"]', '45');
    await page.click('[data-testid="crm-save-threshold-btn"]');
    await expect(page.locator('[data-testid="crm-threshold-success"]')).toBeVisible();
    await page.reload();
    await page.waitForSelector('a[href="#/sales"]');
    await page.click('a[href="#/sales"]');
    await page.click('[data-testid="sales-tab-customers"]');
    await expect(page.locator('[data-testid="crm-inactive-days-input"]')).toHaveValue('45');
    // Restore default 60 days cleanly
    await page.fill('[data-testid="crm-inactive-days-input"]', '60');
    await page.click('[data-testid="crm-save-threshold-btn"]');
    await expect(page.locator('[data-testid="crm-configured-threshold-badge"]')).toContainText('60');
    await page.getByRole('region', { name: 'فیلتر مشتریان' }).getByRole('button', { name: /فیلترهای پیشرفته/ }).click();
    await page.click('[data-testid="crm-filter-inactive"]');
    await expect(page.getByTestId('crm-filter-inactive')).toHaveAttribute('aria-pressed', 'true');
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr08-crm-desktop.png'), fullPage: true });
    }

    // 12. F-07 Campaign creation -> mandatory backend preview -> explicit activation -> purchase application -> deactivate
    await page.click('[data-testid="sales-tab-campaigns"]');
    await expect(page.locator('[data-testid="campaign-form"]')).toBeVisible();
    const campName = `کمپین تست ${runTag}`;
    await page.fill('[data-testid="campaign-name-input"]', campName);
    await page.fill('[data-testid="campaign-desc-input"]', 'تخفیف ۱۵ درصدی تست واقعی');
    await page.fill('[data-testid="campaign-percentage-input"]', '15');
    await page.click('[data-testid="campaign-save-btn"]');

    const campCard = page.locator('[data-testid^="campaign-card-"]', { hasText: campName }).first();
    await expect(campCard).toBeVisible();
    await expect(campCard).toContainText('غیرفعال');

    // Open mandatory preview (must NOT activate automatically)
    await campCard.locator('[data-testid^="campaign-preview-btn-"]').click();
    await expect(page.locator('[data-testid="campaign-preview-panel"]')).toBeVisible();
    await expect(page.locator('[data-testid="campaign-preview-sample"]')).toBeVisible();
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr08-campaign-preview.png'), fullPage: true });
    }
    await page.click('[data-testid="campaign-confirm-activate-btn"]');
    await expect(campCard).toContainText('فعال');

    // Apply active campaign to a live purchase and verify backend discount on receipt
    await page.click('[data-testid="sales-tab-register"]');
    await page.locator('[data-testid="sales-menu-grid"] button').first().click();
    await page.locator('[data-testid="sales-campaign-selector"] [role="combobox"]').click();
    await page.locator('[role="option"]', { hasText: campName }).click();
    await page.click('[data-testid="sales-submit-purchase"]');
    await expect(page.locator('[data-testid="sales-receipt-confirmation"]')).toContainText(campName);
    await expect(page.locator('[data-testid="sales-receipt-confirmation"]')).toContainText('تخفیف:');

    // F-09: Edit active campaign -> automatically transitions to inactive draft -> re-preview -> reactivate -> deactivate
    await page.click('[data-testid="sales-tab-campaigns"]');
    await campCard.locator('[data-testid^="campaign-edit-btn-"]').click();
    await expect(page.locator('[data-testid="campaign-active-edit-warning"]')).toBeVisible();
    await page.fill('[data-testid="campaign-percentage-input"]', '20');
    await page.click('[data-testid="campaign-save-btn"]');
    await expect(campCard).toContainText('غیرفعال');
    await expect(campCard).toContainText('20%');

    // Fresh preview -> signed preview_token -> reactivate
    await campCard.locator('[data-testid^="campaign-preview-btn-"]').click();
    await expect(page.locator('[data-testid="campaign-preview-panel"]')).toBeVisible();
    await page.click('[data-testid="campaign-confirm-activate-btn"]');
    await expect(campCard).toContainText('فعال');

    // Cleanly deactivate test campaign
    await campCard.locator('[data-testid^="campaign-deactivate-btn-"]').click();
    await expect(campCard).toContainText('غیرفعال');

    // Responsive mobile viewport check (390x844) with zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('[data-testid="sales-tab-register"]');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(2);
    if (SCREENSHOT_DIR) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr08-sales-mobile.png'), fullPage: true });
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
