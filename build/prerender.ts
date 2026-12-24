import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer, type Plugin, type ResolvedConfig } from 'vite';

const PRERENDER_ROUTES: Array<{ file: string; url: string }> = [
  { file: 'index.html', url: '/' },
  { file: 'home.html', url: '/home.html' },
  { file: 'menu.html', url: '/menu.html' },
  { file: 'events.html', url: '/events.html' },
  { file: 'shop.html', url: '/shop.html' },
];

/**
 * Standard React 19 SSG prerenderer using react-dom/server (renderToString) + StaticRouter.
 * Runs at build time inside closeBundle() so every indexable public HTML file ships complete
 * Persian semantic content in the initial HTTP response while preserving full React hydration.
 */
export function prerenderPublicPages(): Plugin {
  let resolvedConfig: ResolvedConfig | null = null;

  return {
    name: 'sinadia-react-ssg-prerender',
    apply: 'build',
    configResolved(config) {
      resolvedConfig = config;
    },
    async closeBundle() {
      if (!resolvedConfig || resolvedConfig.build.ssr) return;

      const outDir = path.resolve(resolvedConfig.root, resolvedConfig.build.outDir);
      const base = resolvedConfig.base || '/';

      const ssrServer = await createServer({
        root: resolvedConfig.root,
        base,
        configFile: false,
        plugins: [],
        server: { middlewareMode: true, hmr: false, ws: false },
        appType: 'custom',
        logLevel: 'error',
        optimizeDeps: { noDiscovery: true },
      });

      try {
        const mod = (await ssrServer.ssrLoadModule('/src/entry-server.tsx')) as {
          renderRoute: (url: string, baseUrl?: string) => string;
        };

        for (const route of PRERENDER_ROUTES) {
          const htmlPath = path.join(outDir, route.file);
          let html: string;
          try {
            html = await readFile(htmlPath, 'utf8');
          } catch {
            continue;
          }
          if (!html.includes('<div id="root"></div>')) continue;
          const rendered = mod.renderRoute(route.url, base);
          const updated = html.replace('<div id="root"></div>', `<div id="root">${rendered}</div>`);
          await writeFile(htmlPath, updated, 'utf8');
        }
      } finally {
        await ssrServer.close();
      }
    },
  };
}
