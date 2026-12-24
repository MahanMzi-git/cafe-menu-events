import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { legacyPages } from './build/legacy-pages';
import { prerenderPublicPages } from './build/prerender';

const devProxyTarget = process.env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:8000';

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss(), legacyPages(), prerenderPublicPages()],
  server: {
    proxy: {
      '/api': {
        target: devProxyTarget,
        changeOrigin: false
      },
      '/media': {
        target: devProxyTarget,
        changeOrigin: false
      }
    }
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        landing: 'index.html',
        home: 'home.html',
        menu: 'menu.html',
        events: 'events.html',
        eventsCurves: 'events-curves.html',
        shop: 'shop.html'
      },
      output: {
        manualChunks(id) {
          if (
            id.includes('node_modules/react/') ||
            id.includes('node_modules/react-dom/') ||
            id.includes('node_modules/react-router') ||
            id.includes('node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
        }
      }
    }
  }
});
