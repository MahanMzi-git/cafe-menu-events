import { describe, expect, it } from 'vitest';
import { events, legacyUnconfirmedEventIds, publicEvents, resolveEvent, resolvePublicEvent } from '../src/content/events';
import { featuredMenu, getFeaturedMenu, menuCategories, menuItems } from '../src/content/menu';
import { jewelryAudiences } from '../src/content/jewelry';
import { filterMenuItems } from '../src/content/menu';

describe('migrated content parity', () => {
  it('preserves all 54 legacy menu items and prices across nine categories', () => {
    expect(menuItems).toHaveLength(54);
    expect(new Set(menuItems.map((item) => item.id)).size).toBe(54);
    expect(new Set(menuItems.map((item) => item.name)).size).toBe(54);
    expect(new Set(menuItems.map((item) => item.category))).toEqual(new Set(Object.keys(menuCategories)));
    expect(menuItems.reduce<Record<string, number>>((counts, item) => {
      counts[item.category] = (counts[item.category] || 0) + 1;
      return counts;
    }, {})).toEqual({ coffee: 12, hot: 8, cold: 9, shakes: 7, syrups: 4, tea: 6, herbal: 4, desserts: 2, kids: 2 });
    expect(menuItems.find((item) => item.name === 'آیس کارامل ماکیاتو')?.price).toBe('۲۹۵');
    expect(menuItems.find((item) => item.name === 'شربت راز ارغوانی')?.price).toBe('۲۴۰');
    expect(menuItems.find((item) => item.name === 'چای مراکشی')?.price).toBe('۲۲۰');
  });

  it('preserves the 14 homepage favorites and their three original tab groups', () => {
    expect(featuredMenu).toHaveLength(14);
    expect(new Set(featuredMenu.map((item) => item.id)).size).toBe(14);
    expect(getFeaturedMenu('coffee').map((item) => item.name)).toEqual(['آمریکانو', 'لاته', 'موکا', 'سینامون لاته']);
    expect(getFeaturedMenu('cold')).toHaveLength(5);
    expect(getFeaturedMenu('tea')).toHaveLength(5);
  });

  it('filters all and individual menu categories', () => {
    expect(filterMenuItems('all')).toHaveLength(54);
    expect(filterMenuItems('cold')).toHaveLength(9);
    expect(filterMenuItems('unknown')).toEqual([]);
  });

  it('preserves four legacy programs while hiding unconfirmed entries publicly per D03/D04', () => {
    expect(events).toHaveLength(4);
    expect(new Set(events.map((event) => event.category))).toEqual(new Set(['arts', 'music', 'kids']));
    expect(events.map((event) => event.id)).toEqual([
      'program-reading',
      'program-painting',
      'program-music',
      'program-kids',
    ]);
    expect(publicEvents).toEqual([]);
    for (const id of legacyUnconfirmedEventIds) {
      expect(publicEvents.some((event) => event.id === id)).toBe(false);
    }
  });

  it('retains administrative lookup via resolveEvent while excluding hidden legacy records from resolvePublicEvent', () => {
    for (const event of events) {
      expect(resolveEvent(event.id)).toBe(event);
      expect(resolveEvent(event.title)).toBe(event);
      expect(resolvePublicEvent(event.id)).toBeUndefined();
      expect(resolvePublicEvent(event.title)).toBeUndefined();
    }
    expect(resolveEvent('unknown-program')).toBeUndefined();
    expect(resolvePublicEvent('unknown-program')).toBeUndefined();
  });

  it('preserves the four women’s and three men’s jewelry categories', () => {
    expect(jewelryAudiences.women).toHaveLength(4);
    expect(jewelryAudiences.men).toHaveLength(3);
    expect([...jewelryAudiences.women, ...jewelryAudiences.men].every((category) => category.image && category.alt)).toBe(true);
  });
});
