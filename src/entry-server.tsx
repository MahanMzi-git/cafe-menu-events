import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { App } from './App';
import { RouteSeo } from './components/RouteSeo';
import { basenameFromBaseUrl } from './app/routes';
import { CatalogProvider } from './lib/catalog';

export function renderRoute(url: string, baseUrl = '/'): string {
  const basename = basenameFromBaseUrl(baseUrl);
  const normalizedUrl =
    basename && !url.startsWith(basename)
      ? `${basename}${url.startsWith('/') ? url : `/${url}`}`
      : url;

  return renderToString(
    <StrictMode>
      <StaticRouter location={normalizedUrl} basename={basename}>
        <CatalogProvider apiBaseUrl={null}>
          <RouteSeo />
          <App />
        </CatalogProvider>
      </StaticRouter>
    </StrictMode>
  );
}
