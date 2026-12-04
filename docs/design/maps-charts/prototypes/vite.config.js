import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

// The CARTO raster key is read from the app at build time, so it is not copied into another source file.
// Without a key CARTO serves an 'API KEY REQUIRED' image in place of every raster tile.
const appConstants = resolve(import.meta.dirname, '../../../../frontend/pages/internal-user/live-vessel-map/liveVesselMap.constants.js');
const cartoKey = (readFileSync(appConstants, 'utf8').match(/CARTO_MAP_KEY = '([^']+)'/) || [])[1] || '';

// Every .html page in this folder is an entry, so new prototypes only need their own page file.
const pages = readdirSync(import.meta.dirname).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  define: { __CARTO_KEY__: JSON.stringify(cartoKey) },
  build: {
    outDir: 'dist',
    manifest: true,
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      input: Object.fromEntries(pages.map((p) => [p, resolve(import.meta.dirname, `${p}.html`)])),
      output: {
        // React gets its own chunk so each chart option's cost can be read without it.
        manualChunks(id) {
          if (/node_modules[\/](react|react-dom|scheduler)[\/]/.test(id)) return 'react';
          return undefined;
        },
      },
    },
  },
});
