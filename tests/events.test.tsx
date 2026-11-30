import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventsPage } from '../src/pages/EventsPage';

describe('events visual parity and category navigation', () => {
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
    vi.unstubAllGlobals();
  });

  function mount(url = '/events.html') {
    act(() => root.render(createElement(MemoryRouter, { initialEntries: [url] }, createElement(EventsPage))));
  }

  it('renders the curved hero, all four programs, and the three category panels', () => {
    mount();
    expect(container.querySelector('.events-curves-hero #events-hero-wave')).not.toBeNull();
    expect(container.querySelectorAll('.event-panel:not([hidden]) .event-card')).toHaveLength(4);
    expect(container.querySelectorAll('.event-panel')).toHaveLength(4); // all plus three categories
    expect(container.querySelectorAll('.event-card img[alt=""]')).toHaveLength(0);

    act(() => [...container.querySelectorAll<HTMLButtonElement>('[role=tab]')]
      .find((tab) => tab.textContent === 'رویدادهای هنری')!.click());
    expect(container.querySelector('#arts')?.hasAttribute('hidden')).toBe(false);
    expect(container.querySelectorAll('#arts .event-card')).toHaveLength(2);
    expect(container.querySelector('#all')?.hasAttribute('hidden')).toBe(true);
  });

  it('opens the requested hash panel and keeps reservation links on stable event IDs', () => {
    mount('/events-curves.html#music');
    expect(container.querySelectorAll('.event-panel:not([hidden]) .event-card')).toHaveLength(1);
    expect(container.querySelector('#program-music')?.textContent).toContain('موسیقی سنتی');
    expect(container.querySelector('#music')?.hasAttribute('hidden')).toBe(false);
    expect(container.querySelector('#program-music a')?.getAttribute('href')).toBe('/index.html?event=program-music#reserve');
  });
});
