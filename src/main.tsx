import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { RouteScroll } from './components/RouteScroll';
import { RouteSeo } from './components/RouteSeo';
import { basenameFromBaseUrl } from './app/routes';
import { CatalogProvider } from './lib/catalog';
import './styles.css';
import './styles/restoration.css';
import './styles/public-design-system.css';

const rootElement = document.getElementById('root')!;
const app = (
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

if (rootElement.hasChildNodes()) {
  hydrateRoot(rootElement, app);
} else {
  createRoot(rootElement).render(app);
}
