import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const devProxyTarget = process.env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:8000';

export default defineConfig({
  base: '/cafe-menu-events/admin/',
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: devProxyTarget,
        changeOrigin: false,
      },
      '/media': {
        target: devProxyTarget,
        changeOrigin: false,
      },
    },
  },
  build: { target: 'es2022' },
});
