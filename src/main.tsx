import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { HomePage } from './pages/HomePage';
import { MenuPage } from './pages/MenuPage';
import { EventsPage } from './pages/EventsPage';
import { ShopPage } from './pages/ShopPage';
import { RouteScroll } from './components/RouteScroll';
import { RouteSeo } from './components/RouteSeo';
import { basenameFromBaseUrl, routes } from './app/routes';
import { CatalogProvider } from './lib/catalog';
import './styles.css';
import './styles/restoration.css';
function App() {
  return (
    <Routes>
      <Route path={routes.home} element={<HomePage />} />
      <Route path={routes.menu} element={<MenuPage />} />
      <Route path={routes.events} element={<EventsPage />} />
      <Route path={routes.eventsAlias} element={<EventsPage />} />
      <Route path={routes.shop} element={<ShopPage />} />
      <Route path="*" element={<HomePage />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basenameFromBaseUrl(import.meta.env.BASE_URL)}>
      <CatalogProvider>
        <RouteScroll />
        <RouteSeo />
        <App />
      </CatalogProvider>
    </BrowserRouter>
  </StrictMode>
);
