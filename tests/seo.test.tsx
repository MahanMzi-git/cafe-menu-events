// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { RouteSeo } from '../src/components/RouteSeo';
import {
  buildJsonLdGraph,
  CANONICAL_ORIGIN,
  PAGE_SEO,
  resolveAssetUrl,
  resolveCanonicalUrl,
  resolvePageSeoKey,
  SCHEMA_IDS,
} from '../src/lib/seo';
import { renderRoute } from '../src/entry-server';
import { legacyRedirectPage } from '../build/legacy-pages';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const ROOT = process.cwd();

describe('PR12 & PR13 Public Website Technical SEO, SSG Prerendering & Structured Data', () => {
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

  it('includes valid Persian SEO metadata, LCP preload, absolute canonical/OG/Twitter URLs, and linked Schema.org @graph in all 4 HTML entrypoints', () => {
    const expectedPages: Array<{ file: string; url: string; entityType: string }> = [
      { file: 'index.html', url: 'https://sinadia.ir/', entityType: 'CafeOrCoffeeShop' },
      { file: 'menu.html', url: 'https://sinadia.ir/menu.html', entityType: 'Menu' },
      { file: 'events.html', url: 'https://sinadia.ir/events.html', entityType: 'EventSeries' },
      { file: 'shop.html', url: 'https://sinadia.ir/shop.html', entityType: 'Store' },
    ];

    for (const { file, url, entityType } of expectedPages) {
      const html = fs.readFileSync(path.join(ROOT, file), 'utf-8');
      expect(html, `${file} must have lang="fa" dir="rtl"`).toContain('lang="fa" dir="rtl"');
      expect(html, `${file} must have meta description`).toMatch(/<meta\s+name="description"\s+content="[^"]{20,}"/);
      expect(html, `${file} must have exact canonical URL`).toContain(`<link rel="canonical" href="${url}" />`);
      expect(html, `${file} must have exact og:url`).toContain(`<meta property="og:url" content="${url}" />`);
      expect(html, `${file} must have absolute og:image`).toMatch(
        /<meta property="og:image" content="https:\/\/sinadia\.ir\/assets\/[^"]+" \/>/
      );
      expect(html, `${file} must have absolute twitter:image`).toMatch(
        /<meta name="twitter:image" content="https:\/\/sinadia\.ir\/assets\/[^"]+" \/>/
      );
      expect(html, `${file} must have LCP image preload`).toMatch(
        /<link rel="preload" as="image" href="assets\/[^"]+"[^>]*type="image\/webp" fetchpriority="high" \/>/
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
      expect(Array.isArray(parsed['@graph'])).toBe(true);

      const graph = parsed['@graph'] as Array<Record<string, unknown>>;
      const org = graph.find((n) => n['@type'] === 'Organization');
      const cafe = graph.find((n) => n['@type'] === 'CafeOrCoffeeShop');
      const website = graph.find((n) => n['@type'] === 'WebSite');
      const webpage = graph.find((n) => n['@type'] === 'WebPage');
      const entity = graph.find((n) => n['@type'] === entityType);

      expect(org?.['@id']).toBe(SCHEMA_IDS.organization);
      expect(org?.name).toBe('کافه سینادیا');
      expect(org?.alternateName).toBe('Sinadia Art Gallery');
      expect(org?.telephone).toBe('+989158585443');
      expect((org?.address as Record<string, unknown>)?.streetAddress).toContain('پاستور ۹');
      expect((org?.address as Record<string, unknown>)?.addressLocality).toBe('مشهد');

      expect(cafe?.['@id']).toBe(SCHEMA_IDS.cafe);
      expect(website?.['@id']).toBe(SCHEMA_IDS.website);
      expect(webpage?.url).toBe(url);
      expect(entity?.url).toBe(url);

      // Guardrail: never fabricate coordinates, openingHours, ratings, reviews, social URLs, or prices
      for (const node of graph) {
        expect(node.geo).toBeUndefined();
        expect(node.openingHours).toBeUndefined();
        expect(node.openingHoursSpecification).toBeUndefined();
        expect(node.aggregateRating).toBeUndefined();
        expect(node.review).toBeUndefined();
        expect(node.priceRange).toBeUndefined();
        expect(node.sameAs).toBeUndefined();
      }
    }

    // Verify programmatic graph builder matches schema contract
    const homeGraph = buildJsonLdGraph('home');
    expect(homeGraph['@context']).toBe('https://schema.org');
    expect(Array.isArray(homeGraph['@graph'])).toBe(true);
  });

  it('prerenders full Persian semantic HTML with a single h1 for all 4 public routes via React 19 SSR', () => {
    const routesToCheck: Array<{ url: string; expectedText: string }> = [
      { url: '/', expectedText: 'سینا و نادیا' },
      { url: '/menu.html', expectedText: 'منوی خانه سینادیا' },
      { url: '/events.html', expectedText: 'ایونت‌های' },
      { url: '/shop.html', expectedText: 'جواهراتی' },
    ];

    for (const { url, expectedText } of routesToCheck) {
      const html = renderRoute(url, '/');
      expect(html.length, `${url} must render substantial semantic HTML`).toBeGreaterThan(2000);
      expect(html, `${url} must include visible Persian content`).toContain(expectedText);
      const h1Matches = html.match(/<h1[\s>]/g) || [];
      expect(h1Matches.length, `${url} must render exactly one <h1>`).toBe(1);
    }
  });

  it('marks legacy HTML alias routes as noindex, follow with canonical links to prevent duplicate indexation', () => {
    const legacyCurves = fs.readFileSync(path.join(ROOT, 'events-curves.html'), 'utf-8');
    expect(legacyCurves).toContain('<meta name="robots" content="noindex, follow" />');
    expect(legacyCurves).toContain('<link rel="canonical" href="https://sinadia.ir/events.html" />');

    const nestedHome = legacyRedirectPage('index.html');
    expect(nestedHome).toContain('<meta name="robots" content="noindex, follow">');
    expect(nestedHome).toContain('<link rel="canonical" href="https://sinadia.ir/">');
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
