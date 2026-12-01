// Run against a production build served at BASE (default http://localhost:3100).
// Uses Playwright from the project or NODE_PATH. Outputs a finite coverage matrix;
// screenshots still require human review and are not a pixel-parity assertion.
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.env.BASE || 'http://localhost:3100';
const out = path.resolve(process.env.UI_QA_OUT || '.tmp-ui-qa/interaction');
await mkdir(out, { recursive: true });
const viewports = [[320,800],[393,852],[768,1024],[1024,768],[1440,900],[2560,960],[3440,1440]];
const routes = ['index','menu','events','events-curves','shop'];
const results = [];
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: true });
try {
  for (const [width,height] of viewports) for (const reducedMotion of ['no-preference','reduce']) {
    const context = await browser.newContext({ viewport: { width,height }, reducedMotion });
    const page = await context.newPage();
    for (const route of routes) {
      const result = { route, width, height, reducedMotion, states: [], errors: [], screenshots: [] };
      const onError = error => result.errors.push(error.message);
      page.on('pageerror', onError);
      const check = (condition, message) => { if (!condition) result.errors.push(message); };
      const record = async name => {
        const geometry = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
        check(geometry.scroll <= geometry.width + 1, `${name}: horizontal overflow ${geometry.scroll}/${geometry.width}`);
        result.states.push(name);
      };
      const shot = async name => {
        const file = `${route}-${width}-${height}-${reducedMotion}-${name}.png`;
        await page.screenshot({ path: path.join(out,file) });
        result.screenshots.push(file);
      };
      try {
        const response = await page.goto(`${base}/${route}.html`, { waitUntil: 'domcontentloaded' });
        check(response.ok(), `HTTP ${response.status()}`);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        if (route === 'index') {
          await page.locator('.intro-close').click();
          await page.locator('.intro').waitFor({ state: 'detached' });
          for (const progress of [0, .28, .5, .72, 1]) {
            await page.evaluate(progress => {
              const hero = document.querySelector('.hero');
              window.scrollTo(0, hero.offsetTop + (hero.offsetHeight - innerHeight) * progress);
            }, progress);
            await page.waitForTimeout(180);
            await record(`hero-${progress}`);
            if (width === 393 || width === 1440) await shot(`hero-${progress}`);
          }
          await page.evaluate(() => window.scrollTo(0,0));
        }
        await record('entered');
        if (reducedMotion === 'no-preference') await shot('hero');
        const sections = page.locator('main > section');
        for (let i=0; i<await sections.count(); i++) {
          await sections.nth(i).scrollIntoViewIfNeeded();
          await page.waitForTimeout(100);
          await record(`section-${i}`);
          if ((width === 393 || width === 1440) && reducedMotion === 'no-preference') await shot(`section-${i}`);
        }
        const broken = await page.locator('img').evaluateAll(images => images.filter(im => im.getBoundingClientRect().width && im.complete && !im.naturalWidth).map(im=>im.src));
        check(!broken.length, `Broken images: ${broken.join(', ')}`);
        if (route === 'menu') {
          for (const button of await page.locator('.filter-bar button').all()) {
            await button.click();
            check(await page.locator('.menu-row').count() > 0, 'Empty menu filter');
            await record(`filter-${await button.textContent()}`);
          }
          await page.locator('.filter-bar button').first().click();
          check(await page.locator('.menu-row').count() === 54, 'All menu must contain 54 items');
        }
        if (route.startsWith('events')) {
          for (const tab of await page.locator('.event-tabs [role=tab]').all()) {
            await tab.click();
            check(await page.locator('.event-panel:not([hidden]) .event-card').count() > 0, 'Empty event category');
            await record(`tab-${await tab.textContent()}`);
          }
        }
        if (route === 'shop') {
          for (const tab of await page.locator('.audience-tabs [role=tab]').all()) {
            await tab.click();
            for (const card of await page.locator('.jewelry-card').all()) {
              await card.click();
              check(await page.locator('#collection').isVisible(), 'Collection not visible');
              await record(`collection-${await card.getAttribute('aria-label')}`);
            }
          }
          await page.locator('#shop-search').fill('zzzz-no-match');
          check(await page.locator('.jewelry-card').count() === 0, 'Gallery empty search state');
          await record('empty-search');
          await page.locator('#shop-search').fill('');
        } else {
          const menu = page.getByRole('button', { name: 'باز کردن فهرست', exact: true });
          await menu.click();
          check(await page.locator('#main-nav').getAttribute('aria-hidden') === 'false', 'Menu did not open');
          await record('navigation-open');
          await page.keyboard.press('Escape');
          await page.getByRole('button', { name: 'جست‌وجو در سایت', exact: true }).click();
          await page.locator('#site-search').fill('لاته');
          check(await page.locator('.search-panel li').count() > 0, 'Search has no matches');
          await record('search-results');
          await page.keyboard.press('Escape');
        }
        if (route === 'index') {
          await page.locator('[name=event]').selectOption('program-music');
          await page.locator('[name=name]').fill('سارا رضایی');
          await page.locator('[name=phone]').fill('۰۹۱۲۳۴۵۶۷۸۹');
          await page.locator('[name=date]').fill('2027-01-10');
          await page.locator('[name=time]').fill('18:30');
          await page.getByRole('button', { name: 'آماده کردن درخواست' }).click();
          check(await page.locator('#reserve textarea').isVisible(), 'Request summary missing');
          check((await page.locator('#reserve textarea').inputValue()).includes('موسیقی سنتی'), 'Event missing in summary');
          check(await page.locator('#reserve a[href="tel:+989158585443"]').count() === 2, 'Phone handoff missing');
          await record('reservation-ready');
          await shot('reservation-ready');
          await page.locator('[name=name]').fill('نام تازه');
          check(await page.locator('#reserve textarea').count() === 0, 'Stale summary retained');
        }
      } catch (error) { result.errors.push(error.message); }
      page.off('pageerror', onError);
      results.push(result);
      console.log(`${route} ${width} ${reducedMotion}: ${result.states.length} states, ${result.errors.length} errors`);
      await writeFile(path.join(out,'results.json'), JSON.stringify(results,null,2));
    }
    await context.close();
  }
} finally { await browser.close(); }
const summary = { expectedCases: viewports.length*2*routes.length, cases: results.length, states: results.reduce((n,r)=>n+r.states.length,0), failures: results.filter(r=>r.errors.length), screenshots: results.reduce((n,r)=>n+r.screenshots.length,0) };
await writeFile(path.join(out,'summary.json'),JSON.stringify(summary,null,2));
console.log(JSON.stringify(summary,null,2));
if (summary.failures.length || summary.cases !== summary.expectedCases) process.exitCode=1;
