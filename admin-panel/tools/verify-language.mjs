import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const base = (process.env.BASE || 'http://127.0.0.1:5178/cafe-menu-events/admin/').replace(/\/?$/, '/');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, '.tmp-language-qa');
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
  try {
    const page = await browser.newPage({ hasTouch: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    await page.locator('.language-toggle').waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'fa');
    await page.locator('.language-toggle').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
    assert.match(await page.title(), /Dashboard.*Sinadia Admin/);
    await page.reload();
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    // Physical left/right positions stay the same in both RTL and LTR.
    assert.equal(await page.getByRole('switch').count(), 1);
    const languageSwitch = page.locator('.language-toggle');
    await languageSwitch.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await languageSwitch.getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('html').getAttribute('lang'), 'fa');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await languageSwitch.getAttribute('aria-checked'), 'false');
    await page.keyboard.press('Space');
    assert.equal(await page.locator('html').getAttribute('lang'), 'fa');
    for (const next of ['en', 'fa']) {
      const box = await page.locator('.language-toggle-track').boundingBox();
      const from = next === 'en' ? box.x + box.width - 12 : box.x + 12;
      const to = next === 'en' ? box.x + 8 : box.x + box.width - 8;
      await page.mouse.move(from, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(to, box.y + box.height / 2, { steps: 6 });
      await page.mouse.up();
      assert.equal(await page.locator('html').getAttribute('lang'), next);
      assert.equal(await languageSwitch.getAttribute('data-language'), next);
    }
    const touch = await page.context().newCDPSession(page);
    for (const next of ['en', 'fa']) {
      const box = await page.locator('.language-toggle-track').boundingBox();
      const from = next === 'en' ? box.x + box.width - 12 : box.x + 12;
      const to = next === 'en' ? box.x + 6 : box.x + box.width - 6;
      const y = box.y + box.height / 2;
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y }] });
      for (let step = 1; step <= 6; step++) {
        await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + (to - from) * step / 6, y }] });
      }
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      assert.equal(await page.locator('html').getAttribute('lang'), next);
    }
    await languageSwitch.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    const results = [];
    const headerPositions = new Map();
    for (const language of ['en', 'fa']) {
      if (await page.locator('html').getAttribute('lang') !== language) await page.locator('.language-toggle').click();
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 1000 });
        for (const route of ['dashboard', 'menu', 'events', 'collections', 'content', 'settings']) {
          await page.goto(`${base}#/${route}`);
          await page.locator('main').waitFor();
          const headings = language === 'en' ? ['Hello, welcome home', 'Café menu', 'Events', 'Jewelry gallery', 'Site content', 'Settings'] : ['سلام، به خانه خوش آمدید', 'منوی کافه', 'رویدادها', 'گالری زیورآلات', 'محتوای سایت', 'تنظیمات'];
          await page.waitForFunction(expected => document.querySelector('.greeting h1')?.textContent === expected, headings[['dashboard', 'menu', 'events', 'collections', 'content', 'settings'].indexOf(route)]);
          await page.evaluate(() => document.fonts.ready);
          const dimensions = await page.evaluate(() => ({ inner: innerWidth, body: document.body.scrollWidth, html: document.documentElement.scrollWidth }));
          const toggle = await page.locator('.language-toggle').boundingBox();
          assert(dimensions.body <= width + 1 && dimensions.html <= width + 1, `Overflow ${language} ${route} ${width}: ${JSON.stringify(dimensions)}`);
          assert(toggle.width >= 44 && toggle.height >= 44 && toggle.x >= 0 && toggle.x + toggle.width <= width, `Toggle fit ${language} ${width}`);
          assert.equal(await page.locator('html').getAttribute('dir'), language === 'en' ? 'ltr' : 'rtl');
          if (route === 'dashboard') {
            const boxes = await page.evaluate(() => Object.fromEntries(['.mobile-brand', '.language-toggle', '.global-search', '.notification-button'].map(selector => {
              const box = document.querySelector(selector).getBoundingClientRect();
              return [selector, { x: box.x, y: box.y, width: box.width, height: box.height }];
            })));
            if (headerPositions.has(width)) {
              const previous = headerPositions.get(width);
              for (const selector of Object.keys(boxes)) for (const property of ['x', 'y', 'width', 'height']) {
                assert(Math.abs(boxes[selector][property] - previous[selector][property]) < 0.75, 'Header moved when switching language: ' + selector + ' at ' + width);
              }
            } else headerPositions.set(width, boxes);
          }
          results.push({ language, width, route, pass: true });
          if (['dashboard', 'menu'].includes(route) && [320, 1440].includes(width)) await page.screenshot({ path: path.join(out, `${language}-${route}-${width}.png`), fullPage: false });
        }
      }
    }
    // Floating search opens without an empty result panel and toggles closed.
    const sourceMenuName = JSON.parse(fs.readFileSync(path.join(root, 'src/data/seed.json'), 'utf8')).menu[0].name;
    for (const language of ['fa', 'en']) for (const width of [320, 507, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(base + '#/dashboard');
      if (await page.locator('html').getAttribute('lang') !== language) await page.locator('.language-toggle').click();
      await page.locator('.stats-grid').waitFor();
      await page.mouse.move(0, 0);
      assert.equal(await page.locator('.quiet-note').count(), 0);
      assert.equal(await page.locator('.workspace-footer > span').count(), 1);
      assert.equal(await page.locator('.chart-caption').count(), 0);
      const trigger = page.locator('.search-toggle');
      assert.equal(await trigger.locator('svg').getAttribute('width'), '17');
      assert.equal(await page.locator('.notification-button svg').getAttribute('width'), '18');
      await trigger.click();
      const searchInput = page.locator('.header-search-field input');
      assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('.search-results').count(), 0);
      await page.waitForFunction(() => document.activeElement === document.querySelector('.header-search-field input'));
      const floating = await page.locator('.header-search-panel').boundingBox();
      assert(floating.width <= 320 && floating.x >= 0 && floating.x + floating.width <= width);
      await searchInput.fill('   ');
      assert.equal(await page.locator('.search-results').count(), 0);
      await searchInput.fill(sourceMenuName);
      await page.locator('.search-results button').first().waitFor();
      if (width === 507) await page.screenshot({ path: path.join(out, 'floating-search-' + language + '.png'), animations: 'disabled' });
      await trigger.click();
      assert.equal(await page.locator('.header-search-panel').count(), 0);
      await trigger.click();
      assert.equal(await searchInput.inputValue(), '');
      await searchInput.fill(sourceMenuName);
      await page.locator('.search-results button').first().click();
      await page.locator('dialog').waitFor();
      await page.keyboard.press('Escape');
      await trigger.click();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.header-search-panel').count(), 0);
      assert(await trigger.evaluate(button => document.activeElement === button));
      await trigger.click();
      await page.mouse.click(width - 5, 300);
      assert.equal(await page.locator('.header-search-panel').count(), 0);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`${base}#/menu`);
    if (await page.locator('html').getAttribute('lang') !== 'fa') await page.locator('.language-toggle').click();
    await page.locator('.language-toggle').click();
    const availability = page.locator('.availability').first();
    const before = await availability.getAttribute('aria-pressed');
    await availability.click();
    await page.locator('.language-toggle').click();
    assert.notEqual(await availability.getAttribute('aria-pressed'), before);
    assert.match(await page.locator('.toast').innerText(), /تغییر/);
    await page.locator('.language-toggle').click();
    assert.match(await page.locator('.toast').innerText(), /Change applied/);
    const sourceName = await page.locator('.record-name').first().innerText();
    await page.getByRole('button', { name: `Edit ${sourceName}`, exact: true }).click();
    await page.locator('dialog input[name="name"]').fill('نام آزمایشی / Test item');
    await page.getByRole('button', { name: 'Save changes', exact: false }).click();
    await page.locator('.language-toggle').click();
    assert.equal(await page.locator('.record-name').first().innerText(), 'نام آزمایشی / Test item');
    await page.locator('.language-toggle').click();
    await page.getByRole('button', { name: 'Add Item', exact: false }).first().click();
    await page.getByRole('button', { name: 'Save changes', exact: false }).click();
    assert.match(await page.locator('dialog .field-error').first().innerText(), /Enter/);
    await page.screenshot({ path: path.join(out, 'en-editor.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await page.goto(`${base}#/settings`);
    await page.locator('input[name="name"]').fill('Unsaved house name');
    await page.locator('.language-toggle').click();
    assert.equal(await page.locator('input[name="name"]').inputValue(), 'Unsaved house name');
    await page.locator('.language-toggle').click();
    await page.locator('input[name="phone"]').fill('invalid');
    await page.getByRole('button', { name: 'Save details' }).click();
    assert.match(await page.locator('#settings-phone').innerText(), /valid phone/);
    await page.locator('.language-toggle').click();
    assert.match(await page.locator('#settings-phone').innerText(), /شماره/);
    const restricted = await browser.newContext();
    await restricted.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Disabled', 'SecurityError'); } }); });
    const restrictedPage = await restricted.newPage();
    await restrictedPage.goto(base);
    await restrictedPage.locator('.language-toggle').click();
    assert.equal(await restrictedPage.locator('html').getAttribute('lang'), 'en');
    await restricted.close();
    assert.deepEqual(errors, []);
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify({ results, errors, keyboardSwitch: true, persistsOnReload: true, preservesEdits: true, translatesValidation: true, fixedHeaderPositions: true }, null, 2));
    console.log(`PASS: ${results.length} route/language/viewport combinations; keyboard toggle, persistence, data preservation, editors and validation. No browser errors.`);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
