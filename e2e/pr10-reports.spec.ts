import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ADMIN_MODEB_URL = process.env.E2E_ADMIN_MODEB_URL || 'http://127.0.0.1:5186/cafe-menu-events/admin/';
const STAFF_USERNAME = process.env.E2E_STAFF_USERNAME || 'e2e_staff';
const STAFF_PASSWORD = process.env.E2E_STAFF_PASSWORD || '';
const MANAGER_USERNAME = process.env.E2E_MANAGER_USERNAME || 'e2e_manager';
const MANAGER_PASSWORD = process.env.E2E_MANAGER_PASSWORD || '';
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || '.tmp-playwright-results/screenshots';

const RESPONSIVE_VIEWPORTS = [
  { name: 'small-mobile', width: 320, height: 720 },
  { name: 'mobile', width: 375, height: 812 },
  { name: 'large-mobile', width: 430, height: 932 },
  { name: 'tablet-portrait', width: 768, height: 1024 },
  { name: 'tablet-landscape', width: 1024, height: 768 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'large-desktop', width: 1920, height: 1080 },
];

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
  test('redesigned dashboard hierarchy, 8-viewport responsive zero-overflow, filters, PDF export, and staff restriction', async ({
    page,
  }) => {
    test.skip(!MANAGER_PASSWORD || !STAFF_PASSWORD, 'E2E_MANAGER_PASSWORD and E2E_STAFF_PASSWORD are required');
    ensureScreenshotDir();

    // 1. Manager login & navigate to Reports
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginToAdmin(page, MANAGER_USERNAME, MANAGER_PASSWORD);

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(`${ADMIN_MODEB_URL}#/reports`, { waitUntil: 'networkidle' });

    await expect(page.getByRole('heading', { name: 'گزارش‌های مالی و مدیریتی' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('reports-kpi-row').locator('article')).toHaveCount(4);
    await expect(page.getByTestId('period-operating-balance')).toBeVisible();
    await expect(page.getByTestId('operating-balance-disclaimer')).toContainText('حسابداری رسمی');
    await expect(page.getByTestId('reports-transactions-section')).toBeVisible();

    // Desktop 1440x900 screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr10-reports-desktop.png'),
      fullPage: true,
    });

    // 2. Expand filter drawer, capture screenshot, verify Escape closes it, then apply filter and reset
    await page.getByTestId('reports-toggle-filters').click();
    await expect(page.getByTestId('reports-filter-drawer')).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr10-reports-filters-expanded.png'),
      fullPage: false,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('reports-filter-drawer')).not.toBeVisible();

    await page.getByTestId('reports-toggle-filters').click();
    await page.locator('#report-expense-scope').selectOption('cafe');
    const filterRespPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/manage/reports/financial/') && res.url().includes('expense_scope=cafe')
    );
    await page.getByTestId('reports-apply-filters').click();
    const filterResp = await filterRespPromise;
    expect(filterResp.status()).toBe(200);
    expect(filterResp.headers()['cache-control']).toBe('no-store');

    await page.getByTestId('reports-reset-filters').click();

    // 2b. Open Transaction Detail Modal, verify viewport fit, capture screenshot, close with Escape
    const firstTxBtn = page.locator('[data-testid^="tx-detail-btn-"]').first();
    if (await firstTxBtn.count()) {
      await firstTxBtn.click();
      await expect(page.getByTestId('tx-detail-modal')).toBeVisible();
      const box = await page.locator('dialog.sn-modal[open]').boundingBox();
      expect(box && box.width <= 1440 && box.height <= 900).toBe(true);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'pr10-tx-detail-modal-desktop.png'),
        fullPage: false,
      });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('tx-detail-modal')).not.toBeVisible();
    }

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

    // 4. Verify zero horizontal page overflow across all 8 required viewports (320px -> 1920px)
    for (const vp of RESPONSIVE_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(150);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow at ${vp.name} (${vp.width}x${vp.height}): ${overflow.scrollWidth} > ${overflow.clientWidth}`
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);

      if (vp.name === 'tablet-portrait') {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, 'pr10-reports-tablet.png'),
          fullPage: true,
        });
      }
      if (vp.name === 'mobile') {
        // Verify any visible toast stays compact (< 100px), fits inside 375px width, and dismisses cleanly
        const toast = page.locator('.toast.visible');
        if (await toast.isVisible()) {
          const tBox = await toast.boundingBox();
          expect(tBox && tBox.height <= 100 && tBox.x >= 0 && tBox.x + tBox.width <= 376, `Mobile toast bounds invalid: ${JSON.stringify(tBox)}`).toBe(true);
          await toast.locator('button').click();
          await expect(toast).not.toBeVisible();
        }
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(150);
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, 'pr10-reports-mobile.png'),
          fullPage: true,
        });
      }
    }

    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join('; ')}`).toEqual([]);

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
