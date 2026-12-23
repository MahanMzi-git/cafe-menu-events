import { Route, Routes, useLocation } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { MenuPage } from './pages/MenuPage';
import { EventsPage } from './pages/EventsPage';
import { ShopPage } from './pages/ShopPage';
import { routes } from './app/routes';

export function App() {
  const location = useLocation();
  return (
    <div key={location.pathname} className="sinadia-route-view">
      <Routes>
        <Route path={routes.home} element={<HomePage />} />
        <Route path={routes.menu} element={<MenuPage />} />
        <Route path={routes.events} element={<EventsPage />} />
        <Route path={routes.eventsAlias} element={<EventsPage />} />
        <Route path={routes.shop} element={<ShopPage />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
    </div>
  );
}
