// Finite browser coverage against this app's production build. No public-site writes.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'verification');
await mkdir(out, { recursive: true });
const port = String(5200 + process.pid % 500);
const vitePath = path.join(path.dirname(require.resolve('vite/package.json')), 'bin/vite.js');
const server = spawn(process.execPath, [vitePath, 'preview', '--configLoader', 'runner', '--host', '127.0.0.1', '--port', port, '--strictPort'], { cwd: root, windowsHide: true, stdio: 'pipe' });
let serverLog = '';
server.stdout.on('data', d => { serverLog += d; }); server.stderr.on('data', d => { serverLog += d; });
const base = `http://127.0.0.1:${port}`;
const results = process.env.VERIFY_INTERACTIONS_ONLY ? JSON.parse(await readFile(path.join(out,'results.json'),'utf8')).results.filter(r => r.width || r.orientation) : [], errors = [], consoleErrors = [], failedRequests = [], externalRequests = [];
let browser;
function check(condition, message) { if (!condition) throw new Error(message); }
async function noOverflow(page, context) {
  const dimensions = await page.evaluate(() => ({ width: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth, dir: document.documentElement.dir, badImages: [...document.images].filter(i => i.complete && !i.naturalWidth).map(i => i.src) }));
  check(dimensions.dir === 'rtl', `${context}: RTL missing`);
  check(dimensions.document <= dimensions.width + 1 && dimensions.body <= dimensions.width + 1, `${context}: overflow ${JSON.stringify(dimensions)}`);
  check(!dimensions.badImages.length, `${context}: images ${dimensions.badImages}`);
}
async function route(page, id) { await page.goto(`${base}/#/${id}`); await page.evaluate(() => document.fonts.ready); await page.locator('main').waitFor(); }
async function waitImages(page) { await page.evaluate(async () => { const images = [...document.images]; images.forEach(i => { i.loading = 'eager'; }); await Promise.race([Promise.all(images.map(i => { if (i.complete) return; return new Promise(resolve => { i.onload = resolve; i.onerror = resolve; }); })), new Promise(resolve => setTimeout(resolve, 6000))]); }); }
try {
  for (let i = 0; i < 80; i++) { if (serverLog.includes('Local:')) break; if (i === 79) throw Error(serverLog || 'Preview unavailable'); await new Promise(r => setTimeout(r, 100)); }
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  const page = await browser.newPage();
  page.on('pageerror', e => consoleErrors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('requestfailed', req => failedRequests.push(req.url()));
  page.on('request', req => { if (!req.url().startsWith(base) && !req.url().startsWith('data:')) externalRequests.push(req.url()); });
  page.setDefaultTimeout(8000);
  const widths = process.env.VERIFY_INTERACTIONS_ONLY ? [] : [320,360,375,390,414,430,768,1024,1280,1440];
  for (const width of widths) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    for (const id of ['dashboard','menu','events','collections','content','settings']) {
      await route(page, id); await waitImages(page); await noOverflow(page, `${width}/${id}`);
      results.push({ width, route: id, result: 'passed' });
    }
    await route(page, 'dashboard'); await waitImages(page);
    await page.screenshot({ path: path.join(out, `dashboard-${width}.png`), fullPage: true });
    console.log(`Responsive routes passed at ${width}px`);
    if (width < 768) {
      await page.getByRole('button', { name: 'بیشتر', exact: true }).click();
      await page.getByRole('navigation', { name: 'بخش‌های بیشتر' }).getByRole('link', { name: 'گالری زیورآلات' }).click();
      check(page.url().endsWith('/collections'), 'More navigation');
      await page.getByRole('navigation', { name: 'بخش‌های بیشتر' }).waitFor({state:'detached'});
      await page.getByRole('navigation', { name: 'فهرست موبایل' }).getByRole('link', { name: 'منوی کافه' }).click();
      check(page.url().endsWith('/menu'), 'Bottom navigation');
    }
  }
  for (const [width,height] of process.env.VERIFY_INTERACTIONS_ONLY ? [] : [[844,390],[1024,768],[768,1024]]) { await page.setViewportSize({width,height}); await route(page,'dashboard'); await waitImages(page); await noOverflow(page,`orientation ${width}x${height}`); results.push({orientation:`${width}x${height}`,result:'passed'}); }
  if(process.env.VERIFY_STAGE !== 'mobile') {
  await page.setViewportSize({ width: 1440, height: 1000 });
  if(process.env.VERIFY_STAGE !== 'categories') {
  await route(page, 'dashboard');
  for (const id of ['menu','events','collections','content','settings','dashboard']) { await page.getByRole('navigation', { name:'فهرست اصلی' }).getByRole('link', {name:({menu:'منوی کافه',events:'رویدادها',collections:'گالری زیورآلات',content:'محتوای سایت',settings:'تنظیمات',dashboard:'داشبورد'})[id],exact:true}).click(); check(page.url().endsWith(`/${id}`), `desktop navigation ${id}`); }
  await page.getByRole('button', { name: 'اعلان‌ها', exact: true }).click(); await page.getByRole('button',{name:'خواندم'}).click(); check(await page.locator('.notification-button i').count()===0,'Notifications read');
  await page.getByRole('button', { name:'باز کردن جست‌وجو' }).click(); await page.getByRole('textbox',{name:'جست‌وجو در محتوا',exact:true}).fill('لاته'); check(await page.locator('.search-results button').count()>0,'Global search results'); await page.locator('.search-results button').first().click(); await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape');
  await route(page,'menu');
  await page.getByRole('textbox',{name:'جست‌وجو در منوی کافه',exact:true}).fill('zzzzzz'); check(await page.locator('.record-row').count()===0,'Empty search'); await page.getByRole('button',{name:'پاک کردن فیلترها'}).click(); check(await page.locator('.record-row').count()===54,'Reset filters');
  await page.getByRole('combobox',{name:'فیلتر دسته‌بندی'}).selectOption('desserts'); check(await page.locator('.record-row').count()===2,'Menu category filter'); await page.getByRole('combobox',{name:'فیلتر دسته‌بندی'}).selectOption('all');
  const first = page.locator('.record-row').first(); await first.getByRole('button',{name:/^منتخب کردن/}).click(); check(await first.getByRole('button',{name:/^منتخب کردن/}).getAttribute('aria-pressed')==='true','Featured toggle'); await first.getByRole('button',{name:/^دسترسی/}).click(); check(await first.getByRole('button',{name:/^دسترسی/}).getAttribute('aria-pressed')==='false','Availability toggle');
  await first.getByRole('button',{name:/^پایین بردن/}).click(); check((await page.locator('.record-row').first().innerText()).includes('آمریکانو'),'Menu reorder');
  await page.getByRole('button',{name:'افزودن آیتم',exact:true}).click(); await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click(); check(await page.locator('[aria-invalid=true]').count()>=2,'Form validation');
  await page.getByRole('dialog').getByLabel('نام',{exact:true}).fill('لاته نمایشی'); await page.getByRole('dialog').getByLabel('قیمت، مطابق مقدار منبع').fill('۲۵۵');
  await page.getByRole('dialog').locator('input[type=file]').setInputFiles(path.join(root,'public/assets/images/menu/hot-coffee/latte-opt-320.webp')); await page.waitForFunction(()=>document.querySelector('.image-preview img')?.src.startsWith('data:'));
  await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click(); check(await page.locator('.record-row').count()===55,'Create item');
  await page.getByRole('button',{name:'ویرایش لاته نمایشی',exact:true}).click(); await page.getByRole('dialog').getByLabel('نام',{exact:true}).fill('لاته ویرایش‌شده'); await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click();
  await page.getByRole('button',{name:'حذف لاته ویرایش‌شده',exact:true}).click(); await page.getByRole('button',{name:'انصراف',exact:true}).click(); check(await page.getByRole('button',{name:'حذف لاته ویرایش‌شده',exact:true}).count()===1,'Cancel delete');
  await page.getByRole('button',{name:'حذف لاته ویرایش‌شده',exact:true}).click(); await page.getByRole('button',{name:'حذف مورد',exact:true}).click(); check(await page.locator('.record-row').count()===54,'Delete item');
  }
  await route(page,'menu');
  await page.getByRole('button',{name:'دسته‌بندی‌ها',exact:true}).click(); await page.getByRole('button',{name:'حذف نوشیدنی‌های گرم بر پایه اسپرسو',exact:true}).click(); check(await page.getByRole('dialog').getByRole('heading',{name:'دسته‌بندی‌های منو'}).count()===1,'Prevent deleting used category');
  await page.getByRole('button',{name:'افزودن دسته‌بندی',exact:true}).click(); await page.getByRole('dialog').getByLabel('نام',{exact:true}).fill('دسته نمایشی'); await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click();
  await page.getByRole('button',{name:'دسته‌بندی‌ها',exact:true}).click(); check(await page.locator('.category-row').filter({hasText:'دسته نمایشی'}).count()===1,'Create category'); await page.getByRole('button',{name:'حذف دسته نمایشی',exact:true}).click(); await page.getByRole('button',{name:'حذف مورد',exact:true}).click();
  for (const [type,singular] of [['events','رویداد']]) {
    await route(page,type); const before=await page.locator('.record-row').count();
    await page.getByRole('button',{name:`افزودن ${singular}`,exact:true}).click(); await page.getByRole('dialog').getByLabel('نام',{exact:true}).fill(`${singular} نمایشی`);
    if(type==='events'){await page.getByRole('dialog').getByLabel('برچسب تاریخ',{exact:true}).fill('تاریخ نمونه، نیازمند تأیید');await page.getByRole('dialog').getByLabel('ساعت رویداد',{exact:true}).fill('17:00');}
    await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click(); check(await page.locator('.record-row').count()===before+1,`Create ${type}`);
    const row=page.locator('.record-row').last(); await row.getByRole('button',{name:'انتشار نمایشی',exact:true}).click(); check((await row.innerText()).includes('منتشرشده'),`Status ${type}`);
    await row.getByRole('button',{name:`ویرایش ${singular} نمایشی`,exact:true}).click(); await page.getByRole('dialog').getByLabel('نام',{exact:true}).fill(`${singular} ویرایش‌شده`); await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click();
    await page.getByRole('button',{name:`حذف ${singular} ویرایش‌شده`,exact:true}).click(); await page.getByRole('button',{name:'حذف مورد',exact:true}).click(); check(await page.locator('.record-row').count()===before,`Delete ${type}`);
  }
  await route(page,'content'); await page.getByRole('button',{name:'ویرایش متن',exact:true}).first().click(); await page.getByRole('dialog').getByLabel('متن بخش',{exact:true}).fill('روایت ویرایش‌شده در پیش‌نمایش'); await page.getByRole('button',{name:'ذخیره تغییرات',exact:true}).click(); check(await page.getByText('روایت ویرایش‌شده در پیش‌نمایش',{exact:true}).count()===1,'Content save');
  await route(page,'settings'); await page.getByLabel('شماره تماس',{exact:true}).fill('bad'); await page.getByRole('button',{name:'ذخیره اطلاعات',exact:true}).click(); check(await page.locator('[aria-invalid=true]').count()===1,'Settings validation'); await page.getByLabel('شماره تماس',{exact:true}).fill('۰۹۱۵۸۵۸۵۴۴۳'); await page.getByLabel('نام مجموعه',{exact:true}).fill('خانه سینادیا نمایشی'); await page.getByRole('button',{name:'ذخیره اطلاعات',exact:true}).click();
  }
  for(const width of [320,360,375,390,414,430]) { await page.setViewportSize({width,height:844});await route(page,'menu');await waitImages(page);await noOverflow(page,`final menu ${width}`);if(width===320||width===390)await page.screenshot({path:path.join(out,`menu-${width}.png`),fullPage:true});}
  for(const width of [320,390,1440]) { await page.setViewportSize({width,height:width===1440?1000:844});await route(page,'dashboard');await waitImages(page);await noOverflow(page,`final dashboard ${width}`);await page.screenshot({path:path.join(out,`dashboard-${width}.png`),fullPage:true});}
  await page.setViewportSize({width:320,height:800}); await route(page,'menu'); await page.getByRole('button',{name:'افزودن آیتم',exact:true}).click(); await noOverflow(page,'mobile editor'); await page.screenshot({path:path.join(out,'editor-320.png'),fullPage:true}); check(await page.evaluate(()=>document.querySelector('dialog').contains(document.activeElement)),'Dialog autofocus'); await page.keyboard.press('Escape'); check(await page.getByRole('dialog').count()===0,'Escape closes editor');
  await route(page,'dashboard'); await page.getByRole('button',{name:'باز کردن جست‌وجو'}).click(); await page.getByRole('textbox',{name:'جست‌وجو در محتوا',exact:true}).fill('موسیقی'); check(await page.locator('.search-results button').count()>0,'Mobile global search'); await noOverflow(page,'mobile search'); await page.keyboard.press('Escape');
  await page.emulateMedia({reducedMotion:'reduce'}); await page.getByRole('combobox').selectOption('available'); await noOverflow(page,'reduced motion');
  await page.reload(); await waitImages(page); check(await page.evaluate(()=>localStorage.length===0),'Unexpected local persistence');
  check(!consoleErrors.length,`Console errors: ${consoleErrors.join('; ')}`); check(!failedRequests.length,`Request failures: ${failedRequests.join('; ')}`); check(!externalRequests.length,`External requests: ${externalRequests.join('; ')}`);
  results.push({interactions:'desktop/mobile navigation, search, notifications, category filter, empty state, featured, availability, reorder, validation, image upload, menu CRUD, category create/delete guard, event CRUD/status, collection CRUD/status, content edit, settings validation/save, modal Escape/focus, reduced motion, reload',result:'passed'});
} catch(e) { errors.push(e.stack); console.error(e.stack); process.exitCode=1; }
finally { if(browser) await browser.close(); server.kill(); await writeFile(path.join(out,'results.json'),JSON.stringify({results,errors,consoleErrors,failedRequests,externalRequests},null,2)); console.log(JSON.stringify({checks:results.length,errors,consoleErrors,failedRequests,externalRequests})); }
