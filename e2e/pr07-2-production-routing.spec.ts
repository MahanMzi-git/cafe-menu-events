import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * PR07 Phase 7.2 — Real Browser Verification of Single-Origin Production Bundles
 *
 * Serves the ACTUAL built production bundles:
 *   - Public Mode B (base: `/`, VITE_API_BASE_URL=/api/v1) from `dist/`
 *   - Admin Mode B  (base: `/admin/`, VITE_ADMIN_API_BASE_URL=/api/v1) from `admin-panel/dist/`
 * behind a local Node HTTP server enforcing the exact Phase 7.2 Nginx routing contract:
 *   - Dotfiles (`/.env`, `/admin/.env`, `/assets/.git/config`, etc.) -> 404
 *   - `/admin` -> 301 `/admin/`
 *   - `/admin/assets/*` -> static file or real HTTP 404 (never index.html)
 *   - `/admin/*` -> static file or SPA fallback `/admin/index.html`
 *   - `/assets/*` -> static file or real HTTP 404
 *   - `/` & explicit `.html` pages -> static file or real HTTP 404 for unknown paths
 *   - `/api/v1/*` -> same-origin API responses (no cross-origin requests permitted)
 */

const REPO_ROOT = process.cwd();
let tempBuildRoot: string | null = null;
let PUBLIC_ROOT = process.env.PROD_PUBLIC_ROOT ? path.resolve(process.env.PROD_PUBLIC_ROOT) : '';
let ADMIN_ROOT = process.env.PROD_ADMIN_ROOT ? path.resolve(process.env.PROD_ADMIN_ROOT) : '';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
};

function safeResolve(rootDir: string, relPath: string): string | null {
  const resolved = path.resolve(rootDir, relPath.replace(/^\/+/, ''));
  if (!resolved.startsWith(rootDir + path.sep) && resolved !== rootDir) {
    return null;
  }
  return resolved;
}

function sendFile(res: http.ServerResponse, filePath: string, cacheControl: string) {
  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': String(stat.size),
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
  });
  fs.createReadStream(filePath).pipe(res);
}

let server: http.Server;
let origin = '';
const apiRequests: string[] = [];

test.beforeAll(async () => {
  test.setTimeout(120_000);
  if (!PUBLIC_ROOT || !ADMIN_ROOT) {
    const tmpParent = path.join(REPO_ROOT, '.tmp-playwright-results');
    fs.mkdirSync(tmpParent, { recursive: true });
    tempBuildRoot = fs.mkdtempSync(path.join(tmpParent, 'sinadia-pr07-2-'));
    PUBLIC_ROOT = path.join(tempBuildRoot, 'public');
    ADMIN_ROOT = path.join(tempBuildRoot, 'admin-site', 'admin');
    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    execFileSync(
      npxCmd,
      ['vite', 'build', '--configLoader', 'runner', '--outDir', PUBLIC_ROOT],
      {
        cwd: REPO_ROOT,
        env: { ...process.env, VITE_API_BASE_URL: '/api/v1' },
        stdio: 'pipe',
        shell: process.platform === 'win32',
      },
    );
    execFileSync(
      npxCmd,
      ['vite', 'build', '--configLoader', 'runner', '--base=/admin/', '--outDir', ADMIN_ROOT],
      {
        cwd: path.join(REPO_ROOT, 'admin-panel'),
        env: { ...process.env, VITE_ADMIN_API_BASE_URL: '/api/v1' },
        stdio: 'pipe',
        shell: process.platform === 'win32',
      },
    );
  }

  expect(fs.existsSync(path.join(PUBLIC_ROOT, 'index.html'))).toBeTruthy();
  expect(fs.existsSync(path.join(ADMIN_ROOT, 'index.html'))).toBeTruthy();

  server = http.createServer((req, res) => {
    const rawUrl = req.url || '/';
    const pathname = decodeURIComponent(rawUrl.split('?')[0]);

    // 1. Dotfile protection at every depth
    if (/\/\.(?!well-known(?:\/|$))/.test(pathname)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    // 2. Same-origin /api/v1/* endpoints
    if (pathname.startsWith('/api/v1/')) {
      apiRequests.push(pathname);
      if (pathname === '/api/v1/auth/me/') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ detail: 'Authentication credentials were not provided.' }));
        return;
      }
      if (pathname === '/api/v1/auth/csrf/') {
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': 'csrftoken=testtoken123; Path=/; SameSite=Lax',
        });
        res.end(JSON.stringify({ csrfToken: 'testtoken123' }));
        return;
      }
      if (pathname === '/api/v1/public/catalog/' || pathname === '/api/v1/public/menu/' || pathname === '/api/v1/public/events/' || pathname === '/api/v1/public/gallery/' || pathname === '/api/v1/public/settings/') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          site_settings: { brand_name: 'خانه سینادیا', phone: '021-00000000', instagram: 'sinadia', address: 'تهران' },
          menu_categories: [{ id: 'coffee', name: 'قهوه', position: 0 }],
          menu_items: [{ id: 'espresso', name: 'اسپرسو', category: 'coffee', price: 190000, available: true, featured: true, position: 0, description: '', image: '' }],
          homepage_favorites: [{ group: 'coffee', menu_item_id: 'espresso', position: 0 }],
          event_categories: [],
          events: [],
          gallery_collections: [],
          editorial_blocks: [],
        }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Not found.' }));
      return;
    }

    // 3. Admin SPA (/admin -> 301 /admin/, /admin/assets/* -> =404, /admin/* -> /admin/index.html)
    if (pathname === '/admin') {
      res.writeHead(301, { Location: '/admin/' });
      res.end();
      return;
    }
    if (pathname.startsWith('/admin/assets/')) {
      const target = safeResolve(ADMIN_ROOT, pathname.slice('/admin/'.length));
      if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
        sendFile(res, target, 'public, max-age=31536000, immutable');
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      }
      return;
    }
    if (pathname.startsWith('/admin/')) {
      const rel = pathname.slice('/admin/'.length);
      const target = rel ? safeResolve(ADMIN_ROOT, rel) : null;
      if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
        sendFile(res, target, 'no-cache');
      } else {
        sendFile(res, path.join(ADMIN_ROOT, 'index.html'), 'no-cache');
      }
      return;
    }

    // 4. Strict /media/ allowlist (non-matching paths return 404, never index.html)
    if (pathname.startsWith('/media/')) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    // 5. Public /assets/* -> strict =404 (never falls back to index.html)
    if (pathname.startsWith('/assets/')) {
      const target = safeResolve(PUBLIC_ROOT, pathname);
      if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
        sendFile(res, target, 'public, max-age=31536000, immutable');
      } else {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      }
      return;
    }

    // 6. Public SPA root & client-side routes -> try_files $uri $uri/ /index.html
    const rel = pathname === '/' ? 'index.html' : pathname;
    const target = safeResolve(PUBLIC_ROOT, rel);
    if (target && fs.existsSync(target) && fs.statSync(target).isFile()) {
      sendFile(res, target, 'no-cache');
      return;
    }
    sendFile(res, path.join(PUBLIC_ROOT, 'index.html'), 'no-cache');
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        origin = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

test.afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (tempBuildRoot) {
    fs.rmSync(tempBuildRoot, { recursive: true, force: true });
  }
});

test.describe('PR07 Phase 7.2 — Single-Origin Production Routing & Browser Verification', () => {
  test('Public homepage, SPA deep-links + refresh, hashed assets, strict /assets/ 404, API/media isolation, and zero cross-origin calls', async ({ page, request }) => {
    const crossOriginRequests: string[] = [];
    const failedAssets: string[] = [];
    const loadedPublicAssets: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (/^https?:\/\//i.test(url) && !url.startsWith(origin)) {
        crossOriginRequests.push(url);
      }
    });
    page.on('response', (res) => {
      if (res.url().includes('/assets/')) {
        if (res.status() >= 400) {
          failedAssets.push(`${res.status()} ${res.url()}`);
        } else if (res.status() === 200) {
          loadedPublicAssets.push(res.url());
        }
      }
    });

    await page.goto(`${origin}/`, { waitUntil: 'load' });
    await page.waitForLoadState('domcontentloaded');
    await expect(page).toHaveTitle(/خانه سینادیا/);
    expect(failedAssets).toEqual([]);
    expect(crossOriginRequests).toEqual([]);
    expect(loadedPublicAssets.some((u) => /\/assets\/main-.*\.js$/.test(u))).toBeTruthy();
    expect(loadedPublicAssets.some((u) => /\/assets\/main-.*\.css$/.test(u))).toBeTruthy();

    // Real router routes (.html entries) AND client-side SPA paths without physical files load & survive refresh
    for (const spaRoute of ['/menu.html', '/events.html', '/shop.html', '/menu', '/events']) {
      const resp = await page.goto(`${origin}${spaRoute}`, { waitUntil: 'networkidle' });
      expect(resp?.status(), `Direct visit failed for ${spaRoute}`).toBe(200);
      await expect(page).toHaveTitle(/سینادیا/);
      const reloadResp = await page.reload({ waitUntil: 'networkidle' });
      expect(reloadResp?.status(), `Refresh failed for ${spaRoute}`).toBe(200);
      await expect(page).toHaveTitle(/سینادیا/);
    }

    // Missing public hashed asset returns real HTTP 404 (never falls back to index.html)
    const missingAsset = await request.get(`${origin}/assets/does-not-exist.js`);
    expect(missingAsset.status()).toBe(404);
    expect((await missingAsset.text()).toLowerCase()).not.toContain('<!doctype html>');

    // Unknown API path returns JSON 404 without SPA fallback
    const unknownApi = await request.get(`${origin}/api/v1/nonexistent-endpoint/`);
    expect(unknownApi.status()).toBe(404);
    expect(unknownApi.headers()['content-type']).toContain('application/json');

    // Non-allowlisted /media/ paths return 404 without SPA fallback
    for (const badMedia of ['/media/uploads/2026/12/evil.svg', '/media/quarantine/test.jpg']) {
      const r = await request.get(`${origin}${badMedia}`);
      expect(r.status(), `Expected 404 for ${badMedia}`).toBe(404);
    }
  });

  test('Admin SPA /admin redirect, /admin/ homepage, nested route + refresh, hashed assets, missing asset 404, and same-origin API', async ({ page, request }) => {
    apiRequests.length = 0;
    const crossOriginRequests: string[] = [];
    const adminAssetsLoaded: string[] = [];
    page.on('request', (req) => {
      const url = req.url();
      if (/^https?:\/\//i.test(url) && !url.startsWith(origin)) {
        crossOriginRequests.push(url);
      }
    });
    page.on('response', (res) => {
      if (res.url().includes('/admin/assets/') && res.status() === 200) {
        adminAssetsLoaded.push(res.url());
      }
    });

    // /admin redirects 301 -> /admin/
    const redir = await request.get(`${origin}/admin`, { maxRedirects: 0 });
    expect(redir.status()).toBe(301);
    expect(redir.headers()['location']).toBe('/admin/');

    // /admin/ loads Admin Mode B login screen & hashed /admin/assets/*
    await page.goto(`${origin}/admin/`, { waitUntil: 'networkidle' });
    await expect(page).toHaveTitle(/مدیریت (خانه )?سینادیا/);
    await expect(page.getByRole('heading', { name: 'ورود به پنل مدیریت سینادیا' })).toBeVisible();
    expect(adminAssetsLoaded.some((u) => /\/admin\/assets\/index-.*\.js$/.test(u))).toBeTruthy();
    expect(adminAssetsLoaded.some((u) => /\/admin\/assets\/index-.*\.css$/.test(u))).toBeTruthy();
    expect(apiRequests.some((p) => p === '/api/v1/auth/me/')).toBeTruthy();
    expect(crossOriginRequests).toEqual([]);

    // Nested client-side route under /admin/ loads AND survives browser refresh
    const nestedResp = await page.goto(`${origin}/admin/menu/items`, { waitUntil: 'networkidle' });
    expect(nestedResp?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'ورود به پنل مدیریت سینادیا' })).toBeVisible();
    const reloadResp = await page.reload({ waitUntil: 'networkidle' });
    expect(reloadResp?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'ورود به پنل مدیریت سینادیا' })).toBeVisible();

    // Missing Admin hashed asset returns real HTTP 404 (never index.html)
    const missingAdminAsset = await request.get(`${origin}/admin/assets/nonexistent-chunk.js`);
    expect(missingAdminAsset.status()).toBe(404);

    // Dotfiles at every depth return 404
    for (const dotPath of ['/.env', '/.git/HEAD', '/assets/.env', '/admin/.env', '/admin/assets/.git/config']) {
      const r = await request.get(`${origin}${dotPath}`);
      expect(r.status(), `Expected 404 for ${dotPath}`).toBe(404);
    }
  });
});
