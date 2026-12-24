// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import jsonld from 'jsonld';
import { describe, expect, it } from 'vitest';
import { RouteSeo } from '../src/components/RouteSeo';
import {
  buildJsonLdGraph,
  BUSINESS_PHONE,
  BUSINESS_STREET_ADDRESS,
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

const UNSUPPORTED_CLAIMS = [
  'نمایشنامه‌خوانی',
  'شب‌های موسیقی',
  'دورهمی‌های فرهنگی',
  'قهوه تخصصی',
  'قهوه‌های تخصصی',
  'زیورآلات دست‌ساز',
  'محلهٔ بهشت',
  'محله بهشت',
];

const SCHEMA_ORG_OFFLINE_CONTEXT = {
  '@context': {
    '@vocab': 'https://schema.org/',
    url: { '@type': '@id' },
    logo: { '@type': '@id' },
    image: { '@type': '@id' },
    hasMenu: { '@type': '@id' },
    parentOrganization: { '@type': '@id' },
    publisher: { '@type': '@id' },
    isPartOf: { '@type': '@id' },
    about: { '@type': '@id' },
    mainEntity: { '@type': '@id' },
    mainEntityOfPage: { '@type': '@id' },
    location: { '@type': '@id' },
    organizer: { '@type': '@id' },
  },
};

const offlineDocumentLoader = async (url: string) => {
  if (url === 'https://schema.org' || url === 'https://schema.org/' || url === 'http://schema.org') {
    return {
      contextUrl: null,
      document: SCHEMA_ORG_OFFLINE_CONTEXT,
      documentUrl: url,
    };
  }
  throw new Error(`Unexpected remote JSON-LD context fetch in test: ${url}`);
};

describe('PR12 & PR13 Public Website Technical SEO, SSG Prerendering & JSON-LD 1.1 Validation', () => {
  it('resolves SEO keys and canonical URLs accurately across all public routes', () => {
    expect(resolvePageSeoKey('/')).toBe('landing');
    expect(resolvePageSeoKey('/index.html')).toBe('landing');
    expect(resolvePageSeoKey('/home.html')).toBe('home');
    expect(resolvePageSeoKey('/menu.html')).toBe('menu');
    expect(resolvePageSeoKey('/events.html')).toBe('events');
    expect(resolvePageSeoKey('/events-curves.html')).toBe('events');
    expect(resolvePageSeoKey('/shop.html')).toBe('shop');

    expect(CANONICAL_ORIGIN).toBe('https://sinadia.ir');
    expect(resolveCanonicalUrl('')).toBe('https://sinadia.ir/');
    expect(resolveCanonicalUrl('index.html')).toBe('https://sinadia.ir/');
    expect(resolveCanonicalUrl('home.html')).toBe('https://sinadia.ir/home.html');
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

  it('validates JSON-LD 1.1 semantic expansion, strict @graph root shape, verified facts, and zero unsupported claims on all 5 HTML entrypoints', async () => {
    const expectedPages: Array<{
      key: keyof typeof PAGE_SEO;
      file: string;
      url: string;
      entityUrl?: string;
      entityType: string;
      mainEntityId: string;
    }> = [
      { key: 'landing', file: 'index.html', url: 'https://sinadia.ir/', entityType: 'CafeOrCoffeeShop', mainEntityId: SCHEMA_IDS.cafe },
      { key: 'home', file: 'home.html', url: 'https://sinadia.ir/home.html', entityUrl: 'https://sinadia.ir/', entityType: 'CafeOrCoffeeShop', mainEntityId: SCHEMA_IDS.cafe },
      { key: 'menu', file: 'menu.html', url: 'https://sinadia.ir/menu.html', entityType: 'Menu', mainEntityId: SCHEMA_IDS.menu },
      { key: 'events', file: 'events.html', url: 'https://sinadia.ir/events.html', entityType: 'EventSeries', mainEntityId: SCHEMA_IDS.events },
      { key: 'shop', file: 'shop.html', url: 'https://sinadia.ir/shop.html', entityType: 'Store', mainEntityId: SCHEMA_IDS.shop },
    ];

    const forbiddenExpandedProps = [
      'https://schema.org/geo',
      'https://schema.org/openingHours',
      'https://schema.org/openingHoursSpecification',
      'https://schema.org/aggregateRating',
      'https://schema.org/review',
      'https://schema.org/priceRange',
      'https://schema.org/sameAs',
    ];

    for (const { key, file, url, entityUrl, entityType, mainEntityId } of expectedPages) {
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

      for (const claim of UNSUPPORTED_CLAIMS) {
        expect(html, `${file} must not contain unsupported claim "${claim}"`).not.toContain(claim);
      }

      const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      expect(ldMatch, `${file} must contain JSON-LD structured data`).not.toBeNull();
      const parsed = JSON.parse(ldMatch![1]) as Record<string, unknown>;

      // Strict JSON-LD 1.1 @graph root shape: ONLY @context and @graph at root (no mixed root entity properties)
      expect(Object.keys(parsed).sort()).toEqual(['@context', '@graph']);
      expect(parsed).toEqual(buildJsonLdGraph(key));

      // Real W3C JSON-LD 1.1 semantic expansion via jsonld.expand()
      const expanded = (await jsonld.expand(parsed as jsonld.JsonLdDocument, {
        documentLoader: offlineDocumentLoader as unknown as jsonld.Options.Expand['documentLoader'],
      })) as Array<Record<string, unknown>>;

      expect(expanded.length, `${file} expanded @graph must contain >= 4 nodes`).toBeGreaterThanOrEqual(4);

      const ids = expanded.map((n) => String(n['@id'] || ''));
      expect(new Set(ids).size, `${file} must not have duplicate @id nodes`).toBe(ids.length);
      for (const id of ids) {
        expect(id.startsWith(`${CANONICAL_ORIGIN}/`), `${file} @id must use canonical origin: ${id}`).toBe(true);
      }

      const byType = (typeName: string) =>
        expanded.find((n) => Array.isArray(n['@type']) && (n['@type'] as string[]).includes(`https://schema.org/${typeName}`));

      const org = byType('Organization');
      const cafe = byType('CafeOrCoffeeShop');
      const website = byType('WebSite');
      const webpage = byType('WebPage');
      const entity = byType(entityType);

      expect(org?.['@id']).toBe(SCHEMA_IDS.organization);
      expect((org?.['https://schema.org/telephone'] as Array<{ '@value': string }>)?.[0]?.['@value']).toBe(BUSINESS_PHONE);
      const orgAddr = (org?.['https://schema.org/address'] as Array<Record<string, unknown>>)?.[0];
      expect((orgAddr?.['https://schema.org/streetAddress'] as Array<{ '@value': string }>)?.[0]?.['@value']).toBe(
        BUSINESS_STREET_ADDRESS
      );
      expect((orgAddr?.['https://schema.org/addressLocality'] as Array<{ '@value': string }>)?.[0]?.['@value']).toBe('مشهد');

      expect(cafe?.['@id']).toBe(SCHEMA_IDS.cafe);
      expect(website?.['@id']).toBe(SCHEMA_IDS.website);
      expect((webpage?.['https://schema.org/url'] as Array<{ '@id': string }>)?.[0]?.['@id']).toBe(url);
      expect((webpage?.['https://schema.org/isPartOf'] as Array<{ '@id': string }>)?.[0]?.['@id']).toBe(SCHEMA_IDS.website);
      expect((webpage?.['https://schema.org/mainEntity'] as Array<{ '@id': string }>)?.[0]?.['@id']).toBe(mainEntityId);
      expect((entity?.['https://schema.org/url'] as Array<{ '@id': string }>)?.[0]?.['@id']).toBe(entityUrl ?? url);

      // Guardrail: zero fabricated properties in expanded semantic graph
      for (const node of expanded) {
        for (const prop of forbiddenExpandedProps) {
          expect(node[prop], `${file} must not contain fabricated property ${prop}`).toBeUndefined();
        }
      }
    }
  });

  it('prerenders full Persian semantic HTML with a single h1 and verified address for all 5 public routes via React 19 SSR', () => {
    const routesToCheck: Array<{ url: string; expectedText: string; minLength: number }> = [
      { url: '/', expectedText: 'خانه سینادیا، سینا و نادیا', minLength: 1200 },
      { url: '/home.html', expectedText: 'سینا و نادیا', minLength: 2000 },
      { url: '/menu.html', expectedText: 'منوی خانه سینادیا', minLength: 2000 },
      { url: '/events.html', expectedText: 'رویدادهای', minLength: 2000 },
      { url: '/shop.html', expectedText: 'جواهراتی', minLength: 2000 },
    ];

    for (const { url, expectedText, minLength } of routesToCheck) {
      const html = renderRoute(url, '/');
      expect(html.length, `${url} must render substantial semantic HTML`).toBeGreaterThan(minLength);
      expect(html, `${url} must include visible Persian content`).toContain(expectedText);
      expect(html, `${url} must use verified address without unconfirmed neighborhood`).not.toContain('محلهٔ بهشت');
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
      'https://sinadia.ir/home.html',
      'https://sinadia.ir/menu.html',
      'https://sinadia.ir/events.html',
      'https://sinadia.ir/shop.html',
    ]);
  });
});
