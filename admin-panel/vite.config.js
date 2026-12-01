import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/cafe-menu-events/admin/',
  plugins: [react()],
  build: { target: 'es2022' },
});
