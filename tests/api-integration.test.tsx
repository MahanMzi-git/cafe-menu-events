import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  buildPublicApiUrl,
  fetchPublicEvents,
  fetchPublicGallery,
  fetchPublicMenu,
  fetchPublicSite,
  getApiBaseUrl,
} from '../src/lib/api';
import { assetUrl } from '../src/lib/assets';
import { CatalogProvider } from '../src/lib/catalog';
import { formatMenuCardPrice } from '../src/lib/price';
import { Reservation } from '../src/components/Reservation';
import { RouteScroll } from '../src/components/RouteScroll';
import { EventsPage } from '../src/pages/EventsPage';
import { HomePage } from '../src/pages/HomePage';
import { MenuPage } from '../src/pages/MenuPage';
import { ShopPage } from '../src/pages/ShopPage';

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('PR03 price formatting, asset URLs, and API client contracts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('preserves stored integer Toman while formatting existing abbreviated menu display (D01)', () => {
    expect(formatMenuCardPrice(190000)).toBe('۱۹۰');
    expect(formatMenuCardPrice(255000)).toBe('۲۵۵');
    expect(formatMenuCardPrice(0)).toBe('۰');
    expect(formatMenuCardPrice(190500)).toBe('۱۹۰۵۰۰');
    expect(() => formatMenuCardPrice(-1000)).toThrow(RangeError);
    expect(() => formatMenuCardPrice(190.5)).toThrow(RangeError);
  });

  it('resolves static assets, absolute URLs, and future /media/ paths safely', () => {
    expect(assetUrl('/assets/cafe/images/sinadia-logo-blue.png')).toBe('/assets/cafe/images/sinadia-logo-blue.png');
    expect(assetUrl('https://cdn.example.test/photo.webp')).toBe('https://cdn.example.test/photo.webp');
    expect(assetUrl('/media/menu/espresso.webp', '')).toBe('/media/menu/espresso.webp');
    expect(assetUrl('/media/menu/espresso.webp', '/api/v1')).toBe('/media/menu/espresso.webp');
    expect(assetUrl('/media/menu/espresso.webp', 'https://api.example.test/api/v1')).toBe(
      'https://api.example.test/media/menu/espresso.webp',
    );
  });

  it('distinguishes unconfigured static mode (Mode A) from configured API mode (Mode B)', () => {
    expect(getApiBaseUrl(undefined)).toBeNull();
    expect(getApiBaseUrl('')).toBeNull();
    expect(getApiBaseUrl('   ')).toBeNull();
    expect(getApiBaseUrl('/api/v1/')).toBe('/api/v1');
    expect(getApiBaseUrl('http://127.0.0.1:8000/api/v1/')).toBe('http://127.0.0.1:8000/api/v1');
    expect(buildPublicApiUrl('/api/v1', 'menu')).toBe('/api/v1/public/menu/');
  });

  it('validates API responses and rejects HTTP errors and malformed payloads', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          currency: 'toman',
          categories: [{ id: 'coffee', name: 'نوشیدنی‌های گرم بر پایه اسپرسو', position: 0 }],
          items: [
            {
              id: 'coffee-0',
              name: 'اسپرسو',
              category: 'coffee',
              description: '',
              price_toman: 190000,
              image: '/assets/images/menu/hot-coffee/espresso-opt-320.webp',
              is_available: true,
              position: 0,
            },
          ],
          favorites: { coffee: ['coffee-0'], cold: [], tea: [] },
        }),
      )
      .mockResolvedValueOnce(jsonResponse({ detail: 'server error' }, 500))
      .mockResolvedValueOnce(jsonResponse({ broken: true }, 200))
      .mockResolvedValueOnce(
        jsonResponse({
          timezone: 'Asia/Tehran',
          categories: [{ id: 'music', name: 'رویدادهای موسیقی', position: 0 }],
          events: [
            {
              id: 'program-music',
              series_id: 'program-music',
              category: 'music',
              title: 'موسیقی سنتی',
              description: '',
              date_label: '۲۹ آبان',
              time: '۲۰:۰۰',
              image: '',
              alt: '',
            },
            {
              id: 'confirmed-night',
              series_id: 'confirmed-night',
              category: 'music',
              title: 'شب موسیقی تاییدشده',
              description: 'توضیح',
              date_label: '۲۵ آذر · جمعه',
              time: '۲۰:۰۰',
              image: '/assets/cafe/images/event-music-opt-320.webp',
              alt: 'تصویر موسیقی',
            },
          ],
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const menu = await fetchPublicMenu('/api/v1');
    expect(menu.items[0].priceToman).toBe(190000);
    expect(menu.items[0].price).toBe('۱۹۰');

    await expect(fetchPublicGallery('/api/v1')).rejects.toBeInstanceOf(ApiClientError);
    await expect(fetchPublicSite('/api/v1')).rejects.toBeInstanceOf(ApiClientError);

    const events = await fetchPublicEvents('/api/v1');
    expect(events.events.map((event) => event.id)).toEqual(['confirmed-night']);
  });
});

describe('PR03 Mode A static fallback vs Mode B API integration and retry', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('Mode A uses static content with zero API requests when API base URL is unset', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/menu.html'] },
          createElement(CatalogProvider, { apiBaseUrl: null }, createElement(MenuPage)),
        ),
      );
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.querySelectorAll('[data-menu-item]')).toHaveLength(54);
    expect(container.querySelector('#coffee-0 bdi')?.textContent).toBe('۱۹۰');
  });

  it('Mode B shows error and retry without falling back to static data, then renders API data on retry', async () => {
    let menuAttempts = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/public/menu/')) {
        menuAttempts += 1;
        if (menuAttempts === 1) {
          return jsonResponse({ detail: 'unavailable' }, 503);
        }
        return jsonResponse({
          currency: 'toman',
          categories: [{ id: 'coffee', name: 'نوشیدنی‌های گرم بر پایه اسپرسو', position: 0 }],
          items: [
            {
              id: 'api-espresso',
              name: 'اسپرسوی زنده',
              category: 'coffee',
              description: 'از دیتابیس',
              price_toman: 190000,
              image: '/assets/images/menu/hot-coffee/espresso-opt-320.webp',
              is_available: true,
              position: 0,
            },
          ],
          favorites: { coffee: ['api-espresso'], cold: [], tea: [] },
        });
      }
      if (url.endsWith('/public/events/')) {
        return jsonResponse({
          timezone: 'Asia/Tehran',
          categories: [{ id: 'music', name: 'رویدادهای موسیقی', position: 0 }],
          events: [],
        });
      }
      if (url.endsWith('/public/gallery/')) {
        return jsonResponse({
          collections: [
            {
              id: 'women-rings',
              category: 'rings',
              audience: 'women',
              name: 'انگشتر زنده',
              title: 'انگشترهای سینادیا',
              description: 'توضیح',
              image: '/assets/jewelry/rings-wood.webp',
              alt: 'انگشتر',
              width: 800,
              height: 635,
              position: '50% 58%',
              sort_order: 0,
            },
          ],
        });
      }
      return jsonResponse({
        settings: {
          name: 'خانه سینادیا',
          phone: '۰۹۱۵۸۵۸۵۴۴۳',
          phone_href: 'tel:+989158585443',
          address: 'مشهد، نشانی زنده',
          hours: '۹ تا ۲۳:۱۵',
          instagram: 'sinadia_artgallery',
          instagram_url: 'https://www.instagram.com/sinadia_artgallery/',
        },
        editorial_blocks: {
          'menu-intro': { title: 'معرفی منو', text: 'معرفی زنده از سرور' },
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/menu.html'] },
          createElement(CatalogProvider, { apiBaseUrl: '/api/v1' }, createElement(MenuPage)),
        ),
      );
    });

    // Must show explicit error and NOT silently render static 54 menu items.
    expect(container.querySelector('.api-error[role="alert"]')).not.toBeNull();
    expect(container.querySelectorAll('[data-menu-item]')).toHaveLength(0);
    expect(container.querySelector('#coffee-0')).toBeNull();
    expect(container.querySelector('.menu-welcome-copy span')?.textContent).toBe('معرفی زنده از سرور');

    // Click retry -> recovers from API and displays 190000 as ۱۹۰.
    const retryButton = container.querySelector<HTMLButtonElement>('.api-error button')!;
    await act(async () => {
      retryButton.click();
    });

    expect(container.querySelector('.api-error')).toBeNull();
    expect(container.querySelectorAll('[data-menu-item]')).toHaveLength(1);
    expect(container.querySelector('#api-espresso h3')?.textContent).toBe('اسپرسوی زنده');
    expect(container.querySelector('#api-espresso bdi')?.textContent).toBe('۱۹۰');

    // Verify ShopPage and EventsPage consume live API data through the same provider.
    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/shop.html'] },
          createElement(CatalogProvider, { apiBaseUrl: '/api/v1' }, createElement(ShopPage)),
        ),
      );
    });
    expect(container.querySelectorAll('.jewelry-card')).toHaveLength(1);
    expect(container.querySelector('.jewelry-card span')?.textContent).toBe('انگشتر زنده');

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/events.html'] },
          createElement(CatalogProvider, { apiBaseUrl: '/api/v1' }, createElement(EventsPage)),
        ),
      );
    });
    expect(container.querySelectorAll('.event-card')).toHaveLength(0);
    expect(container.querySelector('#all .events-empty')).not.toBeNull();
  });

  it('handles ShopPage /site/ error with zero empty hrefs and recovers on retry', async () => {
    let siteAttempts = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/public/site/')) {
        siteAttempts += 1;
        if (siteAttempts === 1) return jsonResponse({ detail: 'site error' }, 503);
        return jsonResponse({
          settings: {
            name: 'خانه سینادیا',
            phone: '۰۹۱۵۸۵۸۵۴۴۳',
            phone_href: 'tel:+989158585443',
            address: 'مشهد، نشانی زنده',
            hours: '۹ تا ۲۳:۱۵',
            instagram: 'sinadia_artgallery',
            instagram_url: 'https://www.instagram.com/sinadia_artgallery/',
          },
          editorial_blocks: {
            'gallery-story': { title: 'روایت گالری', text: 'داستان زنده گالری' },
          },
        });
      }
      if (url.endsWith('/public/gallery/')) {
        return jsonResponse({
          collections: [
            {
              id: 'women-rings',
              category: 'rings',
              audience: 'women',
              name: 'انگشتر',
              title: 'انگشترهای سینادیا',
              description: '',
              image: '/assets/jewelry/rings-wood.webp',
              alt: 'انگشتر',
              width: 800,
              height: 635,
              position: '50% 58%',
              sort_order: 0,
            },
          ],
        });
      }
      if (url.endsWith('/public/menu/')) {
        return jsonResponse({ currency: 'toman', categories: [], items: [], favorites: { coffee: [], cold: [], tea: [] } });
      }
      return jsonResponse({ timezone: 'Asia/Tehran', categories: [], events: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/shop.html'] },
          createElement(CatalogProvider, { apiBaseUrl: '/api/v1' }, createElement(ShopPage)),
        ),
      );
    });

    expect(container.querySelectorAll('a[href=""]')).toHaveLength(0);
    expect(container.querySelectorAll('[role="alert"]').length).toBeGreaterThanOrEqual(1);

    const retryBtn = container.querySelector<HTMLButtonElement>('[role="alert"] button')!;
    await act(async () => {
      retryBtn.click();
    });

    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    expect(container.querySelector('a[href="tel:+989158585443"]')).not.toBeNull();
    expect(container.querySelector('a[href="https://www.instagram.com/sinadia_artgallery/"]')).not.toBeNull();
  });

  it('handles Reservation /site/ error, retry, and async ?event= deep-link preselection', async () => {
    let siteAttempts = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/public/site/')) {
        siteAttempts += 1;
        if (siteAttempts === 1) return jsonResponse({ detail: 'site error' }, 503);
        return jsonResponse({
          settings: {
            name: 'خانه سینادیا',
            phone: '۰۹۱۵۸۵۸۵۴۴۳',
            phone_href: 'tel:+989158585443',
            address: 'مشهد',
            hours: '۹ تا ۲۳:۱۵',
            instagram: 'sinadia_artgallery',
            instagram_url: 'https://www.instagram.com/sinadia_artgallery/',
          },
          editorial_blocks: {
            'reservation-help': { title: 'راهنما', text: 'متن زنده راهنمای رزرو' },
          },
        });
      }
      if (url.endsWith('/public/events/')) {
        return jsonResponse({
          timezone: 'Asia/Tehran',
          categories: [{ id: 'music', name: 'رویدادهای موسیقی', position: 0 }],
          events: [
            {
              id: 'confirmed-music-night',
              series_id: 'confirmed-music-night',
              category: 'music',
              title: 'شب موسیقی تاییدشده',
              description: 'توضیح',
              date_label: '۲۵ آذر · جمعه',
              time: '۲۰:۰۰',
              image: '/assets/cafe/images/event-music-opt-320.webp',
              alt: 'موسیقی',
            },
          ],
        });
      }
      if (url.endsWith('/public/menu/')) {
        return jsonResponse({ currency: 'toman', categories: [], items: [], favorites: { coffee: [], cold: [], tea: [] } });
      }
      return jsonResponse({ collections: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/index.html?event=confirmed-music-night#reserve'] },
          createElement(CatalogProvider, { apiBaseUrl: '/api/v1' }, createElement(Reservation)),
        ),
      );
    });

    // Deep-linked event preselected after async API load; /site/ error shows retry without empty phone link.
    expect(container.querySelector<HTMLSelectElement>('[name="event"]')?.value).toBe('confirmed-music-night');
    expect(container.querySelector('#reserve [role="alert"]')).not.toBeNull();
    expect(container.querySelector('a[href="tel:+989158585443"]')).toBeNull();

    const retryBtn = container.querySelector<HTMLButtonElement>('#reserve [role="alert"] button')!;
    await act(async () => {
      retryBtn.click();
    });

    expect(container.querySelector('#reserve [role="alert"]')).toBeNull();
    expect(container.querySelector('a[href="tel:+989158585443"]')).not.toBeNull();
    expect(container.querySelector('#reservation-help')?.textContent).toBe('متن زنده راهنمای رزرو');
  });

  it('renders HomePage in Mode B with API menu favorites, confirmed events, and editorial blocks', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.stubGlobal('IntersectionObserver', vi.fn(() => ({ observe: vi.fn(), disconnect: vi.fn() })));
    vi.stubGlobal('ResizeObserver', vi.fn(() => ({ observe: vi.fn(), disconnect: vi.fn() })));
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/public/menu/')) {
        return jsonResponse({
          currency: 'toman',
          categories: [{ id: 'coffee', name: 'اسپرسو', position: 0 }],
          items: [
            {
              id: 'coffee-0',
              name: 'اسپرسوی زنده',
              category: 'coffee',
              description: '',
              price_toman: 190000,
              image: '/assets/images/menu/hot-coffee/espresso-opt-320.webp',
              is_available: true,
              position: 0,
            },
          ],
          favorites: { coffee: ['coffee-0'], cold: [], tea: [] },
        });
      }
      if (url.endsWith('/public/events/')) {
        return jsonResponse({
          timezone: 'Asia/Tehran',
          categories: [{ id: 'arts', name: 'رویدادهای هنری', position: 0 }],
          events: [
            {
              id: 'live-art-night',
              series_id: 'live-art-night',
              category: 'arts',
              title: 'عصر هنر زنده',
              description: 'توضیح زنده',
              date_label: '۲۵ آذر · جمعه',
              time: '۱۸:۰۰',
              image: '/assets/cafe/images/event-painting-opt-320.webp',
              alt: 'هنر',
            },
          ],
        });
      }
      if (url.endsWith('/public/site/')) {
        return jsonResponse({
          settings: {
            name: 'خانه سینادیا',
            phone: '۰۹۱۵۸۵۸۵۴۴۳',
            phone_href: 'tel:+989158585443',
            address: 'مشهد',
            hours: '۹ تا ۲۳:۱۵',
            instagram: 'sinadia_artgallery',
            instagram_url: 'https://www.instagram.com/sinadia_artgallery/',
          },
          editorial_blocks: {
            'home-message': { title: 'پیام', text: 'تیتر زنده خانه' },
            'home-story': { title: 'داستان', text: 'روایت زنده خانه' },
          },
        });
      }
      return jsonResponse({ collections: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/index.html#menu'] },
          createElement(CatalogProvider, { apiBaseUrl: '/api/v1' }, createElement(HomePage)),
        ),
      );
    });

    expect(container.querySelector('#featured-panel .menu-row h3')?.textContent).toBe('اسپرسوی زنده');
    expect(container.querySelector('#featured-panel .menu-row bdi')?.textContent).toBe('۱۹۰');
    expect(container.querySelector('#events .event-card h3')?.textContent).toBe('عصر هنر زنده');
    expect(container.querySelector('#story h2')?.textContent).toBe('تیتر زنده خانه');
  });

  it('preserves identical EventsPage category tab ordering in Mode A and Mode B (FE-04)', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/public/events/')) {
        return jsonResponse({
          timezone: 'Asia/Tehran',
          categories: [
            { id: 'arts', name: 'رویدادهای هنری', position: 0 },
            { id: 'music', name: 'رویدادهای موسیقی', position: 1 },
            { id: 'kids', name: 'خانه کودک', position: 2 },
          ],
          events: [],
        });
      }
      if (url.endsWith('/public/menu/')) {
        return jsonResponse({ currency: 'toman', categories: [], items: [], favorites: { coffee: [], cold: [], tea: [] } });
      }
      if (url.endsWith('/public/gallery/')) {
        return jsonResponse({ collections: [] });
      }
      return jsonResponse({ settings: null, editorial_blocks: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/events.html'] },
          createElement(CatalogProvider, { apiBaseUrl: null }, createElement(EventsPage)),
        ),
      );
    });
    const modeAOrder = [...container.querySelectorAll('[role="tab"]')].map((el) => el.getAttribute('aria-controls'));

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/events.html'] },
          createElement(CatalogProvider, { apiBaseUrl: '/api/v1' }, createElement(EventsPage)),
        ),
      );
    });
    const modeBOrder = [...container.querySelectorAll('[role="tab"]')].map((el) => el.getAttribute('aria-controls'));

    expect(modeAOrder).toEqual(['all', 'kids', 'arts', 'music']);
    expect(modeBOrder).toEqual(modeAOrder);
  });

  it('scrolls to hash target after async Mode B menu data resolves (RouteScroll)', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/public/menu/')) {
        return jsonResponse({
          currency: 'toman',
          categories: [{ id: 'coffee', name: 'اسپرسو', position: 0 }],
          items: [
            {
              id: 'coffee-async-target',
              name: 'لاته',
              category: 'coffee',
              description: '',
              price_toman: 255000,
              image: '/assets/images/menu/hot-coffee/latte-opt-320.webp',
              is_available: true,
              position: 0,
            },
          ],
          favorites: { coffee: [], cold: [], tea: [] },
        });
      }
      if (url.endsWith('/public/events/')) return jsonResponse({ timezone: 'Asia/Tehran', categories: [], events: [] });
      if (url.endsWith('/public/gallery/')) return jsonResponse({ collections: [] });
      return jsonResponse({ settings: null, editorial_blocks: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      await act(async () => {
        root.render(
          createElement(
            MemoryRouter,
            { initialEntries: ['/menu.html#coffee-async-target'] },
            createElement(
              CatalogProvider,
              { apiBaseUrl: '/api/v1' },
              createElement(RouteScroll),
              createElement(MenuPage),
            ),
          ),
        );
      });
      while (frames.length) {
        const batch = frames.splice(0, frames.length);
        batch.forEach((cb) => cb(0));
      }
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });
});
