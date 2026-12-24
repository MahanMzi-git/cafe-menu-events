import { Link } from 'react-router-dom';
import { SiteHeader, Footer } from '../components/SiteChrome';
import { routes } from '../app/routes';

export function NotFoundPage() {
  return (
    <div className="not-found-page">
      <SiteHeader />
      <main id="main" className="not-found-main" aria-labelledby="not-found-title">
        <p className="not-found-code" aria-hidden="true">۴۰۴</p>
        <h1 id="not-found-title">صفحهٔ مورد نظر پیدا نشد</h1>
        <p className="not-found-lead">
          نشانی واردشده در خانه سینادیا وجود ندارد یا تغییر کرده است. می‌توانید از مسیرهای زیر ادامه دهید:
        </p>
        <nav className="not-found-actions" aria-label="مسیرهای اصلی خانه سینادیا">
          <Link className="not-found-primary" to={routes.landing}>بازگشت به صفحه ورود</Link>
          <Link to={routes.home}>صفحه اصلی</Link>
          <Link to={routes.menu}>منوی خانه</Link>
          <Link to={routes.shop}>گالری زیورآلات</Link>
          <Link to={routes.events}>رویدادها</Link>
        </nav>
      </main>
      <Footer />
    </div>
  );
}
