import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const PUBLIC_URL = process.env.E2E_PUBLIC_MODEA_URL || 'http://127.0.0.1:5188';
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || '.tmp-playwright-results/screenshots';

function ensureScreenshotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

test.describe('PR12 Public Website Completion, UX & SEO Verification', () => {
  test('all 4 public pages expose valid Persian SEO metadata, JSON-LD, robots/sitemap, RTL, and zero overflow on desktop & mobile', async ({
    page,
    request,
  }) => {
    ensureScreenshotDir();

    // Verify robots.txt and sitemap.xml are served cleanly
    const robotsRes = await request.get(`${PUBLIC_URL}/robots.txt`);
    expect(robotsRes.status()).toBe(200);
    expect(await robotsRes.text()).toContain('Disallow: /admin/');

    const sitemapRes = await request.get(`${PUBLIC_URL}/sitemap.xml`);
    expect(sitemapRes.status()).toBe(200);
    expect(await sitemapRes.text()).toContain('menu.html');

    const pages = [
      { path: '/index.html', name: 'home', expectedTitlePart: 'خانه سینادیا' },
      { path: '/menu.html', name: 'menu', expectedTitlePart: 'منوی کافه' },
      { path: '/events.html', name: 'events', expectedTitlePart: 'رویدادها' },
      { path: '/shop.html', name: 'shop', expectedTitlePart: 'گالری زیورآلات' },
    ];

    for (const entry of pages) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${PUBLIC_URL}${entry.path}`, { waitUntil: 'networkidle' });

      await expect(page).toHaveTitle(new RegExp(entry.expectedTitlePart));
      const seoInfo = await page.evaluate(() => {
        const desc = document.head.querySelector('meta[name="description"]')?.getAttribute('content') || '';
        const ogTitle = document.head.querySelector('meta[property="og:title"]')?.getAttribute('content') || '';
        const canonical = document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
        const ld = document.head.querySelector('script[type="application/ld+json"]')?.textContent || '';
        return {
          lang: document.documentElement.lang,
          dir: document.documentElement.dir,
          descLen: desc.length,
          ogTitle,
          canonical,
          ldValid: Boolean(ld && JSON.parse(ld)['@context'] === 'https://schema.org'),
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });

      expect(seoInfo.lang).toBe('fa');
      expect(seoInfo.dir).toBe('rtl');
      expect(seoInfo.descLen).toBeGreaterThan(20);
      expect(seoInfo.ogTitle.length).toBeGreaterThan(5);
      expect(seoInfo.canonical).toContain(entry.path.slice(1));
      expect(seoInfo.ldValid).toBe(true);
      expect(seoInfo.overflow).toBeLessThanOrEqual(1);

      if (entry.name === 'home' || entry.name === 'menu') {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `pr12-public-${entry.name}-desktop.png`),
          fullPage: false,
        });
      }

      // Mobile 375x812 check
      await page.setViewportSize({ width: 375, height: 812 });
      await page.waitForTimeout(120);
      const mobileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(mobileOverflow).toBeLessThanOrEqual(1);

      if (entry.name === 'home') {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, 'pr12-public-home-mobile.png'),
          fullPage: false,
        });
      }
    }
  });
});
