import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventsPage } from '../src/pages/EventsPage';
import { HomePage } from '../src/pages/HomePage';
import type { CafeEvent } from '../src/types/domain';

describe('events visual parity, D04 hiding, and category navigation', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })));
    vi.stubGlobal('IntersectionObserver', vi.fn(() => ({
      observe: vi.fn(),
      disconnect: vi.fn(),
    })));
    vi.stubGlobal('ResizeObserver', vi.fn(() => ({
      observe: vi.fn(),
      disconnect: vi.fn(),
    })));
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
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

  function mount(url = '/events.html', eventList?: CafeEvent[]) {
    act(() => root.render(createElement(
      MemoryRouter,
      { initialEntries: [url] },
      createElement(EventsPage, eventList ? { eventList } : null),
    )));
  }

  it('preserves the curved hero and category tabs while hiding the four unconfirmed legacy programs publicly', () => {
    mount();
    expect(container.querySelector('.events-curves-hero #events-hero-wave')).not.toBeNull();
    expect(container.querySelectorAll('.event-panel')).toHaveLength(4);
    expect(container.querySelectorAll('.event-card')).toHaveLength(0);
    for (const id of ['program-reading', 'program-painting', 'program-music', 'program-kids']) {
      expect(container.querySelector(`#${id}`)).toBeNull();
    }
    expect(container.querySelector('#all .events-empty')?.textContent).toContain('رویداد زمان‌بندی‌شده‌ای');

    act(() => [...container.querySelectorAll<HTMLButtonElement>('[role=tab]')]
      .find((tab) => tab.textContent === 'رویدادهای هنری')!.click());
    expect(container.querySelector('#arts')?.hasAttribute('hidden')).toBe(false);
    expect(container.querySelector('#all')?.hasAttribute('hidden')).toBe(true);

    // Public header search also excludes hidden legacy events while keeping menu search working.
    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="جست‌وجو در سایت"]')!.click());
    const searchInput = container.querySelector<HTMLInputElement>('#site-search')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setter.call(searchInput, 'موسیقی سنتی');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('.search-panel')?.textContent).toContain('نتیجه‌ای پیدا نشد');

    act(() => root.render(createElement(MemoryRouter, { initialEntries: ['/'] }, createElement(HomePage))));
    expect(container.querySelectorAll('#events .event-card')).toHaveLength(0);
    expect(container.querySelector('#events .events-empty')?.textContent).toContain('رویداد زمان‌بندی‌شده‌ای');
  });

  it('keeps other eligible scheduled events visible across home, search, and events tabs while legacy events stay hidden', () => {
    const eligible: CafeEvent[] = [{
      id: 'confirmed-music-night',
      category: 'music',
      title: 'شب موسیقی تاییدشده',
      description: 'برنامهٔ دارای تاریخ قطعی برای نمایش عمومی.',
      dateLabel: '۲۵ آذر ۱۴۰۵ · جمعه',
      time: '۲۰:۰۰',
      image: '/assets/cafe/images/event-music-opt-320.webp',
      alt: 'تصویر شب موسیقی',
    }];

    mount('/events-curves.html#music', eligible);
    expect(container.querySelectorAll('.event-panel:not([hidden]) .event-card')).toHaveLength(1);
    expect(container.querySelector('#music #confirmed-music-night')?.textContent).toContain('شب موسیقی تاییدشده');
    expect(container.querySelector('#music #confirmed-music-night a')?.getAttribute('href')).toBe('/index.html?event=confirmed-music-night#reserve');
    expect(container.querySelector('#program-music')).toBeNull();

    act(() => container.querySelector<HTMLButtonElement>('button[aria-label="جست‌وجو در سایت"]')!.click());
    const searchInput = container.querySelector<HTMLInputElement>('#site-search')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setter.call(searchInput, 'شب موسیقی تاییدشده');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(container.querySelector('.search-panel')?.textContent).toContain('شب موسیقی تاییدشده');
    expect(container.querySelector('.search-panel')?.textContent).not.toContain('موسیقی سنتی');

    act(() => root.render(createElement(MemoryRouter, { initialEntries: ['/'] }, createElement(HomePage, { eventList: eligible }))));
    expect(container.querySelectorAll('#events .event-card')).toHaveLength(1);
    expect(container.querySelector('#events')?.textContent).toContain('شب موسیقی تاییدشده');
    expect(container.querySelector('#events')?.textContent).not.toContain('نمایشنامه خوانی');
  });
});
