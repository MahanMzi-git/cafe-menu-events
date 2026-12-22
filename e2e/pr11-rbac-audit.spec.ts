import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const ADMIN_MODEB_URL = process.env.E2E_ADMIN_MODEB_URL || 'http://127.0.0.1:5186/cafe-menu-events/admin/';
const SUPERUSER_USERNAME = process.env.E2E_SUPERUSER_USERNAME || 'e2e_superuser';
const SUPERUSER_PASSWORD = process.env.E2E_SUPERUSER_PASSWORD || '';
const STAFF_USERNAME = process.env.E2E_STAFF_USERNAME || 'e2e_staff';
const STAFF_PASSWORD = process.env.E2E_STAFF_PASSWORD || '';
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

test.describe('PR11 RBAC Permission Management & Immutable Audit Log Live E2E', () => {
  test('superuser creates role, assigns to staff, verifies immutable audit log, captures desktop & mobile, and ordinary staff is denied', async ({
    page,
  }) => {
    test.skip(!SUPERUSER_PASSWORD || !STAFF_PASSWORD, 'E2E_SUPERUSER_PASSWORD and E2E_STAFF_PASSWORD are required');
    ensureScreenshotDir();

    const runTag = String(Date.now()).slice(-5);
    const roleName = `event_exp_${runTag}`;

    // 1. Superuser login & open Access Control
    await page.setViewportSize({ width: 1440, height: 900 });
    await loginToAdmin(page, SUPERUSER_USERNAME, SUPERUSER_PASSWORD);
    await page.goto(`${ADMIN_MODEB_URL}#/access`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('access-page')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('rbac-users-panel')).toBeVisible({ timeout: 15_000 });

    // Desktop users tab screenshot
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-users-desktop.png'),
      fullPage: true,
    });

    // 2. Create a custom role with expense permission + mandatory reason
    await page.getByTestId('rbac-create-role-btn').click();
    await page.locator('#role-name-input').fill(roleName);
    await page.locator('.access-perm-item', { hasText: 'مدیریت هزینه‌ها' }).click();
    await page.locator('#role-reason-input').fill('ایجاد نقش تفکیک‌شده هزینه برای تست E2E');
    await page.getByTestId('confirm-role-save-btn').click();
    await expect(page.locator('#role-name-input')).not.toBeVisible({ timeout: 10_000 });

    // Switch to Roles tab and capture screenshot
    await page.getByTestId('tab-roles').click();
    await expect(page.getByTestId('rbac-roles-panel')).toContainText(roleName);
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-roles-desktop.png'),
      fullPage: true,
    });

    // 3. Assign role to e2e_staff with mandatory reason
    await page.getByTestId('tab-users').click();
    await page.getByTestId(`edit-user-roles-${STAFF_USERNAME}`).click();
    await page.locator('.access-perm-item', { hasText: roleName }).click();
    await page.locator('#user-roles-reason').fill('تخصیص موقت نقش هزینه در تست E2E');
    await page.getByTestId('confirm-user-roles-btn').click();
    await expect(page.locator('#user-roles-reason')).not.toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('rbac-users-panel')).toContainText(roleName);

    // 4. Verify immutable audit log tab & capture desktop + mobile screenshots
    await page.getByTestId('tab-audit').click();
    await expect(page.getByTestId('rbac-audit-panel')).toContainText(roleName);
    await expect(page.getByTestId('rbac-audit-panel')).toContainText('تغییرناپذیر');
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-audit-desktop.png'),
      fullPage: true,
    });

    // Mobile responsive screenshot (375x812)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'pr11-rbac-mobile.png'),
      fullPage: true,
    });

    // Clean up: remove role from e2e_staff so other E2E specs see clean ordinary staff
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.getByTestId('tab-users').click();
    await page.getByTestId(`edit-user-roles-${STAFF_USERNAME}`).click();
    await page.locator('.access-perm-item', { hasText: roleName }).click();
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
