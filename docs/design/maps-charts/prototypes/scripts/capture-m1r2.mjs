// Screenshots for M1 round 2 (map-style-*.html), taken from the Vite dev server.
//
// Usage, from docs/design/maps-charts/prototypes, with the dev server already running:
//   npx vite --port 5411 --strictPort
//   $env:PW_MODULE = 'C:/Users/Lenovo/Desktop/Work/bainbridge/node_modules/playwright/index.js'
//   node scripts/capture-m1r2.mjs [--only ocean,grey] [--base http://127.0.0.1:5411]
//
// Writes ../designs/m1r2-<slug>[-dark]-<view>.png and ../designs/m1r2-checks.json.
// A shot passes when the map reports idle with every tile loaded, no page or console errors were seen,
// every tile request succeeded, and the canvas is not blank (pixel colour spread is checked).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../designs');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const BASE = arg('--base') || 'http://127.0.0.1:5411';
const only = arg('--only') ? new Set(arg('--only').split(',')) : null;

const require = createRequire(import.meta.url);
const pw = require(process.env.PW_MODULE);
const chromium = pw.chromium ?? pw.default.chromium;

// [slug, style, view]. Dark shots only where the direction has a dark variant of a light style.
const SHOTS = [
  ['ocean', 'light', 'world'], ['ocean', 'light', 'redsea'],
  ['grey', 'light', 'world'], ['grey', 'light', 'redsea'], ['grey', 'dark', 'world'],
  ['night', 'dark', 'world'], ['night', 'dark', 'redsea'],
  ['chart', 'light', 'world'], ['chart', 'light', 'redsea'],
  ['satellite', 'dark', 'world'], ['satellite', 'dark', 'redsea'],
].filter(([slug]) => !only || only.has(slug));

const browser = await chromium.launch();
const results = [];
for (const [slug, style, view] of SHOTS) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  const failedTiles = [];
  let tileRequests = 0;
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('requestfailed', (r) => failedTiles.push(`${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => {
    if (!/cartocdn|arcgisonline/.test(r.url())) return;
    tileRequests += 1;
    if (r.status() >= 400) failedTiles.push(`${r.status()} ${r.url()}`);
  });

  const t0 = Date.now();
  await page.goto(`${BASE}/map-style-${slug}.html?style=${style}&view=${view}`);
  await page.waitForFunction(() => window.__mapReady === true, null, { timeout: 45000 }).catch(() => errors.push('map not ready in 45 s'));
  // Wait until the map is idle with all tiles in, then let label placement fade in.
  await page.waitForFunction(() => {
    const m = window.__map;
    return m && m.loaded() && m.areTilesLoaded() && !m.isMoving();
  }, null, { timeout: 30000 }).catch(() => errors.push('tiles not loaded in 30 s'));
  await page.waitForTimeout(1200);
  const readyMs = Date.now() - t0;

  // Blank-canvas check: copy the WebGL canvas inside a render event (the buffer is only valid then)
  // and count distinct colours. A blank or single-colour map gives a handful.
  const canvas = await page.evaluate(() => new Promise((resolve) => {
    const m = window.__map;
    m.once('render', () => {
      const g = document.createElement('canvas');
      g.width = 96; g.height = 60;
      const cx = g.getContext('2d');
      cx.drawImage(m.getCanvas(), 0, 0, g.width, g.height);
      const d = cx.getImageData(0, 0, g.width, g.height).data;
      const seen = new Set();
      for (let i = 0; i < d.length; i += 4) seen.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
      resolve({ distinctColours: seen.size });
    });
    m.triggerRepaint();
  })).catch((e) => ({ error: String(e) }));

  const name = `m1r2-${slug}${style === 'dark' && slug === 'grey' ? '-dark' : ''}-${view}.png`;
  await page.screenshot({ path: path.join(OUT, name) });
  const attribution = await page.evaluate(() => document.querySelector('.maplibregl-ctrl-attrib-inner')?.textContent?.trim() || '');
  const r = { shot: name, readyMs, tileRequests, failedTiles, errors, canvas, attribution };
  r.pass = errors.length === 0 && failedTiles.length === 0 && (canvas.distinctColours ?? 0) > 8;
  results.push(r);
  console.log(r.pass ? 'PASS' : 'FAIL', name, JSON.stringify({ readyMs, tileRequests, failed: failedTiles.length, errors, colours: canvas.distinctColours, attribution }));
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(OUT, 'm1r2-checks.json'), JSON.stringify({ capturedAt: new Date().toISOString(), base: BASE, results }, null, 2));
