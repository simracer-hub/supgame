// Build for the private claude.ai preview page: Three.js is loaded from the jsDelivr CDN
// through an import map, so the published bundle holds only the game's own code.
// npx vite build -c vite.artifact.config.js  ->  dist-artifact/
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const THREE = JSON.parse(readFileSync('node_modules/three/package.json', 'utf8')).version;
const CDN = `https://cdn.jsdelivr.net/npm/three@${THREE}/`;
const RAPIER = JSON.parse(readFileSync('node_modules/@dimforge/rapier3d-compat/package.json', 'utf8')).version;
const rapierShim = fileURLToPath(new URL('./src/physics/rapierCdn.js', import.meta.url));

export default defineConfig({
  base: './',
  // Rapier (physics) also comes from the CDN: the worker and the fallback import a shim.
  resolve: { alias: { '@dimforge/rapier3d-compat': rapierShim } },
  define: { __RAPIER__: JSON.stringify(RAPIER), __SW__: 'false' }, // no offline worker in the preview page
  worker: {
    format: 'es',
    rollupOptions: { external: ['three', /^three\/examples\//] },
  },
  build: {
    outDir: 'dist-artifact',
    target: ['es2020', 'safari16'],
    minify: false,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 4000,
    rollupOptions: { external: ['three', /^three\/examples\//] },
  },
  plugins: [{
    name: 'three-importmap',
    transformIndexHtml(html) {
      const map = { imports: { three: CDN + 'build/three.module.js', 'three/examples/jsm/': CDN + 'examples/jsm/' } };
      return html.replace('<head>', `<head>\n  <script type="importmap">${JSON.stringify(map)}</script>`);
    },
  }],
});
