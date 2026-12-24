export const routes = {
  landing: "/",
  landingAlias: "/index.html",
  home: "/home.html",
  menu: "/menu.html",
  events: "/events.html",
  eventsAlias: "/events-curves.html",
  shop: "/shop.html"
} as const;

export const legacyRoutePaths = [
  routes.landingAlias,
  routes.home,
  routes.menu,
  routes.events,
  routes.eventsAlias,
  routes.shop
] as const;

export const nestedLegacyRoutes = {
  'cafe-menu-events-main/index.html': 'index.html',
  'cafe-menu-events-main/menu.html': 'menu.html',
  'cafe-menu-events-main/events.html': 'events.html'
} as const;

export function basenameFromBaseUrl(baseUrl: string): string | undefined {
  if (baseUrl === "/") return undefined;
  return baseUrl.replace(/\/$/, "");
}
