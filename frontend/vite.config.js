import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import { createLegacyDryoutProxy } from './packages/shared-routing/viteProxyApp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function backendProxy() {
  return {
    target: process.env.VITE_API_PROXY || 'http://localhost:3000',
    changeOrigin: true,
    configure: (proxy) => {
      proxy.on('error', (_err, _req, res) => {
        if (res && !res.headersSent) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            error: 'Backend is still starting. Please try again.',
          }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react()],
  // MapLibre's worker is an ES module; the default 'iife' worker format cannot bundle it.
  worker: { format: 'es' },
  server: {
    fs: {
      allow: [
        __dirname,
        path.resolve(__dirname, '../backend/src/services/laytimeCalculations.js'),
        path.resolve(__dirname, '../backend/src/services/laytimeOptions.js'),
      ],
    },
    proxy: {
      '/api': backendProxy(),
      '/attachment': backendProxy(),
      ...createLegacyDryoutProxy(__dirname),
    },
  },
  resolve: {
    alias: {
      '@bainbridge/shared-ui': path.resolve(__dirname, 'packages/shared-ui/src'),
      '@bainbridge/shared-routing': path.resolve(__dirname, 'packages/shared-routing/src'),
      '@bainbridge/shared-auth': path.resolve(__dirname, 'packages/shared-auth/src'),
    },
  },
});
