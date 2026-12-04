// Records short clips of each map prototype for the design doc. Each option gets a light clip (world view,
// then a flight to the Red Sea) and, unless marked ":light", a dark clip (Red Sea in the dark style, then back
// out). The doc's player plays them one after the other. The loading seconds before the map is ready are cut.
// Usage: PW_MODULE=<playwright index.js> FFMPEG=<ffmpeg.exe> node scripts/record-maps.mjs <base url> <slug>=<page>[:light|:markers|:routes] ...
// Writes ../designs/video/<slug>.webm plus <slug>-dark.webm and <slug>-selected.webm where the mode records them. Serve the pages first (npx vite or npx vite preview).
// Playwright ships an ffmpeg (ms-playwright/ffmpeg-*/ffmpeg-win64.exe) that can trim and re-encode.
import { createRequire } from 'node:module';
import { mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
const pw = require(process.env.PW_MODULE);
const chromium = pw.chromium ?? pw.default.chromium;
const ffmpeg = process.env.FFMPEG;
const [base, ...jobs] = process.argv.slice(2);
if (!base || !jobs.length || !ffmpeg) throw new Error('usage: FFMPEG=<ffmpeg> record-maps.mjs <base url> <slug>=<page>[:light] ...');

const outDir = resolve(import.meta.dirname, '../../designs/video');
const tmpDir = resolve(outDir, '.tmp');
mkdirSync(tmpDir, { recursive: true });
const size = { width: 1280, height: 800 };
const REDSEA = { lat: 15.2, lng: 42.6, zoom: 6 };
const WORLD = { lat: 25, lng: 64, zoom: 4 };
const ARABIAN_SEA = { lat: 13, lng: 72, zoom: 5 };

const ready = (p) => p.waitForFunction(() => window.__mapReady === true, null, { timeout: 45000 });
// Flies the page's own map (MapLibre or Leaflet) using Leaflet zoom levels; MapLibre's are one lower.
const fly = (p, t, ms) => p.evaluate(({ t, ms }) => new Promise((done) => {
  const m = window.__map;
  m.once('moveend', () => done());
  setTimeout(done, ms + 1500);
  if (m.getStyle) m.flyTo({ center: [t.lng, t.lat], zoom: t.zoom - 1, duration: ms, essential: true });
  else m.flyTo([t.lat, t.lng], t.zoom, { duration: ms / 1000 });
}), { t, ms });

// One clip: open the page, wait until the map is ready, then fly to `target` or, without one, hold still.
async function segment(browser, url, target, out) {
  const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: tmpDir, size } });
  const t0 = Date.now();
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  let start = 0;
  try {
    await p.goto(url);
    await ready(p);
    await p.waitForTimeout(400);
    start = (Date.now() - t0) / 1000;
    await p.waitForTimeout(1000);
    if (target) await fly(p, target, 3500);
    else await p.waitForTimeout(2500);
    await p.waitForTimeout(1300);
  } catch (e) {
    errors.push(String(e.message || e));
  }
  const video = p.video();
  await ctx.close();
  const raw = await video.path();
  rmSync(out, { force: true });
  const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-ss', start.toFixed(2), '-i', raw, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '36',
    '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-an', out]);
  if (r.status !== 0) errors.push(`ffmpeg: ${String(r.stderr).slice(0, 300)}`);
  rmSync(raw, { force: true });
  return errors;
}

const browser = await chromium.launch();
const report = [];
for (const job of jobs) {
  const [slug, spec] = job.split('=');
  const [page, mode] = spec.split(':');
  const url = (q) => `${base}/${page}.html?${q}`;
  const file = (suffix) => resolve(outDir, `${slug}${suffix}.webm`);
  // Modes: default and :light fly to the Red Sea (then back out in dark); :markers adds the selected-vessel state;
  // :routes flies to the Red Sea in light and to the Arabian Sea in dark.
  const plan = {
    light: [['style=light&view=world', REDSEA, '']],
    markers: [['style=light&state=normal', ARABIAN_SEA, ''], ['style=light&state=selected', null, '-selected'], ['style=dark&state=normal', ARABIAN_SEA, '-dark']],
    routes: [['style=light', REDSEA, ''], ['style=dark', ARABIAN_SEA, '-dark']],
  }[mode] || [['style=light&view=world', REDSEA, ''], ['style=dark&view=redsea', WORLD, '-dark']];
  const errors = [];
  for (const [q, target, suffix] of plan) errors.push(...await segment(browser, url(q), target, file(suffix)));
  report.push({ slug, page, errors });
}
await browser.close();
rmSync(tmpDir, { recursive: true, force: true });
console.log(JSON.stringify(report));
