import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { RouteScroll } from '../src/components/RouteScroll';
import { CatalogProvider } from '../src/lib/catalog';

function LocationProbe() {
  const loc = useLocation();
  return createElement('output', { 'data-testid': 'location' }, `${loc.pathname}${loc.search}${loc.hash}`);
}

describe('Landing Page entry flow, route mapping, legacy redirects, and NotFound behavior', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('scrollTo', vi.fn());
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.stubGlobal('IntersectionObserver', class {
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    vi.stubGlobal('ResizeObserver', class {
      observe = vi.fn();
      disconnect = vi.fn();
      unobserve = vi.fn();
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function renderAt(initialEntry: string) {
    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: [initialEntry] },
          createElement(
            CatalogProvider,
            { apiBaseUrl: null },
            createElement(RouteScroll),
            createElement(App),
            createElement(LocationProbe)
          )
        )
      );
    });
  }

  it.each(['/', '/index.html'])('renders the dedicated Landing Page at %s with all four approved destinations', (entry) => {
    renderAt(entry);
    expect(container.querySelector('h1')?.textContent?.trim()).toBe('خانه سینادیا، سینا و نادیا');

    const links = [...container.querySelectorAll<HTMLAnchorElement>('.landing-portals a')];
    expect(links.map((a) => a.querySelector('.landing-portal-title')?.textContent?.trim())).toEqual([
      'صفحه اصلی',
      'منوی خانه',
      'گالری زیورآلات',
      'رویدادها',
    ]);
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/home.html',
      '/menu.html',
      '/shop.html',
      '/events.html',
    ]);
  });

  it('preserves the existing HomePage at /home.html and applies header logo -> / and home icon -> /home.html', () => {
    renderAt('/home.html');
    expect(container.querySelector('.home-page .hero')).not.toBeNull();
    expect(container.querySelector('.home-page video')).not.toBeNull();
    expect(container.querySelector('header .brand')?.getAttribute('href')).toBe('/');
    expect(container.querySelector('header a[aria-label="رفتن به صفحه اصلی"]')?.getAttribute('href')).toBe('/home.html');

    const navLinks = [...container.querySelectorAll<HTMLAnchorElement>('header .main-nav a')];
    expect(navLinks[0]?.textContent?.trim()).toBe('صفحه اصلی');
    expect(navLinks[0]?.getAttribute('href')).toBe('/home.html');
    expect(navLinks.find((a) => a.textContent?.trim() === 'داستان ما')?.getAttribute('href')).toBe('/home.html#story');
    expect(navLinks.find((a) => a.textContent?.trim() === 'رزرو میز')?.getAttribute('href')).toBe('/home.html#reserve');
  });

  it('renders predictable NotFoundPage on unknown routes instead of silently showing LandingPage', () => {
    renderAt('/unknown-nonexistent-page');
    expect(container.querySelector('.landing-page')).toBeNull();
    expect(container.querySelector('.not-found-page')).not.toBeNull();
    expect(container.querySelector('h1')?.textContent?.trim()).toBe('صفحهٔ مورد نظر پیدا نشد');
    expect(container.querySelector('.not-found-actions a[href="/"]')).not.toBeNull();
    expect(container.querySelector('.not-found-actions a[href="/home.html"]')).not.toBeNull();
  });

  it.each([
    ['/?event=confirmed-music-night#reserve', '/home.html?event=confirmed-music-night#reserve'],
    ['/#reserve', '/home.html#reserve'],
    ['/index.html#story', '/home.html#story'],
    ['/?homeSection=menu', '/home.html#menu'],
    ['/index.html?homeSection=events', '/home.html#events'],
  ])('forwards legacy HomePage link %s to %s', (legacyUrl, expectedUrl) => {
    renderAt(legacyUrl);
    expect(container.querySelector('[data-testid="location"]')?.textContent).toBe(expectedUrl);
    expect(container.querySelector('.home-page')).not.toBeNull();
  });
});
