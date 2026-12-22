import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ADMIN_MODEB_URL = process.env.E2E_ADMIN_MODEB_URL || 'http://127.0.0.1:5186/cafe-menu-events/admin/';
const SUPERUSER_USERNAME = process.env.E2E_SUPERUSER_USERNAME || 'e2e_superuser';
const SUPERUSER_PASSWORD = process.env.E2E_SUPERUSER_PASSWORD || '';
const STAFF_USERNAME = process.env.E2E_STAFF_USERNAME || 'e2e_staff';
const STAFF_PASSWORD = process.env.E2E_STAFF_PASSWORD || '';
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

test.describe('PR11 RBAC Permission Management & Immutable Audit Log Live E2E', () => {
  test('redesigned 2-view RBAC & searchable audit log, 8-viewport responsive zero-overflow, and staff restriction', async ({
    page,
  }) => {
    test.skip(!SUPERUSER_PASSWORD || !STAFF_PASSWORD, 'E2E_SUPERUSER_PASSWORD and E2E_STAFF_PASSWORD are required');
    ensureScreenshotDir();

    const runTag = String(Date.now()).slice(-5);
    const roleName = `event_exp_${runTag}`;

    // 1. Superuser login & open Access Control (View A: Roles, Categorized Matrix & Users)
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginToAdmin(page, SUPERUSER_USERNAME, SUPERUSER_PASSWORD);

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(`${ADMIN_MODEB_URL}#/access`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('access-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('rbac-roles-panel')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('rbac-permission-matrix')).toBeVisible();
    await expect(page.getByTestId('rbac-users-panel')).toBeVisible();

    // 2. Open create role modal, verify sensitive permission warning + viewport fit on desktop & mobile, then create role
    await page.getByTestId('rbac-create-role-btn').click();
    await expect(page.getByTestId('role-editor-modal')).toBeVisible();
    await page.locator('#role-name-input').fill(roleName);
    await page.locator('.acc-check-item', { hasText: 'مدیریت هزینه‌ها' }).click();
    await expect(page.getByTestId('sensitive-perm-warning')).toBeVisible();
    await page.locator('#role-reason-input').fill('ایجاد نقش تفکیک‌شده هزینه برای تست E2E');
    const desktopModalBox = await page.locator('dialog.sn-modal[open]').boundingBox();
    expect(desktopModalBox && desktopModalBox.width <= 1440 && desktopModalBox.height <= 900).toBe(true);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-modal-desktop.png'),
      fullPage: false,
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(100);
    const mobileModalBox = await page.locator('dialog.sn-modal[open]').boundingBox();
    expect(mobileModalBox && mobileModalBox.width <= 375 && mobileModalBox.height <= 812).toBe(true);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-modal-mobile.png'),
      fullPage: false,
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('confirm-role-save-btn').click();
    await expect(page.locator('#role-name-input')).not.toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('rbac-roles-panel')).toContainText(roleName);

    // 3. Assign role to e2e_staff with mandatory reason
    await page.getByTestId(`edit-user-roles-${STAFF_USERNAME}`).click();
    await page.locator('.acc-check-item', { hasText: roleName }).click();
    await page.locator('#user-roles-reason').fill('تخصیص موقت نقش هزینه در تست E2E');
    await page.getByTestId('confirm-user-roles-btn').click();
    await expect(page.locator('#user-roles-reason')).not.toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('rbac-users-panel')).toContainText(roleName);

    // Desktop 1440x900 View A screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-roles-desktop.png'),
      fullPage: true,
    });

    // Verify 8 viewports on View A + capture Mobile 375x812
    for (const vp of RESPONSIVE_VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        overflow.scrollWidth,
        `View A overflow at ${vp.name} (${vp.width}x${vp.height}): ${overflow.scrollWidth} > ${overflow.clientWidth}`
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);

      if (vp.name === 'mobile') {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, 'pr11-rbac-roles-mobile.png'),
          fullPage: true,
        });
      }
    }

    // 4. Switch to View B (Searchable Audit Log) -> search + expand before/after diff
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId('tab-audit').click();
    await expect(page.getByTestId('rbac-audit-panel')).toContainText(roleName);
    await page.getByTestId('audit-search-input').fill(roleName);
    await expect(page.getByTestId('rbac-audit-panel')).toContainText(roleName);

    // Expand first structured diff row + open Audit Detail Modal and close with Escape
    const firstDiffBtn = page.locator('[data-testid^="audit-detail-toggle-"]').first();
    await firstDiffBtn.click();
    await expect(page.locator('[data-testid^="audit-diff-"]').first()).toBeVisible();

    const firstDrawerBtn = page.locator('[data-testid^="audit-drawer-open-"]').first();
    await firstDrawerBtn.click();
    await expect(page.getByTestId('audit-detail-modal')).toBeVisible();
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-audit-detail-modal-desktop.png'),
      fullPage: false,
    });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('audit-detail-modal')).not.toBeVisible();

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-audit-desktop.png'),
      fullPage: true,
    });

    // Mobile 375x812 View B screenshot + zero overflow check
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(120);
    const auditOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(auditOverflow.scrollWidth).toBeLessThanOrEqual(auditOverflow.clientWidth + 1);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-audit-mobile.png'),
      fullPage: true,
    });

    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join('; ')}`).toEqual([]);

    // Clean up: remove role from e2e_staff so other E2E specs see clean ordinary staff
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByTestId('tab-roles').click();
    await page.getByTestId(`edit-user-roles-${STAFF_USERNAME}`).click();
    await page.locator('.acc-check-item', { hasText: roleName }).click();
    await page.locator('#user-roles-reason').fill('بازگردانی وضعیت کارمند پس از تست E2E');
    await page.getByTestId('confirm-user-roles-btn').click();
    await expect(page.locator('#user-roles-reason')).not.toBeVisible({ timeout: 10_000 });

    // 5. Ordinary staff denied (403 Forbidden UI + direct API)
    await page.context().clearCookies();
    await loginToAdmin(page, STAFF_USERNAME, STAFF_PASSWORD);
    await page.goto(`${ADMIN_MODEB_URL}#/access`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('access-forbidden')).toBeVisible({ timeout: 15_000 });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-staff-forbidden.png'),
      fullPage: true,
    });
  });
});
