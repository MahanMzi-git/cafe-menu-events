import { Route, Routes, useLocation } from 'react-router-dom';
import { LandingPage } from './pages/LandingPage';
import { HomePage } from './pages/HomePage';
import { MenuPage } from './pages/MenuPage';
import { EventsPage } from './pages/EventsPage';
import { ShopPage } from './pages/ShopPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { routes } from './app/routes';

export function App() {
  const location = useLocation();
  return (
    <div key={location.pathname} className="sinadia-route-view">
      <Routes>
        <Route path={routes.landing} element={<LandingPage />} />
        <Route path={routes.landingAlias} element={<LandingPage />} />
        <Route path={routes.home} element={<HomePage />} />
        <Route path={routes.menu} element={<MenuPage />} />
        <Route path={routes.events} element={<EventsPage />} />
        <Route path={routes.eventsAlias} element={<EventsPage />} />
        <Route path={routes.shop} element={<ShopPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </div>
  );
}
