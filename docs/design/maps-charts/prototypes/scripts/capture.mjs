// Screenshots and measurements for the C1 (charts) and M1 (basemap) options.
//
// Usage, from docs/design/maps-charts/prototypes after `npm run build`:
//   $env:PW_MODULE = 'C:/Users/Lenovo/Desktop/Work/bainbridge/node_modules/playwright/index.js'
//   node scripts/capture.mjs [--only c1,m1]
//
// Writes ../designs/*.png and ../designs/metrics.json. Serves dist/ with `vite preview` on port 5320.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const OUT = path.resolve(root, '../designs');
const PORT = 5320;
const BASE = `http://127.0.0.1:${PORT}`;
const only = (() => {
  const i = process.argv.indexOf('--only');
  return i > 0 ? new Set(process.argv[i + 1].split(',')) : null;
})();
fs.mkdirSync(OUT, { recursive: true });

// ---------- bundle sizes from the Vite manifest ----------
function bundleSizes() {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'dist/.vite/manifest.json'), 'utf8'));
  const gz = (f) => zlib.gzipSync(fs.readFileSync(path.join(root, 'dist', f))).length;
  const out = {};
  for (const [key, entry] of Object.entries(manifest)) {
    if (!entry.isEntry) continue;
    const seen = new Set();
    const js = [];
    const css = new Set();
    const walk = (k) => {
      if (seen.has(k)) return;
      seen.add(k);
      const e = manifest[k];
      js.push(e.file);
      (e.css || []).forEach((c) => css.add(c));
      (e.imports || []).forEach(walk);
    };
    walk(key);
    const reactFile = js.find((f) => /assets\/react-/.test(f));
    const total = js.reduce((s, f) => s + gz(f), 0);
    out[entry.name || key] = {
      jsGzKb: +(total / 1024).toFixed(1),
      reactGzKb: reactFile ? +(gz(reactFile) / 1024).toFixed(1) : 0,
      jsWithoutReactGzKb: +((total - (reactFile ? gz(reactFile) : 0)) / 1024).toFixed(1),
      cssGzKb: +([...css].reduce((s, f) => s + gz(f), 0) / 1024).toFixed(1),
    };
  }
  // MapLibre's worker is a separate file fetched at runtime, so it is not in the manifest imports.
  const worker = fs.readdirSync(path.join(root, 'dist/assets')).find((f) => /^maplibre-gl-worker-.*\.js$/.test(f));
  if (worker && out['map-maplibre']) out['map-maplibre'].workerGzKb = +(gz(`assets/${worker}`) / 1024).toFixed(1);
  return out;
}

// ---------- preview server ----------
async function startPreview() {
  const child = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`${BASE}/charts-svgkit.html`); if (r.ok) return child; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  child.kill();
  throw new Error('vite preview did not start');
}

const pw = await import(pathToFileURL(process.env.PW_MODULE).href);
const chromium = pw.chromium ?? pw.default.chromium;
const server = await startPreview();
const browser = await chromium.launch();
const metrics = { capturedAt: new Date().toISOString(), bundles: bundleSizes(), charts: {}, maps: {} };

async function growToContent(page, width) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width, height: Math.min(h, 4000) });
}

// ---------- C1: charts ----------
const CHART_OPTIONS = [['a', 'charts-recharts'], ['b', 'charts-echarts'], ['c', 'charts-svgkit']];
if (!only || only.has('c1')) {
  for (const [opt, page] of CHART_OPTIONS) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const m = { errors };
    for (const theme of ['light', 'dark']) {
      await p.goto(`${BASE}/${page}.html?theme=${theme}`);
      await p.waitForLoadState('networkidle');
      await p.waitForTimeout(800);
      await growToContent(p, 1280);
      await p.screenshot({ path: path.join(OUT, `c1-${opt}-${theme}.png`) });
      await p.setViewportSize({ width: 1280, height: 900 });
    }

    // Tooltip: hover the sensitivity chart at WS 560, the same spot on every option.
    await p.goto(`${BASE}/${page}.html`);
    await p.waitForLoadState('networkidle');
    await p.waitForTimeout(600);
    const card = p.locator('[data-chart="sensitivity"]');
    const plot = await card.locator('.plot').boundingBox();
    const left = 58;
    const right = 18;
    const x = plot.x + left + ((560 - 525) / 50) * (plot.width - left - right);
    await p.mouse.move(x, plot.y + plot.height / 2);
    await p.waitForTimeout(600);
    const cardBox = await card.boundingBox();
    await p.screenshot({ path: path.join(OUT, `c1-${opt}-tooltip.png`), clip: { x: cardBox.x - 8, y: cardBox.y - 8, width: cardBox.width + 16, height: cardBox.height + 16 } });
    m.tooltipShownOnHover = (await card.innerText()).includes('TCE $124,001/day');

    // Keyboard: Tab until focus lands in the first chart, then press ArrowRight.
    await p.goto(`${BASE}/${page}.html`);
    await p.waitForLoadState('networkidle');
    await p.waitForTimeout(600);
    let reached = false;
    for (let i = 0; i < 12 && !reached; i += 1) {
      await p.keyboard.press('Tab');
      reached = await p.evaluate(() => Boolean(document.activeElement?.closest('[data-chart="vessel-type"]')));
    }
    m.keyboardReachesChart = reached;
    if (reached) {
      await p.keyboard.press('ArrowRight');
      await p.waitForTimeout(400);
    }
    m.keyboardShowsTooltip = reached && (await p.locator('[data-chart="vessel-type"]').innerText()).includes('trades');
    m.ariaLabel = await p.evaluate(() => {
      const c = document.querySelector('[data-chart="sensitivity"] .plot');
      const el = c.querySelector('[aria-label]');
      return el ? el.getAttribute('aria-label').slice(0, 160) : null;
    });
    metrics.charts[page] = m;
    await ctx.close();
    console.log('C1', page, JSON.stringify({ hover: m.tooltipShownOnHover, kbReach: m.keyboardReachesChart, kbTip: m.keyboardShowsTooltip, errors: errors.length }));
  }
}

// ---------- M1: maps ----------
const MAP_SHOTS = [
  ['a', 'map-carto-raster', [['light', 'world'], ['dark', 'world'], ['light', 'redsea']]],
  ['b', 'map-maplibre', [['light', 'world'], ['dark', 'world'], ['light', 'redsea']]],
  ['c', 'map-ocean', [['light', 'world'], ['light', 'redsea']]],
];
if (!only || only.has('m1')) {
  for (const [opt, page, shots] of MAP_SHOTS) {
    metrics.maps[page] = {};
    for (const [style, view] of shots) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      const net = [];
      p.on('requestfinished', async (req) => {
        if (req.url().startsWith(BASE)) return;
        try {
          const s = await req.sizes();
          net.push({ url: req.url(), bytes: s.responseBodySize + s.responseHeadersSize });
        } catch { /* ignore */ }
      });
      const t0 = Date.now();
      await p.goto(`${BASE}/${page}.html?style=${style}&view=${view}`);
      await p.waitForFunction(() => window.__mapReady === true, null, { timeout: 45000 }).catch(() => errors.push('map not ready in 45 s'));
      const readyMs = Date.now() - t0;
      await p.waitForTimeout(1500);
      await p.screenshot({ path: path.join(OUT, `m1-${opt}-${style}-${view}.png`) });
      const ext = net.filter((n) => !/fonts\.(googleapis|gstatic)\.com/.test(n.url));
      metrics.maps[page][`${style}-${view}`] = {
        readyMs,
        requests: ext.length,
        kb: +(ext.reduce((s, n) => s + n.bytes, 0) / 1024).toFixed(0),
        errors,
      };
      console.log('M1', page, style, view, JSON.stringify(metrics.maps[page][`${style}-${view}`]));
      await ctx.close();
    }
  }
}

await browser.close();
server.kill();
const file = path.join(OUT, 'metrics.json');
const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
fs.writeFileSync(file, JSON.stringify({ ...prev, ...metrics, charts: { ...prev.charts, ...metrics.charts }, maps: { ...prev.maps, ...metrics.maps } }, null, 2));
console.log('bundles', JSON.stringify(metrics.bundles));
