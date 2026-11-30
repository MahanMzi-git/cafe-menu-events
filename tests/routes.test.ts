import { describe, expect, it } from 'vitest';
import { basenameFromBaseUrl, legacyRoutePaths, routes } from '../src/app/routes';

describe('static route compatibility', () => {
  it('keeps the four primary HTML routes and the events alias', () => {
    expect(legacyRoutePaths).toEqual(['/index.html', '/menu.html', '/events.html', '/events-curves.html', '/shop.html']);
    expect(routes.eventsAlias).toBe('/events-curves.html');
  });

  it('uses root routing locally and the Pages project path when deployed', () => {
    expect(basenameFromBaseUrl('/')).toBeUndefined();
    expect(basenameFromBaseUrl('/cafe-menu-events/')).toBe('/cafe-menu-events');
  });
});
