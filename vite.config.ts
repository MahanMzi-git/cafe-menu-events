import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { legacyPages } from './build/legacy-pages';

const devProxyTarget = process.env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:8000';

export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss(), legacyPages()],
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
        home: 'index.html',
        menu: 'menu.html',
        events: 'events.html',
        eventsCurves: 'events-curves.html',
        shop: 'shop.html'
      }
    }
  }
});
