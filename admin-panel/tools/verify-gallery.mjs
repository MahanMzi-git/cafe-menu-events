import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url), { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = String(6600 + process.pid % 250), base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'preview', '--configLoader', 'runner', '--host', '127.0.0.1', '--port', port, '--strictPort'], { cwd: root, windowsHide: true, stdio: 'pipe' });
let log = '', browser, page;
server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
const checks = [], errors = [], consoleErrors = [], failedRequests = [], externalRequests = [];
function check(ok, name) { if (!ok) throw Error(name); checks.push(name); }
async function imageReady() { await page.evaluate(async () => { document.querySelectorAll('img').forEach(i => i.loading = 'eager'); await Promise.all([...document.images].map(i => i.decode().catch(() => {}))); }); }
async function geometry(name) {
  const result = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > innerWidth + 1, broken: [...document.images].filter(i => i.complete && !i.naturalWidth).length, rtl: document.documentElement.dir === 'rtl' }));
  check(!result.overflow && !result.broken && result.rtl, name);
}
async function navigate(hash) { await page.evaluate(value => location.hash = value, hash); await page.waitForURL(`${base}/#${hash}`); }
async function openCollection(id, audience = 'women') { await navigate(`/collections?audience=${audience}&collection=${id}`); await page.locator('.gallery-summary').waitFor(); }
async function addItem(name) {
  await page.getByRole('button', { name: 'افزودن آیتم گالری', exact: true }).click();
  await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
}
try {
  for (let i = 0; i < 80; i++) { if (log.includes('Local:')) break; if (i === 79) throw Error(log); await new Promise(r => setTimeout(r, 100)); }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => consoleErrors.push(e.message)); page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('requestfailed', r => failedRequests.push(r.url())); page.on('request', r => { if (!r.url().startsWith(base) && !r.url().startsWith('data:')) externalRequests.push(r.url()); });
  await page.goto(`${base}/#/collections`); await page.evaluate(() => document.fonts.ready);
  check(await page.locator('.gallery-collection').count() === 4, 'Women section contains four source collections');
  await page.getByRole('tab', { name: /^مردانه/ }).click(); await page.waitForFunction(() => document.querySelectorAll('.gallery-collection').length === 3);
  check(true, 'Men section contains three source collections');
  await page.getByRole('tab', { name: /^زنانه/ }).click(); await page.getByRole('button', { name: 'باز کردن گردنبند زنانه', exact: true }).click();
  await page.getByRole('heading', { name: 'گردنبند زنانه', exact: true }).waitFor();
  check(await page.getByRole('button', { name: 'افزودن اولین آیتم', exact: true }).count() === 1, 'No fabricated initial product records');
  await page.getByRole('button', { name: 'افزودن اولین آیتم', exact: true }).click();
  check(await page.getByRole('combobox', { name: 'مجموعهٔ آیتم', exact: true }).inputValue() === 'women-necklaces', 'Create defaults to selected parent');
  await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(); check(await page.locator('[aria-invalid=true]').count() === 1, 'Item name is required'); await page.keyboard.press('Escape');
  for (const [collection, audience, count, prefix] of [['women-necklaces', 'women', 10, 'گردنبند نمونه'], ['men-rings', 'men', 15, 'انگشتر نمونه'], ['women-bracelets', 'women', 5, 'دستبند نمونه']]) {
    await openCollection(collection, audience);
    for (let i = 1; i <= count; i++) await addItem(`${prefix} ${i}`);
    check(await page.locator('.gallery-item-row').count() === count, `${collection} supports ${count} independent items`);
    console.log(`Gallery group passed: ${collection}, ${count} items`);
  }
  await navigate('/collections?audience=women'); await page.locator('.gallery-collection').first().waitFor();
  check((await page.locator('[data-collection-id="women-necklaces"] .gallery-cover').innerText()).includes('۱۰'), 'Necklace count is derived from children');
  check((await page.locator('[data-collection-id="women-bracelets"] .gallery-cover').innerText()).includes('۵'), 'Bracelet count is derived from children');
  const necklaceCard = page.locator('[data-collection-id="women-necklaces"]');
  await necklaceCard.locator('summary').click(); await page.getByRole('button', { name: 'حذف مجموعه گردنبند زنانه', exact: true }).click();
  check(await page.getByRole('dialog').count() === 0, 'A collection containing items cannot be deleted');
  check((await page.locator('.toast').innerText()).includes('منتقل'), 'Collection deletion guard explains the recovery');
  await necklaceCard.locator('summary').click();
  await openCollection('women-necklaces');
  await page.locator('.gallery-item-row').first().getByRole('button', { name: /^پایین بردن/ }).click();
  check((await page.locator('.gallery-item-row').first().innerText()).includes('گردنبند نمونه 2'), 'Item reorder stays within its collection');
  await page.getByRole('textbox', { name: 'جست‌وجوی آیتم‌های مجموعه', exact: true }).fill('ناشناخته'); check(await page.locator('.gallery-item-row').count() === 0, 'Per-collection search empty state'); await page.getByRole('button', { name: 'پاک کردن فیلترها', exact: true }).click();
  await page.locator('.gallery-item-row').first().getByRole('button', { name: 'انتشار نمایشی', exact: true }).click(); await page.getByRole('combobox', { name: 'وضعیت آیتم گالری' }).selectOption('published'); check(await page.locator('.gallery-item-row').count() === 1, 'Item publication state and filter'); await page.getByRole('combobox', { name: 'وضعیت آیتم گالری' }).selectOption('all');
  for (const width of [320,360,375,390,414,430,768,1024,1280,1440]) {
    await page.setViewportSize({ width, height: 900 }); await navigate('/collections?audience=women'); await imageReady(); await geometry(`Collection hierarchy ${width}`);
    if ([320,390,1440].includes(width)) await page.screenshot({ path: path.join(root, 'verification', `gallery-collections-${width}.png`), fullPage: true });
    await openCollection('men-rings', 'men'); await geometry(`15-item collection ${width}`);
    if ([320,390,1440].includes(width)) await page.screenshot({ path: path.join(root, 'verification', `gallery-items-${width}.png`), fullPage: false });
  }
  await page.setViewportSize({ width: 390, height: 844 }); await openCollection('women-necklaces');
  await page.getByRole('button', { name: 'ویرایش گردنبند نمونه 1', exact: true }).click();
  await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('گردنبند ویرایش‌شده');
  await page.getByRole('dialog').getByLabel('توضیحات', { exact: true }).fill('توضیح آزمایشی برای بررسی ویرایش آیتم');
  await page.getByRole('combobox', { name: 'مجموعهٔ آیتم' }).selectOption('women-bracelets');
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles(path.join(root, 'public/assets/jewelry/women-necklaces-tassel.webp')); await page.waitForFunction(() => document.querySelector('.image-preview img')?.src.startsWith('data:'));
  await page.screenshot({ path: path.join(root, 'verification/gallery-item-editor-390.png'), fullPage: false }); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
  check(await page.locator('.gallery-item-row').count() === 9, 'Item transfer removes it from the former parent'); await openCollection('women-bracelets'); check(await page.locator('.gallery-item-row').count() === 6, 'Item transfer adds it to the new parent');
  await page.getByRole('button', { name: 'جزئیات گردنبند ویرایش‌شده', exact: true }).click(); check((await page.getByRole('dialog').innerText()).includes('دستبند'), 'Item details show its collection'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'باز کردن جست‌وجو', exact: true }).click(); await page.getByRole('textbox', { name: 'جست‌وجو در محتوا', exact: true }).fill('گردنبند ویرایش‌شده'); await page.locator('.search-results button').first().click(); await page.getByRole('dialog').waitFor(); check(page.url().includes('collection=women-bracelets'), 'Global item search opens its parent context'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'حذف گردنبند ویرایش‌شده', exact: true }).click(); await page.getByRole('button', { name: 'انصراف', exact: true }).click(); check(await page.locator('.gallery-item-row').count() === 6, 'Item delete can be cancelled'); await page.getByRole('button', { name: 'حذف گردنبند ویرایش‌شده', exact: true }).click(); await page.getByRole('button', { name: 'حذف مورد', exact: true }).click(); check(await page.locator('.gallery-item-row').count() === 5, 'Individual item deletion preserves siblings');
  await navigate('/collections?audience=men'); await page.getByRole('button', { name: 'افزودن مجموعه', exact: true }).click(); check(await page.getByRole('combobox', { name: 'مخاطب مجموعه', exact: true }).inputValue() === 'men', 'New collection inherits selected audience'); await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('مجموعه آزمایشی'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(); check(await page.locator('.gallery-collection').count() === 4, 'Collection creation remains functional');
  const added = page.locator('.gallery-collection').filter({ hasText: 'مجموعه آزمایشی' }); await added.locator('summary').click(); await page.getByRole('button', { name: 'حذف مجموعه مجموعه آزمایشی مردانه', exact: true }).click(); await page.getByRole('button', { name: 'حذف مورد', exact: true }).click(); check(await page.locator('.gallery-collection').count() === 3, 'Empty collection can be deleted');
  await openCollection('men-rings','men'); await page.getByRole('button', { name: 'همهٔ مجموعه‌های مردانه', exact: true }).click(); await page.goBack(); await page.locator('.gallery-summary').waitFor(); check(await page.locator('.gallery-item-row').count() === 15, 'Browser Back preserves nested context and in-session items');
  check(!consoleErrors.length, 'No browser errors'); check(!failedRequests.length, 'No failed requests'); check(!externalRequests.length, 'No external requests');
} catch (e) { errors.push(e.stack); console.error(e.stack); if (page) await page.screenshot({ path: path.join(root, 'verification/gallery-failure.png'), fullPage: false }); process.exitCode = 1; }
finally { await browser?.close(); server.kill(); await writeFile(path.join(root, 'verification/gallery-results.json'), JSON.stringify({ checks, errors, consoleErrors, failedRequests, externalRequests }, null, 2)); console.log(JSON.stringify({ checks: checks.length, errors, consoleErrors, failedRequests, externalRequests })); }
