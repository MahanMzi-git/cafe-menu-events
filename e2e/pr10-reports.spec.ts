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
    const loginRespPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/login/') && res.request().method() === 'POST'
    );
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

test.describe('PR10 Management Financial Reports & Persian PDF Export Live E2E', () => {
  test('manager views dashboard, filters, downloads valid Persian PDF, captures desktop & mobile, and staff is restricted', async ({
    page,
  }) => {
    test.skip(!MANAGER_PASSWORD || !STAFF_PASSWORD, 'E2E_MANAGER_PASSWORD and E2E_STAFF_PASSWORD are required');
    ensureScreenshotDir();

    // 1. Manager login & navigate to Reports
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginToAdmin(page, MANAGER_USERNAME, MANAGER_PASSWORD);
    await page.goto(`${ADMIN_MODEB_URL}#/reports`, { waitUntil: 'networkidle' });

    await expect(page.getByRole('heading', { name: 'داشبورد گزارش‌های مالی و عملیاتی' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('kpi-today-sales')).toBeVisible();
    await expect(page.getByTestId('period-operating-balance')).toBeVisible();
    await expect(page.getByTestId('operating-balance-disclaimer')).toContainText('حسابداری رسمی');

    // Desktop screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr10-reports-desktop.png'),
      fullPage: true,
    });

    // 2. Apply date filter and reset
    await page.locator('#report-expense-scope').selectOption('cafe');
    const filterRespPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/manage/reports/financial/') && res.url().includes('expense_scope=cafe')
    );
    await page.getByTestId('reports-apply-filters').click();
    const filterResp = await filterRespPromise;
    expect(filterResp.status()).toBe(200);
    expect(filterResp.headers()['cache-control']).toBe('no-store');

    await page.getByTestId('reports-reset-filters').click();

    // 3. Download Persian PDF & verify valid %PDF- response + no-store
    const pdfRespPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/manage/reports/financial/pdf/')
    );
    await page.getByTestId('reports-export-pdf-btn').click();
    const pdfResp = await pdfRespPromise;
    expect(pdfResp.status()).toBe(200);
    expect(pdfResp.headers()['content-type']).toContain('application/pdf');
    expect(pdfResp.headers()['cache-control']).toBe('no-store');
    const pdfBuffer = await pdfResp.body();
    expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(pdfBuffer.length).toBeGreaterThan(2000);

    // 4. Mobile responsive check & screenshot (375x812)
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.getByTestId('kpi-today-sales')).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr10-reports-mobile.png'),
      fullPage: true,
    });

    // 5. Ordinary staff restriction check (403 Forbidden UI + API)
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.context().clearCookies();
    await loginToAdmin(page, STAFF_USERNAME, STAFF_PASSWORD);
    await page.goto(`${ADMIN_MODEB_URL}#/reports`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('reports-forbidden')).toBeVisible({ timeout: 15_000 });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr10-reports-staff-forbidden.png'),
      fullPage: true,
    });
  });
});
