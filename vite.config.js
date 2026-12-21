import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the built game works from any folder (GitHub Pages, Netlify, Home Screen).
  base: './',
  server: { host: true },
  build: {
    target: ['es2020', 'safari15'],
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 5000,
  },
  worker: {
    format: 'es',
  },
});
