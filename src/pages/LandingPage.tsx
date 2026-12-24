import { Link } from 'react-router-dom';
import { routes } from '../app/routes';
import { assetUrl } from '../lib/assets';
import { useCatalog } from '../lib/catalog';

interface PortalItem {
  id: 'home' | 'menu' | 'shop' | 'events';
  title: string;
  to: string;
}

const PORTALS: PortalItem[] = [
  { id: 'home', title: 'صفحه اصلی', to: routes.home },
  { id: 'menu', title: 'منوی خانه', to: routes.menu },
  { id: 'shop', title: 'گالری زیورآلات', to: routes.shop },
  { id: 'events', title: 'رویدادها', to: routes.events },
];

export function LandingPage() {
  const { site } = useCatalog();
  const settings = site.data?.settings;
  const address = settings?.address || 'مشهد، احمدآباد، پاستور ۹، پلاک ۴';
  const phone = settings?.phone || '۰۹۱۵۸۵۸۵۴۴۳';
  const phoneHref = settings?.phoneHref || 'tel:+989158585443';
  const instagramUrl = settings?.instagramUrl || '';

  return (
    <div className="landing-page" id="top">
      <img
        className="landing-bg-image"
        src={assetUrl('/assets/cafe/images/landing-coffee-bg.webp')}
        alt=""
        aria-hidden="true"
        width="1344"
        height="756"
        fetchPriority="high"
        decoding="sync"
      />
      <div className="landing-bg-scrim" aria-hidden="true" />

      <div className="landing-frame">
        <main id="main" className="landing-main" aria-labelledby="landing-title">
          <header className="landing-masthead">
            <h1 id="landing-title" className="landing-title">
              خانه سینادیا، سینا و نادیا
            </h1>
            <p className="landing-lead">
              کافه، فرهنگ، رویدادها و گالری زیورآلات در مشهد
            </p>
            <div className="landing-rule" aria-hidden="true" />
          </header>

          <nav className="landing-portals" aria-label="ورود به بخش‌های خانه سینادیا">
            {PORTALS.map((portal) => (
              <Link
                key={portal.id}
                to={portal.to}
                className="landing-portal-card"
                data-portal={portal.id}
              >
                <span className="landing-portal-title">{portal.title}</span>
              </Link>
            ))}
          </nav>
        </main>

        <footer className="landing-colophon" aria-label="اطلاعات تماس خانه سینادیا">
          <address className="landing-address">{address}</address>
          <div className="landing-contact">
            <a href={phoneHref}>
              <bdi>{phone}</bdi>
            </a>
            {instagramUrl && (
              <a href={instagramUrl} target="_blank" rel="noreferrer">
                اینستاگرام گالری ↗
              </a>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
