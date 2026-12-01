import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url), { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), port = String(7500 + process.pid % 200), base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'preview', '--configLoader', 'runner', '--host', '127.0.0.1', '--port', port, '--strictPort'], { cwd: root, windowsHide: true, stdio: 'pipe' });
let log = '', browser;
server.stdout.on('data', d => log += d); server.stderr.on('data', d => log += d);
const checks = process.env.CATEGORY_FILTER_ONLY ? JSON.parse(await readFile(path.join(root, 'verification/category-results.json'), 'utf8')).checks : [], errors = [], consoleErrors = [];
const check = (ok, name) => { if (!ok) throw Error(name); checks.push(name); };
try {
  for (let i = 0; i < 80; i++) { if (log.includes('Local:')) break; if (i === 79) throw Error(log); await new Promise(r => setTimeout(r, 100)); }
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); page.setDefaultTimeout(8000);
  page.on('pageerror', e => consoleErrors.push(e.message)); page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  await page.goto(`${base}/#/events`); await page.evaluate(() => document.fonts.ready);
  if (!process.env.CATEGORY_FILTER_ONLY) {
  await page.getByRole('button', { name: 'دسته‌بندی‌ها', exact: true }).click();
  check(await page.locator('.category-row').count() === 3, 'Three source event categories preserved');
  await page.getByRole('button', { name: 'حذف هنری', exact: true }).click(); check((await page.getByRole('dialog').innerText()).includes('ابتدا رویدادهای این دسته'), 'Referenced event category cannot be deleted');
  await page.getByRole('button', { name: 'افزودن دسته‌بندی', exact: true }).click(); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(); check(await page.locator('[aria-invalid=true]').count() === 1, 'Empty category name rejected');
  await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('هنری'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(); check((await page.getByRole('dialog').innerText()).includes('از قبل وجود دارد'), 'Duplicate event category rejected');
  await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('دسته آزمایشی رویداد'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
  const filter = page.getByRole('combobox', { name: 'فیلتر دسته‌بندی', exact: true });
  check(await filter.locator('option', { hasText: 'دسته آزمایشی رویداد' }).count() === 1, 'New category is immediately available in event filters');
  await page.getByRole('button', { name: 'افزودن رویداد', exact: true }).click(); await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('رویداد بررسی دسته'); await page.getByRole('combobox', { name: 'دسته‌بندی رویداد', exact: true }).selectOption({ label: 'دسته آزمایشی رویداد' }); await page.getByRole('dialog').getByLabel('برچسب تاریخ', { exact: true }).fill('تاریخ آزمایشی، نیازمند تأیید'); await page.getByRole('dialog').getByLabel('ساعت رویداد', { exact: true }).fill('17:00'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
  await filter.selectOption({ label: 'دسته آزمایشی رویداد' }); check(await page.locator('.record-row').count() === 1, 'Event can be assigned to the new category and filtered');
  await page.getByRole('button', { name: 'دسته‌بندی‌ها', exact: true }).click(); await page.getByRole('button', { name: 'ویرایش دسته آزمایشی رویداد', exact: true }).click(); await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('دسته ویرایش‌شده'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(); check(await page.locator('.record-row').count() === 1 && await filter.locator('option:checked').innerText() === 'دسته ویرایش‌شده', 'Renaming preserves category ID and event assignment');
  await page.getByRole('button', { name: 'دسته‌بندی‌ها', exact: true }).click(); await page.getByRole('button', { name: 'بالا بردن دسته ویرایش‌شده', exact: true }).click(); check((await page.locator('.category-row').nth(2).innerText()).includes('دسته ویرایش‌شده'), 'Event category reorder'); await page.getByRole('button', { name: 'حذف دسته ویرایش‌شده', exact: true }).click(); check((await page.getByRole('dialog').innerText()).includes('ابتدا رویدادهای این دسته'), 'New category deletion also protects its assigned event');
  for (const width of [320,390,768,1440]) { await page.setViewportSize({ width, height: 900 }); const metrics = await page.getByRole('dialog').evaluate(d => ({ width: d.clientWidth, scroll: d.scrollWidth, right: d.getBoundingClientRect().right })); check(metrics.scroll <= metrics.width + 1 && metrics.right <= width, `Category manager layout ${width}`); if (width === 320 || width === 1440) await page.screenshot({ path: path.join(root, 'verification', `event-categories-${width}.png`), fullPage: false }); }
  await page.getByRole('button', { name: 'بستن پنجره', exact: true }).click(); await page.getByRole('button', { name: 'ویرایش رویداد بررسی دسته', exact: true }).click(); await page.getByRole('combobox', { name: 'دسته‌بندی رویداد', exact: true }).selectOption('arts'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(); check(await page.locator('.record-row').count() === 0, 'Moving an event updates its category filter');
  await page.getByRole('button', { name: 'دسته‌بندی‌ها', exact: true }).click(); await page.getByRole('button', { name: 'حذف دسته ویرایش‌شده', exact: true }).click(); await page.getByRole('button', { name: 'حذف مورد', exact: true }).click(); check(await filter.locator('option', { hasText: 'دسته ویرایش‌شده' }).count() === 0, 'Empty event category can be deleted'); await filter.selectOption('all'); check(await page.locator('.record-row').count() === 5, 'Category deletion preserves all events');
  await page.goto(`${base}/#/menu`); await page.getByRole('button', { name: 'دسته‌بندی‌ها', exact: true }).click(); check(await page.locator('.category-row').count() === 9, 'Existing menu category manager preserved'); await page.getByRole('button', { name: 'افزودن دسته‌بندی', exact: true }).click(); await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('دسته آزمایشی منو'); await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click(); check(await page.getByRole('combobox', { name: 'فیلتر دسته‌بندی' }).locator('option', { hasText: 'دسته آزمایشی منو' }).count() === 1, 'Menu category creation remains functional'); await page.getByRole('button', { name: 'افزودن آیتم', exact: true }).click(); check(await page.getByRole('dialog').locator('select[name=category] option', { hasText: 'دسته آزمایشی منو' }).count() === 1, 'New menu category is available in item forms'); await page.keyboard.press('Escape');
  } else {
    await page.getByRole('button', { name: 'دسته‌بندی‌ها', exact: true }).click();
    await page.getByRole('button', { name: 'افزودن دسته‌بندی', exact: true }).click();
    await page.getByRole('dialog').getByLabel('نام', { exact: true }).fill('دسته بررسی فیلتر');
    await page.getByRole('button', { name: 'ذخیره تغییرات', exact: true }).click();
    await page.getByRole('combobox', { name: 'فیلتر دسته‌بندی', exact: true }).selectOption({ label: 'دسته بررسی فیلتر' });
    check(await page.locator('.record-row').count() === 0, 'An empty category can be selected as a filter');
    await page.getByRole('button', { name: 'دسته‌بندی‌ها', exact: true }).click();
    await page.getByRole('button', { name: 'حذف دسته بررسی فیلتر', exact: true }).click();
    await page.getByRole('button', { name: 'حذف مورد', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('select[aria-label="فیلتر دسته‌بندی"]').value === 'all');
    check(await page.locator('.record-row').count() === 4, 'Deleting the selected category resets filtering and preserves events');
  }
  check(!consoleErrors.length, 'No browser console errors');
} catch (e) { errors.push(e.stack); console.error(e.stack); process.exitCode = 1; }
finally { await browser?.close(); server.kill(); await writeFile(path.join(root, 'verification/category-results.json'), JSON.stringify({ checks, errors, consoleErrors }, null, 2)); console.log(JSON.stringify({ checks: checks.length, errors, consoleErrors })); }
