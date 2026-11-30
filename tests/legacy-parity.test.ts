import { describe, expect, it } from 'vitest';
import legacyHome from '../cafe-menu-events-main/index.html?raw';
import legacyMenu from '../cafe-menu-events-main/menu.html?raw';
import { featuredMenu, menuItems } from '../src/content/menu';
import { nestedLegacyRoutes } from '../src/app/routes';
import { legacyRedirectPage } from '../build/legacy-pages';

describe('retained source parity', () => {
  it('retains every original favorite ingredient description', () => {
    const source = new DOMParser().parseFromString(legacyHome, 'text/html');
    let descriptions = 0;
    for (const row of source.querySelectorAll('.popular-row')) {
      const name = row.querySelector('dt')?.childNodes[0]?.textContent?.trim();
      const item = featuredMenu.find((item) => item.name === name);
      expect(item, name).toBeDefined();
      const description = row.querySelector('small')?.textContent;
      if (description) {
        descriptions++;
        expect(item?.description, name).toBe(description);
      }
    }
    expect(descriptions).toBe(13);
  });

  it('retains all original full-menu names and prices', () => {
    const source = new DOMParser().parseFromString(legacyMenu, 'text/html');
    const rows = source.querySelectorAll('[data-menu-item]');
    expect(rows).toHaveLength(54);
    for (const row of rows) {
      const name = row.getAttribute('data-name') || '';
      const item = menuItems.find((item) => item.name === name);
      expect(item, name).toBeDefined();
      expect(row.textContent?.replace(/\s+/g, ' '), name).toContain(item!.price);
    }
  });

  it('preserves nested entry paths, query strings and fragments at both deployment bases', () => {
    for (const base of ['/', '/cafe-menu-events/']) {
      for (const [oldPath, target] of Object.entries(nestedLegacyRoutes)) {
        const html = legacyRedirectPage(target);
        const script = new DOMParser().parseFromString(html, 'text/html').querySelector('script')!.textContent!;
        let destination = '';
        const location = { href: `https://example.test${base}${oldPath}?event=program-music#reserve`, search: '?event=program-music', hash: '#reserve', replace: (url: string) => { destination = url; } };
        new Function('location', script)(location);
        expect(destination).toBe(`https://example.test${base}${target}?event=program-music#reserve`);
      }
    }
  });
});
