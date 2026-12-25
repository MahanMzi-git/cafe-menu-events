import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HomePage } from '../src/pages/HomePage';
import { SiteHeader } from '../src/components/SiteChrome';

describe('Phase 1 Home first-visit experience & predictable header scroll', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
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

  it('renders Home hero video, poetry overlay, accessible H1, Sinadia intro, jewelry preview, and deferred story video without redundant hero-details', () => {
    act(() => root.render(createElement(MemoryRouter, { initialEntries: ['/home.html#hero'] }, createElement(HomePage))));
    const h1 = container.querySelector('h1');
    expect(h1?.textContent).toContain('خانه سینادیا');
    expect(container.querySelector('.hero-details')).toBeNull();
    expect(container.querySelector('.hero-opening')?.textContent).toContain('عشق بود کان هنر');
    expect(container.querySelector('.home-page .hero video')).not.toBeNull();
    expect(container.querySelector('.home-intro')?.textContent).toContain('مشهد، احمدآباد، پاستور ۹، پلاک ۴');
    const jewelryLinks = container.querySelectorAll('.home-jewelry-item');
    expect(jewelryLinks.length).toBe(3);
    expect(container.querySelector('.home-jewelry-footer a')?.getAttribute('href')).toBe('/shop.html');
    const storyVideo = container.querySelector<HTMLVideoElement>('.story-media video');
    expect(storyVideo?.getAttribute('preload')).toBe('none');
  });

  it('does not auto-open desktop navigation when scrolling upward', () => {
    let rafCb: FrameRequestCallback | null = null;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { rafCb = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    Object.defineProperty(window, 'scrollY', { configurable: true, writable: true, value: 400 });

    act(() => root.render(createElement(MemoryRouter, { initialEntries: ['/menu.html'] }, createElement(SiteHeader, { active: 'menu' }))));
    const nav = container.querySelector<HTMLElement>('nav.main-nav')!;
    expect(nav.classList.contains('is-open')).toBe(false);

    // Simulate scrolling upward 60px
    (window as unknown as { scrollY: number }).scrollY = 340;
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      rafCb?.(0);
    });
    expect(nav.classList.contains('is-open')).toBe(false);
  });

  it('does not render unverified opening hours in the public footer and keeps footer links clean', () => {
    act(() => root.render(createElement(MemoryRouter, { initialEntries: ['/index.html#hero'] }, createElement(HomePage))));
    const footer = container.querySelector('footer.site-footer')!;
    expect(footer.textContent).toContain('مشهد، احمدآباد، پاستور ۹، پلاک ۴');
    expect(footer.textContent).not.toContain('ساعت کاری');
    expect(footer.textContent).not.toContain('۲۳:۱۵');
    expect(footer.querySelectorAll('nav.site-footer-nav a').length).toBe(4);
  });
});
