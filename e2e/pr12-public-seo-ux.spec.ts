import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const PUBLIC_URL = process.env.E2E_PUBLIC_MODEA_URL || 'http://127.0.0.1:5188';
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR || '.tmp-playwright-results/screenshots';

const RESPONSIVE_VIEWPORTS = [
  { name: 'small-mobile', width: 320, height: 720 },
  { name: 'mobile', width: 375, height: 812 },
  { name: 'large-mobile', width: 430, height: 932 },
  { name: 'tablet-portrait', width: 768, height: 1024 },
  { name: 'tablet-landscape', width: 1024, height: 768 },
  { name: 'laptop', width: 1366, height: 768 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'large-desktop', width: 1920, height: 1080 },
];

function ensureScreenshotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

test.describe('PR12 Public Website Completion, UX & SEO Verification', () => {
  test('all 4 public pages pass 8-viewport zero-overflow, Persian SEO metadata, JSON-LD, robots/sitemap, and visual captures', async ({
    page,
    request,
  }) => {
    ensureScreenshotDir();

    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // Verify robots.txt and sitemap.xml are served cleanly with https://sinadia.ir
    const robotsRes = await request.get(`${PUBLIC_URL}/robots.txt`);
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain('Disallow: /admin/');
    expect(robotsText).toContain('Sitemap: https://sinadia.ir/sitemap.xml');

    const sitemapRes = await request.get(`${PUBLIC_URL}/sitemap.xml`);
    expect(sitemapRes.status()).toBe(200);
    const sitemapText = await sitemapRes.text();
    expect(sitemapText).toContain('<loc>https://sinadia.ir/</loc>');
    expect(sitemapText).toContain('<loc>https://sinadia.ir/menu.html</loc>');
    expect(sitemapText).toContain('<loc>https://sinadia.ir/events.html</loc>');
    expect(sitemapText).toContain('<loc>https://sinadia.ir/shop.html</loc>');

    const pages = [
      { path: '/index.html', name: 'home', expectedTitlePart: 'خانه سینادیا', expectedCanonical: 'https://sinadia.ir/' },
      { path: '/menu.html', name: 'menu', expectedTitlePart: 'منوی کافه', expectedCanonical: 'https://sinadia.ir/menu.html' },
      { path: '/events.html', name: 'events', expectedTitlePart: 'رویدادها', expectedCanonical: 'https://sinadia.ir/events.html' },
      { path: '/shop.html', name: 'shop', expectedTitlePart: 'گالری زیورآلات', expectedCanonical: 'https://sinadia.ir/shop.html' },
    ];

    for (const entry of pages) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${PUBLIC_URL}${entry.path}`, { waitUntil: 'networkidle' });

      await expect(page).toHaveTitle(new RegExp(entry.expectedTitlePart));
      const seoInfo = await page.evaluate(() => {
        const desc = document.head.querySelector('meta[name="description"]')?.getAttribute('content') || '';
        const ogTitle = document.head.querySelector('meta[property="og:title"]')?.getAttribute('content') || '';
        const ogUrl = document.head.querySelector('meta[property="og:url"]')?.getAttribute('content') || '';
        const ogImage = document.head.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
        const twitterImage = document.head.querySelector('meta[name="twitter:image"]')?.getAttribute('content') || '';
        const canonicalLinks = document.head.querySelectorAll('link[rel="canonical"]');
        const canonical = canonicalLinks[0]?.getAttribute('href') || '';
        const ld = document.head.querySelector('script[type="application/ld+json"]')?.textContent || '';
        const parsedLd = ld ? JSON.parse(ld) : null;
        const graph = Array.isArray(parsedLd?.['@graph']) ? parsedLd['@graph'] : parsedLd ? [parsedLd] : [];
        const webPageNode = graph.find((n: Record<string, unknown>) => n?.['@type'] === 'WebPage');
        const hasFabricated = graph.some(
          (n: Record<string, unknown>) =>
            Boolean(n?.priceRange || n?.aggregateRating || n?.geo || n?.openingHours)
        );
        const brokenImages = [...document.querySelectorAll('img')]
          .filter((img) => img.complete && img.offsetParent !== null && img.naturalWidth === 0)
          .map((img) => img.src);
        return {
          lang: document.documentElement.lang,
          dir: document.documentElement.dir,
          descLen: desc.length,
          ogTitle,
          ogUrl,
          ogImage,
          twitterImage,
          canonicalCount: canonicalLinks.length,
          canonical,
          ldUrl: (webPageNode?.url as string) || parsedLd?.url || '',
          ldValid: Boolean(
            parsedLd &&
              parsedLd['@context'] === 'https://schema.org' &&
              graph.length >= 4 &&
              !hasFabricated
          ),
          brokenImages,
        };
      });

      expect(seoInfo.lang).toBe('fa');
      expect(seoInfo.dir).toBe('rtl');
      expect(seoInfo.descLen).toBeGreaterThan(20);
      expect(seoInfo.ogTitle.length).toBeGreaterThan(5);
      expect(seoInfo.canonicalCount).toBe(1);
      expect(seoInfo.canonical).toBe(entry.expectedCanonical);
      expect(seoInfo.ogUrl).toBe(entry.expectedCanonical);
      expect(seoInfo.ogImage.startsWith('https://sinadia.ir/assets/')).toBe(true);
      expect(seoInfo.twitterImage.startsWith('https://sinadia.ir/assets/')).toBe(true);
      expect(seoInfo.ldUrl).toBe(entry.expectedCanonical);
      expect(seoInfo.ldValid).toBe(true);
      expect(seoInfo.brokenImages, `Broken images on ${entry.name}`).toEqual([]);

      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, `pr12-public-${entry.name}-desktop.png`),
        fullPage: false,
      });

      // Verify all 8 viewports for zero horizontal overflow
      for (const vp of RESPONSIVE_VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.waitForTimeout(80);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(
          overflow,
          `Horizontal overflow on ${entry.name} at ${vp.name} (${vp.width}x${vp.height})`
        ).toBeLessThanOrEqual(1);

        if (vp.name === 'mobile') {
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, `pr12-public-${entry.name}-mobile.png`),
            fullPage: false,
          });
        }
      }
    }

    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join('; ')}`).toEqual([]);
  });
});
