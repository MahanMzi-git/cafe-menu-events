// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { RouteSeo } from '../src/components/RouteSeo';
import { CANONICAL_ORIGIN, PAGE_SEO, resolveAssetUrl, resolveCanonicalUrl, resolvePageSeoKey } from '../src/lib/seo';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = process.cwd();

describe('PR12 Public Website SEO, Metadata & Structured Data', () => {
  it('resolves SEO keys and canonical URLs accurately across all public routes', () => {
    expect(resolvePageSeoKey('/')).toBe('home');
    expect(resolvePageSeoKey('/index.html')).toBe('home');
    expect(resolvePageSeoKey('/menu.html')).toBe('menu');
    expect(resolvePageSeoKey('/events.html')).toBe('events');
    expect(resolvePageSeoKey('/events-curves.html')).toBe('events');
    expect(resolvePageSeoKey('/shop.html')).toBe('shop');

    expect(CANONICAL_ORIGIN).toBe('https://sinadia.ir');
    expect(resolveCanonicalUrl('')).toBe('https://sinadia.ir/');
    expect(resolveCanonicalUrl('index.html')).toBe('https://sinadia.ir/');
    expect(resolveCanonicalUrl('menu.html')).toBe('https://sinadia.ir/menu.html');
    expect(resolveCanonicalUrl('events.html')).toBe('https://sinadia.ir/events.html');
    expect(resolveCanonicalUrl('shop.html')).toBe('https://sinadia.ir/shop.html');
    expect(resolveAssetUrl('assets/cafe/images/sinadia-logo-blue.png')).toBe(
      'https://sinadia.ir/assets/cafe/images/sinadia-logo-blue.png'
    );
  });

  it('updates document title, description, OG tags, canonical link, and live announcement via RouteSeo', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/events.html'] },
          React.createElement(RouteSeo)
        )
      );
    });

    expect(document.title).toBe(PAGE_SEO.events.title);
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe(
      PAGE_SEO.events.description
    );
    expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute('content')).toBe(
      PAGE_SEO.events.title
    );
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(
      'https://sinadia.ir/events.html'
    );
    expect(document.head.querySelector('meta[property="og:url"]')?.getAttribute('content')).toBe(
      'https://sinadia.ir/events.html'
    );
    expect(document.head.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(
      'https://sinadia.ir/assets/cafe/images/events-hero-1920-opt-960.webp'
    );
    expect(document.head.querySelector('meta[name="twitter:image"]')?.getAttribute('content')).toBe(
      'https://sinadia.ir/assets/cafe/images/events-hero-1920-opt-960.webp'
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe(PAGE_SEO.events.announceLabel);

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('includes valid Persian SEO metadata, absolute https://sinadia.ir canonical/OG/Twitter URLs, and JSON-LD in all 4 static HTML entrypoints', () => {
    const expectedUrls: Record<string, string> = {
      'index.html': 'https://sinadia.ir/',
      'menu.html': 'https://sinadia.ir/menu.html',
      'events.html': 'https://sinadia.ir/events.html',
      'shop.html': 'https://sinadia.ir/shop.html',
    };

    for (const [file, expectedUrl] of Object.entries(expectedUrls)) {
      const html = fs.readFileSync(path.join(ROOT, file), 'utf-8');
      expect(html, `${file} must have lang="fa" dir="rtl"`).toContain('lang="fa" dir="rtl"');
      expect(html, `${file} must have meta description`).toMatch(/<meta\s+name="description"\s+content="[^"]{20,}"/);
      expect(html, `${file} must have exact canonical URL`).toContain(`<link rel="canonical" href="${expectedUrl}" />`);
      expect(html, `${file} must have exact og:url`).toContain(`<meta property="og:url" content="${expectedUrl}" />`);
      expect(html, `${file} must have absolute og:image`).toMatch(
        /<meta property="og:image" content="https:\/\/sinadia\.ir\/assets\/[^"]+" \/>/
      );
      expect(html, `${file} must have absolute twitter:image`).toMatch(
        /<meta name="twitter:image" content="https:\/\/sinadia\.ir\/assets\/[^"]+" \/>/
      );
      expect(html, `${file} must have og:title`).toContain('property="og:title"');
      expect(html, `${file} must have og:locale fa_IR`).toContain('content="fa_IR"');
      expect(html, `${file} must have twitter:card`).toContain('name="twitter:card"');
      expect(html, `${file} must have skip-link`).toContain('href="#main"');
      expect(html, `${file} must have noscript fallback`).toContain('<noscript>');

      const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      expect(ldMatch, `${file} must contain JSON-LD structured data`).not.toBeNull();
      const parsed = JSON.parse(ldMatch![1]);
      expect(parsed['@context']).toBe('https://schema.org');
      expect(parsed['@type']).toBeTruthy();
      expect(parsed.url).toBe(expectedUrl);
      expect(parsed.priceRange).toBeUndefined();
      expect(parsed.aggregateRating).toBeUndefined();
      if (file === 'index.html') {
        expect(parsed.telephone).toBe('+989158585443');
        expect(parsed.address?.addressLocality).toBe('مشهد');
        expect(parsed.address?.streetAddress).toContain('پاستور ۹');
        expect(parsed.openingHours).toBeUndefined();
      }
    }
  });

  it('ships robots.txt (disallowing /admin/ and /api/) and absolute https://sinadia.ir sitemap.xml covering all public pages', () => {
    const robots = fs.readFileSync(path.join(ROOT, 'public/robots.txt'), 'utf-8');
    expect(robots).toContain('Disallow: /admin/');
    expect(robots).toContain('Disallow: /api/');
    expect(robots).toContain('Sitemap: https://sinadia.ir/sitemap.xml');

    const sitemap = fs.readFileSync(path.join(ROOT, 'public/sitemap.xml'), 'utf-8');
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toEqual([
      'https://sinadia.ir/',
      'https://sinadia.ir/menu.html',
      'https://sinadia.ir/events.html',
      'https://sinadia.ir/shop.html',
    ]);
  });
});
