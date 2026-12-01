// Targeted regression for inline options and nested Back navigation.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url), { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), port = String(6900 + process.pid % 200), base = `http://127.0.0.1:${port}`;
const prior = JSON.parse(await readFile(path.join(root, 'verification/gallery-results.json'), 'utf8'));
const checks = [...prior.checks], errors = [], consoleErrors = [], failedRequests = [], externalRequests = [];
const server = spawn(process.execPath, [path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'preview', '--configLoader', 'runner', '--host', '127.0.0.1', '--port', port, '--strictPort'], { cwd: root, windowsHide: true, stdio: 'pipe' });
let log = '', browser;
server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
function check(ok, name) { if (!ok) throw Error(name); checks.push(name); }
try {
  for (let i = 0; i < 80; i++) { if (log.includes('Local:')) break; if (i === 79) throw Error(log); await new Promise(r => setTimeout(r, 100)); }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(8000);
  page.on('pageerror', e => consoleErrors.push(e.message)); page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('requestfailed', r => failedRequests.push(r.url())); page.on('request', r => { if (!r.url().startsWith(base) && !r.url().startsWith('data:')) externalRequests.push(r.url()); });
  await page.goto(`${base}/#/collections?audience=men`); await page.evaluate(() => document.fonts.ready);
  await page.getByRole('button', { name: 'افزودن مجموعه', exact: true }).click(); await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('مجموعه آزمایشی'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
  await page.locator('.gallery-collection').filter({ hasText: 'مجموعه آزمایشی' }).locator('summary').click();
  await page.getByRole('button', { name: 'حذف مجموعه مجموعه آزمایشی مردانه', exact: true }).click(); await page.getByRole('button', { name: 'حذف مورد', exact: true }).click(); check(await page.locator('.gallery-collection').count() === 3, 'Empty collection delete is reachable above mobile navigation');
  for (const width of [320,360,375,390,414,430,768,1024,1280,1440]) {
    await page.setViewportSize({ width, height: 900 }); await page.locator('.gallery-collection').first().locator('summary').click();
    const metrics = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: innerWidth, button: document.querySelector('details[open] button:last-child')?.getBoundingClientRect().width }));
    check(metrics.document <= metrics.viewport + 1 && metrics.button >= 44, `Expanded options geometry and target size ${width}`);
    if ([320,390,1440].includes(width)) { await page.evaluate(async () => Promise.all([...document.images].map(i => i.decode().catch(() => {})))); await page.screenshot({ path: path.join(root, 'verification', `gallery-options-${width}.png`), fullPage: true }); }
    await page.locator('.gallery-collection').first().locator('summary').click();
  }
  await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole('button', { name: 'باز کردن انگشتر مردانه', exact: true }).click(); await page.getByRole('button', { name: 'افزودن آیتم گالری', exact: true }).click(); await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('آیتم بررسی مسیر'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
  await page.getByRole('button', { name: 'همهٔ مجموعه‌های مردانه', exact: true }).click(); await page.goBack(); await page.locator('.gallery-summary').waitFor(); check(await page.locator('.gallery-item-row').count() === 1, 'Back returns to its parent collection without losing local items');
  await page.getByRole('button', { name: 'ویرایش مجموعه', exact: true }).click(); await page.getByRole('combobox', { name: 'مخاطب مجموعه', exact: true }).selectOption('women'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(); check(await page.getByRole('heading', { name: 'انگشتر زنانه', exact: true }).count() === 1 && await page.locator('.gallery-item-row').count() === 1, 'Changing collection audience preserves its child items');
  check(!consoleErrors.length, 'No browser errors after options repair'); check(!failedRequests.length, 'No failed requests after options repair'); check(!externalRequests.length, 'No external requests after options repair');
} catch (e) { errors.push(e.stack); console.error(e.stack); process.exitCode = 1; }
finally { await browser?.close(); server.kill(); await writeFile(path.join(root, 'verification/gallery-results.json'), JSON.stringify({ checks, errors, consoleErrors, failedRequests, externalRequests }, null, 2)); console.log(JSON.stringify({ checks: checks.length, errors, consoleErrors, failedRequests, externalRequests })); }
