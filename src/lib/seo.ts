export interface PageSeoMeta {
  title: string;
  description: string;
  canonicalPath: string;
  ogType: 'website' | 'article';
  ogImage: string;
  announceLabel: string;
}

export const SITE_NAME = 'خانه سینادیا';
export const BUSINESS_NAME_FA = 'کافه سینادیا';
export const BUSINESS_NAME_EN = 'Sinadia Art Gallery';
export const BUSINESS_PHONE = '+989158585443';
export const BUSINESS_STREET_ADDRESS = 'مشهد، احمدآباد، پاستور ۹، پلاک ۴';
export const CANONICAL_ORIGIN = 'https://sinadia.ir';
export const DEFAULT_OG_IMAGE = 'assets/cafe/images/sinadia-logo-blue.png';

export const SCHEMA_IDS = {
  organization: `${CANONICAL_ORIGIN}/#organization`,
  cafe: `${CANONICAL_ORIGIN}/#cafe`,
  website: `${CANONICAL_ORIGIN}/#website`,
  menu: `${CANONICAL_ORIGIN}/menu.html#menu`,
  events: `${CANONICAL_ORIGIN}/events.html#events`,
  shop: `${CANONICAL_ORIGIN}/shop.html#store`,
} as const;

export const PAGE_SEO: Record<'home' | 'menu' | 'events' | 'shop', PageSeoMeta> = {
  home: {
    title: 'خانه سینادیا | کافه، رویدادهای فرهنگی و گالری زیورآلات',
    description:
      'خانه سینادیا؛ فضایی آرام و هنری برای نوشیدن قهوه تخصصی، شرکت در رویدادهای فرهنگی و هنری، و بازدید از گالری زیورآلات دست‌ساز.',
    canonicalPath: '',
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
    announceLabel: 'صفحه اصلی خانه سینادیا',
  },
  menu: {
    title: 'منوی کافه | خانه سینادیا',
    description:
      'مشاهده منوی کامل کافه خانه سینادیا شامل قهوه‌های تخصصی، نوشیدنی‌های گرم و سرد، دمنوش‌ها، شربت‌های سنتی و شیرینی‌های خانگی.',
    canonicalPath: 'menu.html',
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
    announceLabel: 'منوی کافه خانه سینادیا',
  },
  events: {
    title: 'رویدادها و برنامه‌های فرهنگی | خانه سینادیا',
    description:
      'تقویم رویدادهای فرهنگی، کارگاه‌های هنری، نمایشنامه‌خوانی، موسیقی و دورهمی‌های خانه سینادیا.',
    canonicalPath: 'events.html',
    ogType: 'website',
    ogImage: 'assets/cafe/images/events-hero-1920-opt-960.webp',
    announceLabel: 'رویدادهای خانه سینادیا',
  },
  shop: {
    title: 'گالری زیورآلات دست‌ساز | خانه سینادیا',
    description:
      'مجموعه‌های گالری زیورآلات زنانه و مردانه خانه سینادیا؛ طراحی‌های اصیل و دست‌ساز با هویت هنری.',
    canonicalPath: 'shop.html',
    ogType: 'website',
    ogImage: DEFAULT_OG_IMAGE,
    announceLabel: 'گالری زیورآلات خانه سینادیا',
  },
};

export function resolvePageSeoKey(pathname: string): keyof typeof PAGE_SEO {
  const lower = String(pathname || '').toLowerCase();
  if (lower.includes('menu')) return 'menu';
  if (lower.includes('events')) return 'events';
  if (lower.includes('shop')) return 'shop';
  return 'home';
}

export function resolveCanonicalUrl(canonicalPath: string, origin = CANONICAL_ORIGIN): string {
  const normalizedOrigin = (origin || CANONICAL_ORIGIN).replace(/\/+$/, '');
  const cleanPath = canonicalPath.replace(/^\/+/, '');
  if (!cleanPath || cleanPath === 'index.html') {
    return `${normalizedOrigin}/`;
  }
  return `${normalizedOrigin}/${cleanPath}`;
}

export function resolveAssetUrl(assetPath: string, origin = CANONICAL_ORIGIN): string {
  const normalizedOrigin = (origin || CANONICAL_ORIGIN).replace(/\/+$/, '');
  const cleanPath = assetPath.replace(/^\/+/, '');
  return `${normalizedOrigin}/${cleanPath}`;
}

export function buildJsonLdGraph(pageKey: keyof typeof PAGE_SEO): Record<string, unknown> {
  const meta = PAGE_SEO[pageKey];
  const pageUrl = resolveCanonicalUrl(meta.canonicalPath);
  const logoUrl = resolveAssetUrl(DEFAULT_OG_IMAGE);
  const ogImageUrl = resolveAssetUrl(meta.ogImage);

  const address = {
    '@type': 'PostalAddress',
    streetAddress: BUSINESS_STREET_ADDRESS,
    addressLocality: 'مشهد',
    addressCountry: 'IR',
  };

  const organizationNode = {
    '@type': 'Organization',
    '@id': SCHEMA_IDS.organization,
    name: BUSINESS_NAME_FA,
    alternateName: BUSINESS_NAME_EN,
    url: `${CANONICAL_ORIGIN}/`,
    logo: logoUrl,
    telephone: BUSINESS_PHONE,
    address,
  };

  const cafeNode = {
    '@type': 'CafeOrCoffeeShop',
    '@id': SCHEMA_IDS.cafe,
    name: BUSINESS_NAME_FA,
    alternateName: BUSINESS_NAME_EN,
    url: `${CANONICAL_ORIGIN}/`,
    image: logoUrl,
    logo: logoUrl,
    telephone: BUSINESS_PHONE,
    address,
    inLanguage: 'fa',
    hasMenu: { '@id': SCHEMA_IDS.menu },
    parentOrganization: { '@id': SCHEMA_IDS.organization },
    description: 'خانه‌ای برای نوشیدن، خواندن و شنیدن؛ کافه، رویدادهای فرهنگی و گالری زیورآلات.',
  };

  const websiteNode = {
    '@type': 'WebSite',
    '@id': SCHEMA_IDS.website,
    name: SITE_NAME,
    alternateName: BUSINESS_NAME_EN,
    url: `${CANONICAL_ORIGIN}/`,
    inLanguage: 'fa',
    publisher: { '@id': SCHEMA_IDS.organization },
  };

  const webPageNode: Record<string, unknown> = {
    '@type': 'WebPage',
    '@id': `${pageUrl}#webpage`,
    url: pageUrl,
    name: meta.title,
    description: meta.description,
    inLanguage: 'fa',
    isPartOf: { '@id': SCHEMA_IDS.website },
    about: { '@id': SCHEMA_IDS.cafe },
  };

  const graph: Record<string, unknown>[] = [organizationNode, cafeNode, websiteNode, webPageNode];

  if (pageKey === 'home') {
    webPageNode.mainEntity = { '@id': SCHEMA_IDS.cafe };
  } else if (pageKey === 'menu') {
    webPageNode.mainEntity = { '@id': SCHEMA_IDS.menu };
    graph.push({
      '@type': 'Menu',
      '@id': SCHEMA_IDS.menu,
      name: 'منوی کافه خانه سینادیا',
      url: pageUrl,
      inLanguage: 'fa',
      description: 'فهرست نوشیدنی‌های گرم و سرد بر پایه اسپرسو، چای، دمنوش و دسرهای خانگی خانه سینادیا.',
      mainEntityOfPage: { '@id': `${pageUrl}#webpage` },
    });
  } else if (pageKey === 'events') {
    webPageNode.mainEntity = { '@id': SCHEMA_IDS.events };
    graph.push({
      '@type': 'EventSeries',
      '@id': SCHEMA_IDS.events,
      name: 'رویدادهای فرهنگی و هنری خانه سینادیا',
      url: pageUrl,
      image: ogImageUrl,
      inLanguage: 'fa',
      description: 'مجموعه کارگاه‌های هنری، نمایشنامه‌خوانی، شب‌های موسیقی و دورهمی‌های فرهنگی در خانه سینادیا.',
      location: { '@id': SCHEMA_IDS.cafe },
      organizer: { '@id': SCHEMA_IDS.organization },
      mainEntityOfPage: { '@id': `${pageUrl}#webpage` },
    });
  } else if (pageKey === 'shop') {
    webPageNode.mainEntity = { '@id': SCHEMA_IDS.shop };
    graph.push({
      '@type': 'Store',
      '@id': SCHEMA_IDS.shop,
      name: 'گالری زیورآلات خانه سینادیا',
      url: pageUrl,
      image: logoUrl,
      inLanguage: 'fa',
      description: 'گالری زیورآلات دست‌ساز زنانه و مردانه در خانه سینادیا.',
      telephone: BUSINESS_PHONE,
      address,
      parentOrganization: { '@id': SCHEMA_IDS.organization },
      mainEntityOfPage: { '@id': `${pageUrl}#webpage` },
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
