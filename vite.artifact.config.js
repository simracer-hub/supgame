// Build for the private claude.ai preview page: Three.js is loaded from the jsDelivr CDN
// through an import map, so the published bundle holds only the game's own code.
// npx vite build -c vite.artifact.config.js  ->  dist-artifact/
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const THREE = JSON.parse(readFileSync('node_modules/three/package.json', 'utf8')).version;
const CDN = `https://cdn.jsdelivr.net/npm/three@${THREE}/`;

export default defineConfig({
  base: './',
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
