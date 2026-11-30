import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteScroll } from '../src/components/RouteScroll';
import { MenuPage } from '../src/pages/MenuPage';

describe('static page navigation scroll compatibility', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let frames: Map<number, FrameRequestCallback>;
  let sequence: number;
  const scrollTo = vi.fn();

  function flushFrames() {
    for (let pass = 0; pass < 2; pass++) {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback(0));
    }
  }

  beforeEach(() => {
    frames = new Map();
    sequence = 0;
    scrollTo.mockClear();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.set(++sequence, callback);
      return sequence;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('scrollTo', scrollTo);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function mount(url: string) {
    window.history.replaceState(null, '', url);
    act(() => root.render(createElement(BrowserRouter, null, createElement(RouteScroll))));
  }

  it('starts a new page at the top instead of retaining the previous page position', () => {
    mount('/menu.html');
    flushFrames();
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' });
    expect(document.title).toBe('منو | خانه سینادیا');
  });

  it('finds a decoded hash after destination content renders', () => {
    mount('/shop.html?audience=men#%DA%AF%D8%A7%D9%84%D8%B1%DB%8C');
    const target = document.createElement('section');
    target.id = 'گالری';
    target.scrollIntoView = vi.fn();
    container.append(target);
    flushFrames();
    expect(target.scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('cancels a pending destination scroll when unmounted', () => {
    mount('/events.html#music');
    act(() => root.unmount());
    root = createRoot(container);
    flushFrames();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('reveals a menu search destination excluded by the current category filter', async () => {
    const scrollIntoView = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    window.history.replaceState(null, '', '/menu.html');
    try {
      await act(async () => root.render(createElement(BrowserRouter, null,
        createElement(RouteScroll), createElement(MenuPage),
        createElement(Link, { to: '/menu.html#tea-5' }, 'Search destination'))));
      flushFrames();
      act(() => [...container.querySelectorAll('button')].find((button) => button.textContent === 'اسپرسو')!.click());
      expect(container.querySelector('#tea-5')).toBeNull();
      await act(async () => (container.querySelector('a[href="/menu.html#tea-5"]') as HTMLAnchorElement).click());
      flushFrames();
      expect(container.querySelector('#tea-5')?.textContent).toContain('چای مراکشی');
      expect(container.querySelectorAll('[data-menu-item]')).toHaveLength(54);
      expect(scrollIntoView.mock.instances.at(-1)).toBe(container.querySelector('#tea-5'));
    } finally {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });
});
