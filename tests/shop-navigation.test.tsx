import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShopPage } from '../src/pages/ShopPage';

describe('jewelry gallery navigation', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => root.render(createElement(MemoryRouter, { initialEntries: ['/shop.html'] }, createElement(ShopPage))));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  function toggle() {
    return container.querySelector<HTMLButtonElement>('.shop-menu-button')!;
  }

  function openMenu() {
    act(() => toggle().click());
  }

  it('provides the complete site navigation and closes with Escape, returning focus', () => {
    openMenu();
    const nav = container.querySelector<HTMLElement>('#shop-mobile-nav')!;
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect([...nav.querySelectorAll('a')].map((link) => link.textContent)).toEqual([
      'صفحه اصلی', 'منو', 'رویدادها', 'گالری زیورآلات', 'داستان ما', 'رزرو میز'
    ]);

    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());
  });

  it('closes when a pointer lands outside the gallery header', () => {
    openMenu();
    act(() => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('#shop-mobile-nav')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('returns focus to the menu control after following a mobile navigation link', () => {
    openMenu();
    const menuLink = [...container.querySelectorAll<HTMLAnchorElement>('#shop-mobile-nav a')]
      .find((link) => link.textContent === 'منو')!;
    act(() => menuLink.click());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());
  });
});
