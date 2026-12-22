export interface PageSeoMeta {
  title: string;
  description: string;
  canonicalPath: string;
  ogType: 'website' | 'article';
  ogImage: string;
  announceLabel: string;
}

export const SITE_NAME = 'خانه سینادیا';
export const CANONICAL_ORIGIN = 'https://sinadia.ir';
export const DEFAULT_OG_IMAGE = 'assets/cafe/images/sinadia-logo-blue.png';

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
