// Screenshots and checks for the M2 (vessel icons) and M3 (route lines) option pages.
//
// Needs the dev server running in docs/design/maps-charts/prototypes:
//   npx vite --port 5412 --strictPort --host 127.0.0.1
// Then:
//   $env:PW_MODULE = 'C:/Users/Lenovo/Desktop/Work/bainbridge/node_modules/playwright/index.js'
//   node scripts/capture-m2m3.mjs [--only name-pins,passages] [--out <dir>] [--dark-check <dir>] [--water]
//
// Writes ../designs/m2-<slug>-{normal,selected}.png, ../designs/m3-<slug>-{light,dark}.png and
// ../designs/m2m3-checks.json (console errors, failed requests, water check of the sample positions).
// --dark-check also saves M2 dark shots (normal and selected) to that folder for review; they are not published.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const OUT = path.resolve(arg('--out') || path.resolve(root, '../designs'));
const DARK_CHECK = arg('--dark-check') ? path.resolve(arg('--dark-check')) : null;
const only = arg('--only') ? new Set(arg('--only').split(',')) : null;
const BASE = process.env.BASE || 'http://127.0.0.1:5412';
fs.mkdirSync(OUT, { recursive: true });
if (DARK_CHECK) fs.mkdirSync(DARK_CHECK, { recursive: true });

const M2 = ['name-pins', 'heading-arrows', 'dot-clusters', 'status-chips'];
const M3 = ['port-ends', 'sailed-remaining', 'passages', 'stops-strip'];

const pw = await import(pathToFileURL(process.env.PW_MODULE).href);
const chromium = pw.chromium ?? pw.default.chromium;
const browser = await chromium.launch();
const checks = { capturedAt: new Date().toISOString(), pages: {} };

async function shoot(url, file, extra = async () => {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = [];
  const warnings = [];
  const failed = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    if (m.type() === 'warning') warnings.push(m.text());
  });
  p.on('requestfailed', (r) => failed.push(`${r.failure()?.errorText} ${r.url().slice(0, 120)}`));
  p.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url().slice(0, 120)}`); });
  const t0 = Date.now();
  await p.goto(`${BASE}/${url}`);
  let ready = true;
  await p.waitForFunction(() => window.__mapReady === true, null, { timeout: 45000 }).catch(() => { ready = false; errors.push('map not ready in 45 s'); });
  await p.evaluate(() => document.fonts.ready);
  const readyMs = Date.now() - t0;
  await p.waitForTimeout(900);
  await extra(p);
  const tilesLoaded = await p.evaluate(() => window.__map?.areTilesLoaded?.() ?? null);
  await p.screenshot({ path: file });
  await ctx.close();
  const r = { url, readyMs, ready, tilesLoaded, errors, warnings, failed };
  console.log(path.basename(file), JSON.stringify({ readyMs, ready, tilesLoaded, errors: errors.length, failed: failed.length }));
  if (errors.length) console.log('  errors:', errors.slice(0, 5));
  if (failed.length) console.log('  failed:', failed.slice(0, 5));
  return r;
}

for (const slug of M2) {
  if (only && !only.has(slug)) continue;
  const page = `map-markers-${slug}.html`;
  checks.pages[slug] = {
    normal: await shoot(`${page}?style=light`, path.join(OUT, `m2-${slug}-normal.png`)),
    selected: await shoot(`${page}?style=light&state=selected`, path.join(OUT, `m2-${slug}-selected.png`)),
  };
  if (DARK_CHECK) {
    checks.pages[slug].darkNormal = await shoot(`${page}?style=dark`, path.join(DARK_CHECK, `m2-${slug}-dark-normal.png`));
    checks.pages[slug].darkSelected = await shoot(`${page}?style=dark&state=selected`, path.join(DARK_CHECK, `m2-${slug}-dark-selected.png`));
  }
}
// Close-ups only where they show something the normal shots cannot: arrow shapes at a readable size (B),
// and groups splitting into single dots as the map zooms in (C).
const jump = (center, zoom) => async (p) => {
  await p.evaluate(([c, z]) => new Promise((resolve) => {
    const map = window.__map;
    map.jumpTo({ center: c, zoom: z });
    const done = () => (map.areTilesLoaded() ? resolve() : map.once('idle', done));
    map.once('idle', done);
  }), [center, zoom]);
  await p.waitForTimeout(900);
};
const CLOSEUPS = [
  ['heading-arrows', [46.5, 16.5], 5.2],
  ['dot-clusters', [54.5, 25.5], 5.6],
];
for (const [slug, center, zoom] of CLOSEUPS) {
  if (only && !only.has(slug)) continue;
  checks.pages[slug].closeup = await shoot(`map-markers-${slug}.html?style=light`, path.join(OUT, `m2-${slug}-closeup.png`), jump(center, zoom));
}

for (const slug of M3) {
  if (only && !only.has(slug)) continue;
  const page = `map-routes-${slug}.html`;
  checks.pages[slug] = {
    light: await shoot(`${page}?style=light`, path.join(OUT, `m3-${slug}-light.png`)),
    dark: await shoot(`${page}?style=dark`, path.join(OUT, `m3-${slug}-dark.png`)),
  };
}

// Water check: every sample market position must sit on the basemap water layer. Checked at zoom 5,
// where CARTO water polygons are detailed enough, one view per 12 x 7 degree cell that holds sample points.
if (process.argv.includes('--water')) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/map-markers-dot-clusters.html?style=light`);
  await p.waitForFunction(() => window.__mapReady === true, null, { timeout: 45000 });
  const pts = await p.evaluate(() => window.__market);
  const cells = new Map();
  for (const v of pts) {
    const key = `${Math.floor(v.lng / 12)}:${Math.floor(v.lat / 7)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(v);
  }
  const seen = new Map();
  for (const list of cells.values()) {
    const lng = list.reduce((s, v) => s + v.lng, 0) / list.length;
    const lat = list.reduce((s, v) => s + v.lat, 0) / list.length;
    await p.evaluate(([x, y]) => new Promise((resolve) => {
      const map = window.__map;
      map.jumpTo({ center: [x, y], zoom: 5 });
      const done = () => (map.areTilesLoaded() ? resolve() : map.once('idle', done));
      map.once('idle', done);
    }), [lng, lat]);
    for (const r of await p.evaluate(() => window.__checkWater())) if (!seen.has(r.id) || r.onWater) seen.set(r.id, r);
  }
  const off = [...seen.values()].filter((r) => !r.onWater);
  checks.water = { samplePositions: pts.length, checked: seen.size, onWater: seen.size - off.length, offWater: off };
  console.log('water', JSON.stringify(checks.water));
  await ctx.close();
}

await browser.close();
const file = path.join(OUT, 'm2m3-checks.json');
const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
fs.writeFileSync(file, JSON.stringify({ ...prev, ...checks, pages: { ...prev.pages, ...checks.pages } }, null, 2));
