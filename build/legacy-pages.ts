import type { Plugin } from 'vite';
import { nestedLegacyRoutes } from '../src/app/routes';

export function legacyRedirectPage(target: string): string {
  const relative = `../${target}`;
  const canonicalPath = target === 'index.html' ? '' : target;
  const canonicalUrl = `https://sinadia.ir/${canonicalPath}`;
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, follow"><link rel="canonical" href="${canonicalUrl}"><title>خانه سینادیا</title></head><body><p><a href="${relative}">رفتن به صفحهٔ خانه سینادیا</a></p><script>const destination=new URL(${JSON.stringify(relative)},location.href);destination.search=location.search;destination.hash=location.hash;location.replace(destination.href);</script></body></html>`;
}

/** Keep previously shared nested static URLs usable on Pages and in development. */
export function legacyPages(): Plugin {
  return {
    name: 'cinadia-legacy-pages',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url || '/', 'http://localhost').pathname;
        const base = server.config.base;
        const key = pathname.startsWith(base) ? pathname.slice(base.length) : '';
        const target = nestedLegacyRoutes[key as keyof typeof nestedLegacyRoutes];
        if (!target) return next();
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end(legacyRedirectPage(target));
      });
    },
    generateBundle() {
      for (const [fileName, target] of Object.entries(nestedLegacyRoutes)) {
        this.emitFile({ type: 'asset', fileName, source: legacyRedirectPage(target) });
      }
    }
  };
}
