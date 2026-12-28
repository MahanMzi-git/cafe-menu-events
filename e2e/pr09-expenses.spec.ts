import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ADMIN_MODEB_URL = process.env.E2E_ADMIN_MODEB_URL || 'http://127.0.0.1:5186/cafe-menu-events/admin/';
const STAFF_USERNAME = process.env.E2E_STAFF_USERNAME || 'e2e_staff';
const STAFF_PASSWORD = process.env.E2E_STAFF_PASSWORD || '';
const MANAGER_USERNAME = process.env.E2E_MANAGER_USERNAME || 'e2e_manager';
const MANAGER_PASSWORD = process.env.E2E_MANAGER_PASSWORD || '';
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || '.tmp-playwright-results/screenshots';

function ensureScreenshotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

async function loginToAdmin(page: import('@playwright/test').Page, username: string, password: string) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await page.goto(ADMIN_MODEB_URL, { waitUntil: 'networkidle' });
    await page.locator('input[name="username"]').fill(username);
    await page.locator('input[name="password"]').fill(password);
    const loginRespPromise = page.waitForResponse((res) => res.url().includes('/api/v1/auth/login/') && res.request().method() === 'POST');
    await page.locator('button[type="submit"]').click();
    const loginResp = await loginRespPromise;
    if (loginResp.status() === 429 && attempt === 0) {
      const retryAfter = Number(loginResp.headers()['retry-after'] || '15');
      await page.waitForTimeout((Math.min(Math.max(retryAfter, 2), 65) + 1) * 1000);
      continue;
    }
    await expect(page.locator('.sidebar')).toBeVisible({ timeout: 20_000 });
    return;
  }
}

test.describe('PR09 Café & Event Expenses Live E2E (Django + PostgreSQL 18)', () => {
  test('manager full lifecycle (cafe + event-linked expense, filter, edit, void, audit, reload) & staff restrictions', async ({
    page,
  }) => {
    test.skip(!MANAGER_PASSWORD || !STAFF_PASSWORD, 'E2E_MANAGER_PASSWORD and E2E_STAFF_PASSWORD are required');
    ensureScreenshotDir();

    const runTag = String(Date.now()).slice(-5);
    const catTitle = `تدارکات کافه و رویداد ${runTag}`;
    const cafeTitle = `خرید دانه قهوه ${runTag}`;
    const eventTitle = `پذیرایی رویداد ${runTag}`;

    // 1. Manager login & navigate to Expenses
    await loginToAdmin(page, MANAGER_USERNAME, MANAGER_PASSWORD);
    await page.goto(`${ADMIN_MODEB_URL}#/expenses`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('expenses-page')).toBeVisible();

    // 2. Create a shared category via modal
    await page.getByTestId('expenses-new-category-btn').click();
    await page.getByTestId('expenses-cat-name-input').fill(catTitle);
    await page.getByTestId('expenses-cat-submit-btn').click();
    await expect(page.getByTestId('expenses-cat-name-input')).not.toBeVisible();

    // 3. Manager creates a Café expense with Jalali date
    await page.getByTestId('expenses-title-input').fill(cafeTitle);
    await page.getByTestId('expenses-amount-input').fill('420000');
    await expect(page.getByTestId('expenses-amount-input')).toHaveValue('420,000');
    await page.getByTestId('expenses-date-input').fill('1405-10-01');
    await page.getByTestId('expenses-vendor-input').fill('رستری تست');
    await page.getByTestId('expenses-submit-btn').click();

    await expect(page.getByTestId('expenses-list')).toContainText(cafeTitle);

    // 4. Manager creates an Event-linked expense
    await page.getByRole('combobox', { name: 'نوع هزینه', exact: true }).click();
    await page.getByRole('option', { name: 'هزینه رویداد' }).click();
    await expect(page.getByRole('combobox', { name: 'انتخاب رویداد مرتبط' })).toBeVisible();
    await page.getByTestId('expenses-title-input').fill(eventTitle);
    await page.getByTestId('expenses-amount-input').fill('185000');
    await page.getByTestId('expenses-date-input').fill('1405-10-02');
    await page.getByTestId('expenses-submit-btn').click();

    await expect(page.getByTestId('expenses-list')).toContainText(eventTitle);

    // Desktop screenshot
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr09-expenses-desktop.png'), fullPage: true });
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(desktopOverflow).toBe(false);

    // 5. Filter by scope = event
    await page.getByRole('region', { name: 'فیلتر هزینه‌ها' }).getByRole('button', { name: /فیلترهای پیشرفته/ }).click();
    await page.getByRole('combobox', { name: 'فیلتر نوع هزینه' }).click();
    await page.getByRole('option', { name: 'رویداد', exact: true }).click();
    await expect(page.getByTestId('expenses-list')).toContainText(eventTitle);
    await expect(page.getByTestId('expenses-list')).not.toContainText(cafeTitle);

    // Reset filter to all
    await page.getByRole('combobox', { name: 'فیلتر نوع هزینه' }).click();
    await page.getByRole('option', { name: 'همه نوع‌ها' }).click();

    // 6. Open detail modal, edit with mandatory reason, then void with reason & verify audit trail
    const cafeCard = page.locator('[data-testid^="expense-card-"]', { hasText: cafeTitle }).first();
    await cafeCard.locator('[data-testid^="expense-details-btn-"]').click();
    await expect(page.getByTestId('expense-detail-modal')).toBeVisible();

    await page.getByTestId('expense-start-edit-btn').click();
    await page.getByTestId('expense-edit-amount').fill('480000');
    await page.getByTestId('expense-edit-reason').fill('اصلاح مبلغ فاکتور خرید قهوه');
    await page.getByTestId('expense-edit-submit').click();

    await expect(page.getByTestId('expense-audit-history')).toContainText('اصلاح مبلغ فاکتور خرید قهوه');
    await expect(page.getByTestId('expense-audit-history')).toContainText('+60,000');

    // Void with mandatory reason
    await page.getByTestId('expense-start-void-btn').click();
    await page.getByTestId('expense-void-reason').fill('ثبت تکراری در تست E2E');
    await page.getByTestId('expense-void-submit').click();

    await expect(page.getByTestId('expense-audit-history')).toContainText('ثبت تکراری در تست E2E');
    await expect(page.getByTestId('expense-audit-history')).toContainText('-480,000');

    // Close modal via Escape key (keyboard accessibility check)
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('expense-detail-modal')).not.toBeVisible();

    // 7. Persistence after reload
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('expenses-list')).toContainText(cafeTitle);
    await expect(page.getByTestId('expenses-list')).toContainText('باطل‌شده');

    // Mobile responsive check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'pr09-expenses-mobile.png'), fullPage: true });
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2
    );
    expect(mobileOverflow).toBe(false);

    // 8. Logout manager and log in as ordinary staff -> verify read-only UI and backend 403
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByRole('button', { name: /خروج از حساب/ }).click();
    await expect(page.locator('input[name="username"]')).toBeVisible();

    await loginToAdmin(page, STAFF_USERNAME, STAFF_PASSWORD);
    await page.goto(`${ADMIN_MODEB_URL}#/expenses`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('expenses-staff-readonly-notice')).toBeVisible();
    await expect(page.getByTestId('expenses-create-form')).toHaveCount(0);
    await expect(page.getByTestId('expenses-new-category-btn')).toHaveCount(0);

    // Backend directly enforces 403 on staff POST /api/v1/manage/expenses/
    const staffPostStatus = await page.evaluate(async () => {
      const csrfRes = await fetch('/api/v1/auth/csrf/', { credentials: 'same-origin' });
      const { csrfToken } = await csrfRes.json();
      const res = await fetch('/api/v1/manage/expenses/', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrfToken },
        body: JSON.stringify({ scope: 'cafe', title: 'Forbidden', amount_toman: 1000, payment_method: 'cash', incurred_on: '2026-12-22' }),
      });
      return res.status;
    });
    expect(staffPostStatus).toBe(403);
  });
});
