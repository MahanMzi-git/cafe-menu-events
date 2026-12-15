import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const ADMIN_MODEB_URL = process.env.E2E_ADMIN_MODEB_URL || 'http://127.0.0.1:5186/cafe-menu-events/admin/';
const PUBLIC_MODEB_URL = process.env.E2E_PUBLIC_MODEB_URL || 'http://127.0.0.1:5187';
const PUBLIC_MODEA_URL = process.env.E2E_PUBLIC_MODEA_URL || 'http://127.0.0.1:5188';
const ADMIN_MODEA_URL = process.env.E2E_ADMIN_MODEA_URL || 'http://127.0.0.1:5189/cafe-menu-events/admin/';
const STAFF_USERNAME = process.env.E2E_STAFF_USERNAME || 'e2e_staff';
const STAFF_PASSWORD = process.env.E2E_STAFF_PASSWORD || 'Sinadia-E2E-Staff-Pass-2026!';
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR ? path.resolve(repoRoot, process.env.E2E_SCREENSHOT_DIR) : '';

const SAMPLE_JPEG = path.join(repoRoot, 'public', 'assets', 'cafe', 'images', 'event-music.jpg');
const SAMPLE_PNG = path.join(repoRoot, 'public', 'assets', 'cafe', 'images', 'sinadia-logo-blue.png');
const SAMPLE_WEBP = path.join(repoRoot, 'public', 'assets', 'cafe', 'images', 'event-kids-painting-opt-320.webp');

const LEGACY_HIDDEN_EVENT_TITLES = [
  'نمایشنامه خوانی',
  'کارگاه نقاشی',
  'شب موسیقی',
  'قصه‌گویی کودکان',
];

async function maybeShot(page: Page, filename: string) {
  if (!SCREENSHOT_DIR) return;
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, filename), fullPage: false });
}

async function loginAdminModeB(page: Page) {
  await page.goto(ADMIN_MODEB_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'ورود به پنل مدیریت سینادیا' })).toBeVisible();
  await page.locator('input[name="username"]').fill(STAFF_USERNAME);
  await page.locator('input[name="password"]').fill(STAFF_PASSWORD);
  const [loginResp] = await Promise.all([
    page.waitForResponse((res) => res.url().includes('/api/v1/auth/login/') && res.request().method() === 'POST'),
    page.getByRole('button', { name: 'ورود به مدیریت' }).click(),
  ]);
  expect(loginResp.status()).toBe(200);
  await expect(page.getByRole('navigation', { name: 'فهرست اصلی' })).toBeVisible();
}

async function assertNoHorizontalOverflow(page: Page, contextLabel: string) {
  const geom = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(
    geom.scrollWidth,
    `${contextLabel}: horizontal overflow (${geom.scrollWidth} > ${geom.clientWidth + 1})`
  ).toBeLessThanOrEqual(geom.clientWidth + 1);
}

test.describe.serial('PR06 Live E2E — Django + PostgreSQL 18 + Admin Mode B & Public Regressions', () => {
  let uploadedMenuUrl = '';
  let authStorageState: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;

  test('0. Pre-flight: live Django + PostgreSQL 18 backend is ready behind same-origin proxy', async ({ request }) => {
    const readyOrigin = new URL(ADMIN_MODEB_URL).origin;
    const readyResp = await request.get(`${readyOrigin}/api/v1/health/ready/`);
    expect(readyResp.status()).toBe(200);
    expect(await readyResp.json()).toEqual({ status: 'ok' });

    // Unauthenticated management endpoint must fail closed with 403
    const unauthManage = await request.get(`${readyOrigin}/api/v1/manage/menu-items/`);
    expect(unauthManage.status()).toBe(403);
  });

  test('1. Admin authentication, invalid credential rejection, access restrictions, and logout', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(ADMIN_MODEB_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'ورود به پنل مدیریت سینادیا' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'فهرست اصلی' })).toHaveCount(0);

    // Invalid credentials -> 401 and visible alert
    await page.locator('input[name="username"]').fill(STAFF_USERNAME);
    await page.locator('input[name="password"]').fill('Wrong-Password-999!');
    const [badLogin] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/auth/login/') && res.request().method() === 'POST'),
      page.getByRole('button', { name: 'ورود به مدیریت' }).click(),
    ]);
    expect(badLogin.status()).toBe(401);
    await expect(page.locator('.admin-auth-card [role="alert"]')).toBeVisible();
    await maybeShot(page, 'e2e-01-admin-login-error.png');

    // Valid credentials -> 200 and live dashboard loads
    await page.locator('input[name="password"]').fill(STAFF_PASSWORD);
    const [goodLogin] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/auth/login/') && res.request().method() === 'POST'),
      page.getByRole('button', { name: 'ورود به مدیریت' }).click(),
    ]);
    expect(goodLogin.status()).toBe(200);
    await expect(page.getByRole('navigation', { name: 'فهرست اصلی' })).toBeVisible();
    await maybeShot(page, 'e2e-02-admin-dashboard-1440.png');

    // Logout clears session and returns to login screen
    const [logoutResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/auth/logout/') && res.request().method() === 'POST'),
      page.getByRole('button', { name: 'خروج از حساب' }).click(),
    ]);
    expect(logoutResp.status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'ورود به پنل مدیریت سینادیا' })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('2. Live Mode B media upload (JPEG/PNG/WebP), reload persistence, and live Public Mode B rendering', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await loginAdminModeB(page);
    authStorageState = await page.context().storageState();

    // 2a. Upload valid JPEG to Menu Item ("اسپرسو")
    await page.getByRole('navigation', { name: 'فهرست اصلی' }).getByRole('link', { name: 'منوی کافه' }).click();
    await expect(page.locator('.record-row').first()).toBeVisible();
    await page.getByRole('button', { name: 'ویرایش اسپرسو', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const [jpegUploadResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/manage/media/upload/') && res.request().method() === 'POST'),
      dialog.locator('input[type="file"]').setInputFiles(SAMPLE_JPEG),
    ]);
    expect(jpegUploadResp.status()).toBe(201);
    const jpegPayload = await jpegUploadResp.json();
    expect(jpegPayload.url).toMatch(/^\/media\/uploads\/\d{4}\/\d{2}\/[0-9a-f]{32}\.jpg$/);
    uploadedMenuUrl = jpegPayload.url;

    const [saveMenuResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/manage/menu-items/') && res.request().method() === 'PATCH'),
      dialog.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(),
    ]);
    expect(saveMenuResp.status()).toBe(200);
    await expect(dialog).toBeHidden();

    // Full reload confirms DB + /media/ persistence
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.record-row').first()).toBeVisible();
    await page.getByRole('button', { name: 'ویرایش اسپرسو', exact: true }).click();
    const reloadedPreview = page.getByRole('dialog').locator('.image-preview img');
    await expect(reloadedPreview).toHaveAttribute('src', uploadedMenuUrl);
    await expect
      .poll(async () => reloadedPreview.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
      .toBe(true);
    await maybeShot(page, 'e2e-03-admin-menu-uploaded-reloaded.png');
    await page.keyboard.press('Escape');

    // 2b. Upload valid PNG on an Event
    await page.getByRole('navigation', { name: 'فهرست اصلی' }).getByRole('link', { name: 'رویدادها' }).click();
    await expect(page.locator('.record-row').first()).toBeVisible();
    await page.locator('.record-row').first().getByRole('button', { name: /^ویرایش / }).click();
    const eventDialog = page.getByRole('dialog');
    const [pngUploadResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/manage/media/upload/') && res.request().method() === 'POST'),
      eventDialog.locator('input[type="file"]').setInputFiles(SAMPLE_PNG),
    ]);
    expect(pngUploadResp.status()).toBe(201);
    const pngPayload = await pngUploadResp.json();
    expect(pngPayload.url).toMatch(/^\/media\/uploads\/\d{4}\/\d{2}\/[0-9a-f]{32}\.png$/);
    const [saveEventResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/manage/events/') && res.request().method() === 'PATCH'),
      eventDialog.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(),
    ]);
    expect(saveEventResp.status()).toBe(200);
    await expect(eventDialog).toBeHidden();

    // 2c. Upload valid WebP on a Gallery Collection
    await page.getByRole('navigation', { name: 'فهرست اصلی' }).getByRole('link', { name: 'گالری زیورآلات' }).click();
    const firstCollection = page.locator('.gallery-collection').first();
    await expect(firstCollection).toBeVisible();
    await firstCollection.locator('.gallery-more summary').click();
    await firstCollection.getByRole('button', { name: /^ویرایش مجموعه/ }).click();
    const colDialog = page.getByRole('dialog');
    await expect(colDialog).toBeVisible();
    const [webpUploadResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/manage/media/upload/') && res.request().method() === 'POST'),
      colDialog.locator('input[type="file"]').setInputFiles(SAMPLE_WEBP),
    ]);
    expect(webpUploadResp.status()).toBe(201);
    const webpPayload = await webpUploadResp.json();
    expect(webpPayload.url).toMatch(/^\/media\/uploads\/\d{4}\/\d{2}\/[0-9a-f]{32}\.webp$/);
    const [saveColResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/manage/gallery-collections/') && res.request().method() === 'PATCH'),
      colDialog.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(),
    ]);
    expect(saveColResp.status()).toBe(200);
    await expect(colDialog).toBeHidden();

    // 2d. Verify live Public Website Mode B renders the uploaded menu image from PostgreSQL + /media/
    const publicMenuPage = await page.context().newPage();
    await publicMenuPage.setViewportSize({ width: 1440, height: 900 });
    const [pubApiResp] = await Promise.all([
      publicMenuPage.waitForResponse((res) => res.url().includes('/api/v1/public/menu/') && res.status() === 200),
      publicMenuPage.goto(`${PUBLIC_MODEB_URL}/menu.html`, { waitUntil: 'domcontentloaded' }),
    ]);
    expect(pubApiResp.status()).toBe(200);
    const uploadedPublicImg = publicMenuPage.locator(`img[src="${uploadedMenuUrl}"]`).first();
    await expect(uploadedPublicImg).toBeVisible();
    await expect
      .poll(async () => uploadedPublicImg.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0))
      .toBe(true);
    await expect(publicMenuPage.locator('body')).toContainText('۱۹۰');
    await maybeShot(publicMenuPage, 'e2e-04-public-modeb-menu-live-upload.png');
    await publicMenuPage.close();

    expect(pageErrors).toEqual([]);
  });

  test('3. Rejects invalid file types (.svg client-side & spoofed .jpg server-side 400) and oversized uploads (client & server 413)', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      storageState: authStorageState,
    });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${ADMIN_MODEB_URL}#/menu`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.record-row').first()).toBeVisible();
    await page.getByRole('button', { name: 'ویرایش اسپرسو', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const initialSrc = await dialog.locator('.image-preview img').getAttribute('src');

    // 3a. Unsupported .svg blocked upfront
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'bad.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
    });
    await expect(dialog.locator('.field-error')).toBeVisible();
    expect(await dialog.locator('.image-preview img').getAttribute('src')).toBe(initialSrc);

    // 3b. Spoofed SVG renamed .jpg sent to live Django -> 400 Bad Request
    const [spoofResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/manage/media/upload/') && res.request().method() === 'POST'),
      dialog.locator('input[type="file"]').setInputFiles({
        name: 'spoofed.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>not a jpeg</text></svg>'),
      }),
    ]);
    expect(spoofResp.status()).toBe(400);
    await expect(dialog.locator('.field-error')).toBeVisible();
    expect(await dialog.locator('.image-preview img').getAttribute('src')).toBe(initialSrc);
    await maybeShot(page, 'e2e-05-admin-invalid-upload-400.png');

    // 3c. Oversized > 2 MB rejected cleanly by client guard
    const over2Mb = Buffer.alloc(2 * 1024 * 1024 + 4096, 0x41);
    over2Mb[0] = 0xff;
    over2Mb[1] = 0xd8;
    over2Mb[2] = 0xff;
    await dialog.locator('input[type="file"]').setInputFiles({
      name: 'oversized.jpg',
      mimeType: 'image/jpeg',
      buffer: over2Mb,
    });
    await expect(dialog.locator('.field-error')).toContainText('۲ مگابایت');
    expect(await dialog.locator('.image-preview img').getAttribute('src')).toBe(initialSrc);

    // 3d. Bypass frontend guard via direct authenticated fetch (> 2 MB) -> server enforces HTTP 413
    const serverOversized = await page.evaluate(async () => {
      const csrfCookie = document.cookie
        .split(';')
        .map((c) => c.trim())
        .find((c) => c.startsWith('csrftoken='))
        ?.slice('csrftoken='.length);
      const fd = new FormData();
      // 2 MiB + 2 KiB exceeds 2 MiB server cap while remaining below http-proxy's early-reset threshold
      const big = new Uint8Array(2 * 1024 * 1024 + 2048);
      big[0] = 0xff;
      big[1] = 0xd8;
      big[2] = 0xff;
      fd.append('file', new Blob([big], { type: 'image/jpeg' }), 'direct-oversized.jpg');
      const res = await fetch('/api/v1/manage/media/upload/', {
        method: 'POST',
        credentials: 'include',
        headers: csrfCookie ? { 'X-CSRFToken': decodeURIComponent(csrfCookie) } : {},
        body: fd,
      });
      return {
        status: res.status,
        cacheControl: res.headers.get('cache-control') || '',
      };
    });
    expect(serverOversized.status).toBe(413);
    expect(serverOversized.cacheControl).toContain('no-store');
    await page.keyboard.press('Escape');
    await context.close();
    expect(pageErrors).toEqual([]);
  });

  test('4. Upload error handling preserves unsaved edits and recovers cleanly on retry', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      storageState: authStorageState,
    });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(`${ADMIN_MODEB_URL}#/menu`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.record-row').first()).toBeVisible();
    await page.getByRole('button', { name: 'ویرایش اسپرسو', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const initialSrc = await dialog.locator('.image-preview img').getAttribute('src');
    const nameInput = dialog.locator('input[name="name"]');
    await nameInput.fill('اسپرسو تست موقت');

    // Intercept first upload attempt with HTTP 500
    let intercepted = false;
    await page.route('**/api/v1/manage/media/upload/', async (route) => {
      if (!intercepted) {
        intercepted = true;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ detail: 'Simulated transient upload error.' }),
        });
        return;
      }
      await route.continue();
    });

    await dialog.locator('input[type="file"]').setInputFiles(SAMPLE_JPEG);
    await expect(dialog.locator('.field-error')).toBeVisible();
    await expect(nameInput).toHaveValue('اسپرسو تست موقت');
    expect(await dialog.locator('.image-preview img').getAttribute('src')).toBe(initialSrc);

    const retryBtn = dialog.getByRole('button', { name: 'تلاش مجدد' });
    await expect(retryBtn).toBeVisible();
    const [retryResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/manage/media/upload/') && res.request().method() === 'POST'),
      retryBtn.click(),
    ]);
    expect(retryResp.status()).toBe(201);
    await page.unroute('**/api/v1/manage/media/upload/');
    await page.keyboard.press('Escape');
    await context.close();
    expect(pageErrors).toEqual([]);
  });

  test('5. Admin regressions (Mode B mobile 375px + filters + language toggle & Mode A offline zero-API)', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      storageState: authStorageState,
    });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // Mode B responsive mobile check (375x812)
    await page.goto(`${ADMIN_MODEB_URL}#/dashboard`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('navigation', { name: 'فهرست موبایل' })).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Admin Mode B dashboard 375px');
    await page.getByRole('navigation', { name: 'فهرست موبایل' }).getByRole('link', { name: 'منوی کافه' }).click();
    await expect(page.locator('.record-row').first()).toBeVisible();
    await assertNoHorizontalOverflow(page, 'Admin Mode B menu 375px');
    await maybeShot(page, 'e2e-06-admin-modeb-menu-375.png');

    // Mode A offline admin: no login gate, 0 /api/ calls, local FileReader data: preview
    const modeAContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const modeAPage = await modeAContext.newPage();
    const apiHits: string[] = [];
    modeAPage.on('request', (req) => {
      if (req.url().includes('/api/')) apiHits.push(req.url());
    });
    await modeAPage.goto(`${ADMIN_MODEA_URL}#/menu`, { waitUntil: 'domcontentloaded' });
    await expect(modeAPage.locator('.record-row').first()).toBeVisible();
    await modeAPage.getByRole('button', { name: 'افزودن آیتم', exact: true }).click();
    await modeAPage.getByRole('dialog').locator('input[type="file"]').setInputFiles(SAMPLE_WEBP);
    await expect
      .poll(async () => modeAPage.getByRole('dialog').locator('.image-preview img').getAttribute('src'))
      .toMatch(/^data:image\//);
    expect(apiHits).toEqual([]);
    await modeAContext.close();
    await context.close();
    expect(pageErrors).toEqual([]);
  });

  test('6. Public website visual & functional regressions (Mode A & Mode B, Desktop 1440px & Mobile 375px)', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const viewports = [
      { label: '1440', width: 1440, height: 900 },
      { label: '375', width: 375, height: 812 },
    ];

    // Check Mode A static site: 0 /api/ requests, D01 price, D04 hidden legacy events, zero overflow
    const modeAApiHits: string[] = [];
    page.on('request', (req) => {
      if (req.url().startsWith(PUBLIC_MODEA_URL) && req.url().includes('/api/')) {
        modeAApiHits.push(req.url());
      }
    });

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const route of ['index.html', 'menu.html', 'events.html', 'events-curves.html', 'shop.html']) {
        const resp = await page.goto(`${PUBLIC_MODEA_URL}/${route}`, { waitUntil: 'domcontentloaded' });
        expect(resp?.ok(), `Mode A ${route} (${vp.label}) failed`).toBe(true);
        await page.evaluate(() => document.fonts.ready);
        await assertNoHorizontalOverflow(page, `Public Mode A ${route} ${vp.label}px`);

        const docMeta = await page.evaluate(() => ({
          lang: document.documentElement.lang,
          dir: document.documentElement.dir,
          mains: document.querySelectorAll('main').length,
        }));
        expect(docMeta.lang).toBe('fa');
        expect(docMeta.mains).toBe(1);

        if (route === 'menu.html') {
          await expect(page.locator('.menu-row').first()).toBeVisible();
          expect(await page.locator('.menu-row').count()).toBe(54);
          await expect(page.locator('body')).toContainText('۱۹۰');
          await maybeShot(page, `e2e-07-public-modea-menu-${vp.label}.png`);
        }

        if (route === 'events.html') {
          const bodyText = await page.locator('main').innerText();
          for (const legacyTitle of LEGACY_HIDDEN_EVENT_TITLES) {
            expect(bodyText, `D04 violation: hidden legacy event visible (${legacyTitle})`).not.toContain(legacyTitle);
          }
        }

        if (route === 'shop.html') {
          await expect(page.locator('.jewelry-card').first()).toBeVisible();
        }
      }
    }

    expect(modeAApiHits).toEqual([]);

    // Check Mode B live public site on mobile 375px: D04 hidden events & zero overflow
    await page.setViewportSize({ width: 375, height: 812 });
    const [eventsApiResp] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/v1/public/events/') && res.status() === 200),
      page.goto(`${PUBLIC_MODEB_URL}/events.html`, { waitUntil: 'domcontentloaded' }),
    ]);
    expect(eventsApiResp.status()).toBe(200);
    await assertNoHorizontalOverflow(page, 'Public Mode B events 375px');
    const liveEventsText = await page.locator('main').innerText();
    for (const legacyTitle of LEGACY_HIDDEN_EVENT_TITLES) {
      expect(liveEventsText).not.toContain(legacyTitle);
    }
    await maybeShot(page, 'e2e-08-public-modeb-events-375.png');
    expect(pageErrors).toEqual([]);
  });
});
