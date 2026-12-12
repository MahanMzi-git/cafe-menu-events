// Real browser regression checks for PR02. No backend API integration or public mutations.
// Run: NODE_PATH=<bundled node_modules> node scripts/verify-pr02.mjs
// Visible by default. PR02_QA_HEADLESS=1 explicitly selects historical headless mode.
import { createRequire } from 'node:module';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const repositoryRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const preparedContexts = new WeakSet();
const environment = typeof process === 'undefined' ? {} : process.env;

// Can also use the already-open Playwright browser in a persistent owner session.
// Retained contexts/pages remain real application pages; no overlay or app patch.
export async function verifyPr02(options = {}) {
const { chromium } = options.playwright || require('playwright');
const playwrightVersion = options.playwrightVersion || require('playwright/package.json').version;
const base = options.base || environment.BASE || 'http://127.0.0.1:5174';
const headed = options.headed ?? environment.PR02_QA_HEADLESS !== '1';
const retainBrowser = options.retainBrowser ?? headed;
const out = path.resolve(repositoryRoot, options.out || environment.PR02_QA_OUT || 'docs/verification/pr02/owner-visible');
await mkdir(out, { recursive: true });
const snapshot = JSON.parse(await readFile(path.join(repositoryRoot, 'backend/apps/catalog/fixtures/legacy_content_v1.json'), 'utf8'));
const hiddenLegacyEvents = snapshot.events.filter(event => !event.date);
const confirmedPublicEvents = snapshot.events.filter(event => Boolean(event.date) && event.status === 'published');
const cases = [];
const viewports = [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false },
  { name: 'mobile', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  { name: 'tablet', viewport: { width: 768, height: 1024 }, isMobile: false, hasTouch: true },
].filter(device => !options.devices || options.devices.includes(device.name));
const routes = options.routes || ['index', 'menu', 'events', 'events-curves', 'shop'];
const installedEdge = path.sep === '\\'
  ? [environment['ProgramFiles(x86)'], environment.ProgramFiles].filter(Boolean).map(root => path.join(root, 'Microsoft/Edge/Application/msedge.exe')).find(existsSync)
  : undefined;
const browserPath = environment.PR02_QA_BROWSER_PATH || ((!environment.BROWSER_CHANNEL || environment.BROWSER_CHANNEL === 'msedge') ? installedEdge : undefined);
const launchTarget = browserPath
  ? { executablePath: browserPath }
  : { channel: environment.BROWSER_CHANNEL || 'msedge' };
const browser = options.browser || await chromium.launch({ ...launchTarget, headless: !headed, slowMo: headed ? 300 : 0 });
const started = new Date().toISOString();
const screenshots = [];
const retainedPages = [];
const groupNames = { index: 'صفحه اصلی', menu: 'منو، دسته‌بندی‌ها و جزئیات آیتم‌ها', events: 'رویدادها', 'events-curves': 'نمای دیگر رویدادها', shop: 'گالری تصاویر' };

async function shot(page, name, selector) {
  if (selector) await page.locator(selector).first().scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  // Let native scrolling settle; assertions use locators/conditions, not this delay.
  await page.waitForTimeout(150);
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(out, file), animations: 'disabled' });
  screenshots.push(file);
  return file;
}

async function scan(page, result, state) {
  const geometry = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    scroll: document.documentElement.scrollWidth,
    emptyLinks: [...document.querySelectorAll('main a')].filter(a => !a.getAttribute('href')).length,
    mainCount: document.querySelectorAll('main').length,
    lang: document.documentElement.lang,
  }));
  assert.ok(geometry.scroll <= geometry.width + 1, `${state}: overflow ${geometry.scroll}/${geometry.width}`);
  assert.equal(geometry.mainCount, 1, `${state}: main landmark`);
  assert.equal(geometry.emptyLinks, 0, `${state}: links require destinations`);
  assert.equal(geometry.lang, 'fa');
  result.states.push({ state, ...geometry });
}

async function inspectAssets(page, result) {
  const sections = page.locator('main > section');
  for (let i = 0; i < await sections.count(); i++) {
    await sections.nth(i).scrollIntoViewIfNeeded();
    await scan(page, result, `section-${i}`);
  }
  // A long menu can contain offscreen lazy images inside one outer section.
  // Visit each rendered image so its native loading is actually exercised.
  for (const image of await page.locator('img').all()) {
    if (await image.isVisible()) await image.scrollIntoViewIfNeeded();
  }
  await page.waitForFunction(() => [...document.images].filter(im => im.getBoundingClientRect().width && im.getBoundingClientRect().height).every(im => im.complete));
  const images = await page.locator('img').evaluateAll(images => images.filter(im => im.getBoundingClientRect().width && im.getBoundingClientRect().height).map(im => ({
    src: new URL(im.currentSrc || im.src).pathname, loaded: im.complete && im.naturalWidth > 0,
    altPresent: im.hasAttribute('alt'),
  })));
  result.images = images;
  assert.equal(images.filter(im => !im.loaded).length, 0, 'Broken/missing images');
  assert.equal(images.filter(im => !im.altPresent).length, 0, 'Images must have alt attribute (decorative empty allowed)');
}

async function cafeNavigation(page, result) {
  await page.getByRole('button', { name: 'باز کردن فهرست', exact: true }).click();
  assert.equal(await page.locator('#main-nav').getAttribute('aria-hidden'), 'false');
  const nav = await page.locator('#main-nav a').evaluateAll(links => links.map(a => ({ label: a.textContent.trim(), href: a.getAttribute('href') })));
  assert.ok(nav.length >= 4);
  result.navigation = nav;
  await scan(page, result, 'navigation-open');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#main-nav').getAttribute('aria-hidden'), 'true');
  await page.getByRole('button', { name: 'جست‌وجو در سایت', exact: true }).click();
  await page.locator('#site-search').fill('لاته');
  await page.locator('.search-panel li').first().waitFor({ state: 'visible' });
  result.searchMatches = await page.locator('.search-panel li').count();
  for (const hiddenEvent of hiddenLegacyEvents) {
    await page.locator('#site-search').fill(hiddenEvent.title);
    await page.waitForFunction(title => document.querySelector('#site-search')?.value === title, hiddenEvent.title);
    const hiddenHits = await page.locator('.search-panel li').filter({ hasText: hiddenEvent.title }).count();
    assert.equal(hiddenHits, 0, `D04: hidden legacy event "${hiddenEvent.title}" must not appear in global search`);
  }
  result.hiddenSearchBlocked = true;
  await page.keyboard.press('Escape');
  await scan(page, result, 'search-and-escape');
}

try {
  for (const device of viewports) {
    const { name, ...deviceOptions } = device;
    const previousSession = options.sessions?.find(session => session.device === name);
    const context = previousSession?.context || await browser.newContext({ ...deviceOptions, locale: 'fa-IR', timezoneId: 'Asia/Tehran' });
    if (!preparedContexts.has(context)) {
    await context.addInitScript(() => {
      window.__qa = { lcp: null, cls: 0, interactions: [] };
      try {
        new PerformanceObserver(list => { for (const entry of list.getEntries()) window.__qa.lcp = entry.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver(list => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.__qa.cls += entry.value; }).observe({ type: 'layout-shift', buffered: true });
        new PerformanceObserver(list => { for (const entry of list.getEntries()) if (entry.interactionId) window.__qa.interactions.push(entry.duration); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
      } catch { /* Availability is recorded, never interpreted as a pass. */ }
    });
    preparedContexts.add(context);
    }
    const page = previousSession?.page || await context.newPage();
    if (retainBrowser) retainedPages.push({ device: name, page, context });
    page.setDefaultTimeout(12000);
    for (const route of routes) {
      const step = { device: name, route, title: `${name}: ${groupNames[route] || route}` };
      console.log(`START ${step.title}`);
      if (options.onStep) await options.onStep(step);
      await page.bringToFront();
      const result = { device: name, route, viewport: deviceOptions.viewport, status: 'RUNNING', states: [], errors: [], consoleErrors: [], pageErrors: [], failedRequests: [], httpFailures: [], requests: [] };
      const consoleListener = msg => { if (msg.type() === 'error') result.consoleErrors.push(msg.text()); };
      const errorListener = err => result.pageErrors.push(err.message);
      const failedListener = req => result.failedRequests.push({ url: req.url(), type: req.resourceType(), error: req.failure()?.errorText });
      const responseListener = res => { if (res.status() >= 400) result.httpFailures.push({ url: res.url(), status: res.status() }); };
      const requestListener = req => result.requests.push({ path: new URL(req.url()).pathname, method: req.method(), type: req.resourceType() });
      page.on('console', consoleListener); page.on('pageerror', errorListener); page.on('requestfailed', failedListener); page.on('response', responseListener); page.on('request', requestListener);
      try {
        const response = await page.goto(`${base}/${route}.html`, { waitUntil: 'load' });
        assert.ok(response.ok(), `HTTP ${response.status()}`);
        await page.evaluate(() => document.fonts.ready);
        await page.locator('main').waitFor({ state: 'attached' });
        if (route === 'index') {
          await page.getByRole('button', { name: 'بستن معرفی', exact: true }).click();
          await page.locator('.intro').waitFor({ state: 'detached' });
          await shot(page, `home-${name}`);
          for (const tab of await page.locator('.menu-preview [role=tab]').all()) {
            await tab.click();
            assert.equal(await tab.getAttribute('aria-selected'), 'true');
            const group = (await tab.getAttribute('id')).replace('featured-tab-', '');
            assert.equal(await page.locator('#featured-panel .menu-row').count(), snapshot.homepage_favorites.filter(favorite => favorite.group === group).length);
            await scan(page, result, `favorite-${await tab.textContent()}`);
          }
          // Keyboard tab navigation is part of the existing public behavior.
          await page.locator('#featured-tab-coffee').focus();
          await page.keyboard.press('End');
          assert.equal(await page.locator('#featured-tab-tea').getAttribute('aria-selected'), 'true');
          await page.keyboard.press('Home');
          assert.equal(await page.locator('#featured-tab-coffee').getAttribute('aria-selected'), 'true');
          assert.equal(await page.locator('#events .event-card').count(), confirmedPublicEvents.length);
          const homeEventsText = await page.locator('#events').textContent();
          for (const hiddenEvent of hiddenLegacyEvents) {
            assert.equal(await page.locator(`#events #${hiddenEvent.id}`).count(), 0, `D04: ${hiddenEvent.id} hidden on home`);
            assert.ok(!homeEventsText.includes(hiddenEvent.title), `D04: "${hiddenEvent.title}" hidden on home`);
          }
          if (confirmedPublicEvents.length === 0) {
            assert.equal(await page.locator('#events .events-empty').count(), 1);
          }
          await shot(page, `home-events-${name}`, '#events');
          // Existing contact-summary form only. No phone call or external submission.
          await page.locator('#reserve button[type=submit]').click();
          assert.equal(await page.locator('#reserve textarea').count(), 0);
          const optionValues = await page.locator('[name=event] option').evaluateAll(opts => opts.map(opt => opt.value));
          for (const hiddenEvent of hiddenLegacyEvents) {
            assert.ok(!optionValues.includes(hiddenEvent.id), `D04: ${hiddenEvent.id} excluded from reservation options`);
            assert.ok(!optionValues.includes(hiddenEvent.title), `D04: ${hiddenEvent.title} excluded from reservation options`);
          }
          if (confirmedPublicEvents.length > 0) {
            await page.locator('[name=event]').selectOption(confirmedPublicEvents[0].id);
          } else {
            assert.equal(await page.locator('[name=event]').inputValue(), '');
          }
          await page.locator('[name=name]').fill('آزمایش محلی');
          await page.locator('[name=phone]').fill('09120000000');
          await page.locator('[name=date]').fill('2027-01-10');
          await page.locator('[name=time]').fill('18:30');
          await page.locator('#reserve button[type=submit]').click();
          const expectedSummaryEvent = confirmedPublicEvents.length > 0 ? confirmedPublicEvents[0].title : 'برنامه: رزرو میز';
          assert.ok((await page.locator('#reserve textarea').inputValue()).includes(expectedSummaryEvent));
          await page.locator('[name=name]').fill('آزمایش دوم');
          assert.equal(await page.locator('#reserve textarea').count(), 0);
          await scan(page, result, 'contact-summary-validation-and-reset');
          // Deep-linking an excluded legacy event must safely fall back to table-only booking.
          if (hiddenLegacyEvents.length > 0) {
            await page.goto(`${base}/index.html?event=${encodeURIComponent(hiddenLegacyEvents[0].id)}#reserve`, { waitUntil: 'load' });
            await page.locator('#reserve').waitFor({ state: 'visible' });
            assert.equal(await page.locator('[name=event]').inputValue(), '');
            await page.goto(`${base}/index.html`, { waitUntil: 'load' });
            await page.getByRole('button', { name: 'بستن معرفی', exact: true }).click();
            await page.locator('.intro').waitFor({ state: 'detached' });
          }
        }
        if (route !== 'shop') await cafeNavigation(page, result);
        if (route === 'menu') {
          result.filters = [];
          const categoryButtons = await page.locator('.filter-bar button').all();
          assert.equal(categoryButtons.length, snapshot.menu_categories.length + 1);
          for (const [index, button] of categoryButtons.entries()) {
            await button.click();
            assert.equal(await button.getAttribute('aria-pressed'), 'true');
            const count = await page.locator('[data-menu-item]').count();
            assert.ok(count > 0);
            const category = index === 0 ? 'all' : snapshot.menu_categories[index - 1].id;
            const expectedIds = snapshot.menu_items.filter(item => category === 'all' || item.category === category).map(item => item.id);
            const actualIds = await page.locator('[data-menu-item]').evaluateAll(cards => cards.map(card => card.id));
            assert.equal(JSON.stringify(actualIds), JSON.stringify(expectedIds), `Exact item membership/order for ${category}`);
            result.filters.push({ label: await button.textContent(), category, count, exactItemIds: actualIds });
            await scan(page, result, `category-${await button.textContent()}`);
          }
          await page.locator('.filter-bar button').first().click();
          assert.equal(await page.locator('[data-menu-item]').count(), snapshot.menu_items.length);
          result.itemDetails = [];
          for (const item of snapshot.menu_items) {
            const card = page.locator(`[data-menu-item][id="${item.id}"]`);
            assert.equal(await card.locator('h3').textContent(), item.name);
            assert.equal(await card.locator('bdi').textContent(), item.price);
            const descriptions = await card.locator('p').allTextContents();
            assert.equal(JSON.stringify(descriptions), JSON.stringify(item.description ? [item.description] : []));
            result.itemDetails.push({ id: item.id, name: item.name, displayedLegacyPrice: item.price, descriptionPresent: !!item.description });
          }
          // Details are on existing cards; PR02 adds no separate public detail API/page.
          const described = snapshot.menu_items.find(item => item.description);
          if (described) await shot(page, `menu-item-details-${name}`, `[data-menu-item][id="${described.id}"]`);
          await shot(page, `menu-category-${name}`, '.menu-collection');
          await page.reload({ waitUntil: 'load' });
          assert.equal(await page.locator('[data-menu-item]').count(), snapshot.menu_items.length);
          await scan(page, result, 'menu-reload');
        }
        if (route.startsWith('events')) {
          result.categories = [];
          for (const hiddenEvent of hiddenLegacyEvents) {
            assert.equal(await page.locator(`#${hiddenEvent.id}`).count(), 0, `D04: ${hiddenEvent.id} hidden on ${route}`);
          }
          for (const tab of await page.locator('.event-tabs [role=tab]').all()) {
            await tab.click();
            assert.equal(await tab.getAttribute('aria-selected'), 'true');
            const tabCategory = (await tab.getAttribute('aria-controls')) || 'all';
            const expectedCount = confirmedPublicEvents.filter(event => tabCategory === 'all' || event.category === tabCategory).length;
            const count = await page.locator('.event-panel:not([hidden]) .event-card').count();
            assert.equal(count, expectedCount, `Event count for ${tabCategory}`);
            if (expectedCount === 0) {
              assert.equal(await page.locator('.event-panel:not([hidden]) .events-empty').count(), 1);
            }
            result.categories.push({ label: await tab.textContent(), count, hash: new URL(page.url()).hash });
            await scan(page, result, `event-tab-${await tab.textContent()}`);
          }
          const selectedHash = new URL(page.url()).hash;
          await page.reload({ waitUntil: 'load' });
          assert.equal(new URL(page.url()).hash, selectedHash);
          assert.equal(await page.locator('.event-tabs [aria-selected=true]').count(), 1);
          await page.locator('.event-tabs [role=tab]').first().click();
          if (confirmedPublicEvents.length > 0) {
            const dates = await page.locator('.event-panel:not([hidden]) .event-date').allTextContents();
            assert.equal(JSON.stringify(dates), JSON.stringify(confirmedPublicEvents.map(event => event.dateLabel)));
            result.dateLabels = dates;
            if (route === 'events') await shot(page, `events-${name}`, '.events-catalog');
            await page.locator('.event-panel:not([hidden]) .event-card a').first().click();
            assert.ok(page.url().includes(`event=${confirmedPublicEvents[0].id}`));
            await page.locator('.intro').waitFor({ state: 'detached' });
            assert.equal(await page.locator('[name=event]').inputValue(), confirmedPublicEvents[0].id);
            await page.goto(`${base}/${route}.html`, { waitUntil: 'load' });
          } else {
            result.dateLabels = [];
            if (route === 'events') await shot(page, `events-${name}`, '.events-catalog');
          }
          await scan(page, result, 'event-contact-deeplink-and-reload');
        }
        if (route === 'shop') {
          await shot(page, `gallery-${name}`, '#categories');
          result.collections = [];
          for (const tab of await page.locator('.audience-tabs [role=tab]').all()) {
            await tab.click();
            assert.equal(await tab.getAttribute('aria-selected'), 'true');
            const audience = await page.locator('#jewelry-panel').getAttribute('data-audience');
            const expected = snapshot.gallery_collections.filter(collection => collection.audience === audience);
            assert.equal(await page.locator('.jewelry-card').count(), expected.length);
            for (let i = 0; i < expected.length; i++) {
              await page.locator('.jewelry-card').nth(i).click();
              await page.locator('#collection').waitFor({ state: 'visible' });
              assert.ok(page.url().includes(`category=${expected[i].category}`));
              result.collections.push(expected[i].id);
            }
            await scan(page, result, `gallery-${audience}`);
          }
          const selectedUrl = page.url();
          await page.reload({ waitUntil: 'load' });
          await page.locator('#collection').waitFor({ state: 'visible' });
          assert.equal(page.url(), selectedUrl);
          await page.getByRole('button', { name: 'رفتن به جست‌وجوی گالری', exact: true }).click();
          await page.locator('#shop-search').fill('zzzz-no-match');
          assert.equal(await page.locator('.jewelry-card').count(), 0);
          await page.locator('#shop-search').fill('');
          assert.ok(await page.locator('.jewelry-card').count() > 0);
          // Desktop scroll-up may already reveal the menu; respect its actual state.
          const galleryToggle = page.locator('.menu-button');
          if (await galleryToggle.getAttribute('aria-expanded') === 'false') await galleryToggle.click();
          assert.equal(await page.locator('#shop-mobile-nav').getAttribute('aria-hidden'), 'false');
          await page.keyboard.press('Escape');
          try {
            await page.waitForFunction(() => document.querySelector('#shop-mobile-nav')?.getAttribute('aria-hidden') === 'true', { }, { timeout: 2000 });
          } catch {
            // Preserve the observed failure and finish the remaining checks.
            // Desktop scroll/focus can reopen the existing gallery navigation.
            result.behaviorIssues = ['Gallery Escape after search scroll/focus did not leave navigation closed. Baseline reproduction required.'];
            result.failureScreenshot = await shot(page, `failure-${name}-gallery-escape`);
            if (await galleryToggle.getAttribute('aria-expanded') === 'true') await galleryToggle.click();
          }
          await page.locator('#blue-story summary').click();
          assert.equal(await page.locator('#blue-story details').getAttribute('open'), '');
          await scan(page, result, 'gallery-reload-search-navigation-details');
        }
        await inspectAssets(page, result);
        result.performance = await page.evaluate(() => window.__qa);
        assert.equal(result.pageErrors.length, 0, 'Uncaught JavaScript errors');
        assert.equal(result.consoleErrors.length, 0, 'Console errors');
        assert.equal(result.httpFailures.length, 0, 'HTTP 4xx/5xx');
        // Navigation can abort an in-flight video range request. Keep it visible separately.
        result.navigationMediaAborts = result.failedRequests.filter(req => req.type === 'media' && req.error === 'net::ERR_ABORTED');
        result.unexpectedFailedRequests = result.failedRequests.filter(req => !result.navigationMediaAborts.includes(req));
        assert.equal(result.unexpectedFailedRequests.length, 0, 'Unexpected failed network requests');
        assert.ok(result.requests.every(req => req.method === 'GET'), 'No mutating request from the public UI');
        result.status = 'PASS';
        if (result.behaviorIssues?.length) {
          result.status = 'FAIL';
          result.errors.push(...result.behaviorIssues);
        }
      } catch (error) {
        result.status = 'FAIL';
        result.errors.push(error.stack || String(error));
        try { result.failureScreenshot = await shot(page, `failure-${name}-${route}`); } catch (captureError) { result.errors.push(`Screenshot failed: ${captureError.message}`); }
      } finally {
        page.off('console', consoleListener); page.off('pageerror', errorListener); page.off('requestfailed', failedListener); page.off('response', responseListener); page.off('request', requestListener);
        cases.push(result);
        await writeFile(path.join(out, 'playwright-results.json'), JSON.stringify({ started, base, headed, playwright: playwrightVersion, browser: browser.version(), cases, screenshots }, null, 2) + '\n');
        console.log(`${name}/${route}: ${result.status}; ${result.states.length} states; ${result.errors[0] || 'no assertion errors'}`);
      }
    }
    // Click the actual primary navigation destinations; do not replace this with HTTP requests.
    if (options.primaryNavigation !== false) {
    const navigation = { device: name, route: 'primary-navigation', status: 'RUNNING', errors: [] };
    try {
      for (const target of ['/menu.html', '/events.html', '/shop.html', '/index.html#story', '/index.html#reserve']) {
        await page.goto(`${base}/menu.html`, { waitUntil: 'load' });
        await page.getByRole('button', { name: 'باز کردن فهرست', exact: true }).click();
        const link = page.locator(`#main-nav a[href="${target}"]`).first();
        await link.click();
        const expected = new URL(target, base);
        await page.waitForURL(url => url.pathname === expected.pathname && url.hash === expected.hash);
        assert.equal(new URL(page.url()).pathname, expected.pathname);
      }
      navigation.status = 'PASS';
    } catch (error) {
      navigation.status = 'FAIL'; navigation.errors.push(error.stack || String(error));
      try { await shot(page, `failure-${name}-navigation`); } catch (captureError) { navigation.errors.push(`Screenshot failed: ${captureError.message}`); }
    }
    cases.push(navigation);
    }
    if (!retainBrowser) await context.close();
  }
} finally { if (!options.browser && !retainBrowser) await browser.close(); }

let frontendSource;
try {
  // Design tokens, styles, assets, menu/shop pages, admin-panel, and manifests stay untouched from HEAD;
  // only the five explicit D04 event-visibility files in src/ may differ.
  execFileSync('git', ['diff', '--exit-code', 'HEAD', '--', 'public', 'assets', 'build', 'admin-panel', 'index.html', 'menu.html', 'events.html', 'events-curves.html', 'shop.html', 'styles.css', 'script.js', 'package.json', 'package-lock.json', 'src/styles', 'src/pages/MenuPage.tsx', 'src/pages/ShopPage.tsx'], { stdio: 'pipe', cwd: repositoryRoot });
  const allowedSrcDiffs = new Set([
    'src/components/Reservation.tsx',
    'src/components/SiteChrome.tsx',
    'src/content/events.ts',
    'src/pages/EventsPage.tsx',
    'src/pages/HomePage.tsx',
  ]);
  const changedSrc = execFileSync('git', ['diff', '--name-only', 'HEAD', '--', 'src'], { encoding: 'utf8', cwd: repositoryRoot })
    .split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const unexpectedSrc = changedSrc.filter(file => !allowedSrcDiffs.has(file));
  assert.equal(unexpectedSrc.length, 0, `Unexpected src modifications outside D04 visibility scope: ${unexpectedSrc.join(', ')}`);
  frontendSource = 'PASS: design assets, styles, admin-panel, and manifests unchanged; src diffs restricted to D04 visibility files';
} catch (error) {
  frontendSource = `FAIL: unexpected public/admin source diff (${error.message})`;
}
const summary = {
  started, completed: new Date().toISOString(), base, playwright: playwrightVersion, browser: browser.version(),
  headed, retainedBrowser: retainBrowser, ownerObserved: 'NOT CONFIRMED — requires the owner response; headed alone is not proof of observation',
  cases: cases.length, passed: cases.filter(r => r.status === 'PASS').length, failed: cases.filter(r => r.status !== 'PASS').length,
  screenshots, frontendSource,
  historicalScreenshot: 'docs/verification/screenshots/before-home-desktop.png (1783x5345); capture conditions unknown; visual inspection only, pixel parity INCONCLUSIVE',
  accessibility: 'Structural img alt/lang/main/link checks and keyboard interactions only; axe-core and screen-reader audit NOT RUN. No WCAG conformance claim.',
  performance: 'Lab LCP/CLS and event timing samples retained per route; no field Core Web Vitals/INP pass claimed.',
};
await writeFile(path.join(out, 'playwright-results.json'), JSON.stringify({ ...summary, details: cases }, null, 2) + '\n');
await writeFile(path.join(out, 'playwright-summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
return { summary, details: cases, browser, retainedPages };
}

if (typeof process !== 'undefined' && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await verifyPr02();
  if (result.summary.failed || !result.summary.frontendSource.startsWith('PASS')) process.exitCode = 1;
  if (result.summary.retainedBrowser) console.log('Browser left open for owner inspection. Close its test windows after inspection to end this process.');
}
