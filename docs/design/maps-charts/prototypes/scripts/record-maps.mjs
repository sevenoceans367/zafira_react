// Records short clips of each map prototype for the design doc. Each option gets a light clip (world view,
// then a flight to the Red Sea) and, unless marked ":light", a dark clip (Red Sea in the dark style, then back
// out). The doc's player plays them one after the other. The loading seconds before the map is ready are cut.
// Usage: PW_MODULE=<playwright index.js> FFMPEG=<ffmpeg.exe> node scripts/record-maps.mjs <base url> <slug>=<page>[:light|:markers|:routes|:demo] ...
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

// ---- ":demo" mode (M4 and M6 round 1): runs the page's scripted interactions from demo-steps-m4m6.mjs with a
// visible cursor, light then dark. Writes <slug>.webm and <slug>-dark.webm.
const CURSOR = () => {
  const add = () => {
    const c = document.createElement('div');
    c.id = '__cursor';
    c.style.cssText = 'position:fixed;left:-40px;top:-40px;width:22px;height:22px;z-index:2147483647;pointer-events:none;transition:transform .12s;';
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M3 2 L3 17 L7.2 13.2 L10 19.5 L12.6 18.4 L9.9 12.2 L15.5 12.2 Z" fill="#111" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
    addEventListener('mousemove', (e) => { c.style.left = `${e.clientX - 3}px`; c.style.top = `${e.clientY - 2}px`; }, true);
    addEventListener('mousedown', (e) => {
      c.style.transform = 'scale(.85)';
      const r = document.createElement('div');
      r.style.cssText = `position:fixed;left:${e.clientX - 14}px;top:${e.clientY - 14}px;width:28px;height:28px;border-radius:50%;border:2px solid #e4561b;z-index:2147483646;pointer-events:none;transition:transform .45s ease-out,opacity .45s ease-out;`;
      document.body.appendChild(r);
      requestAnimationFrame(() => { r.style.transform = 'scale(1.8)'; r.style.opacity = '0'; });
      setTimeout(() => r.remove(), 500);
    }, true);
    addEventListener('mouseup', () => { c.style.transform = ''; }, true);
  };
  if (document.body) add(); else addEventListener('DOMContentLoaded', add);
};
async function runSteps(p, steps) {
  let at = { x: size.width / 2, y: size.height / 2 };
  const moveTo = async (x, y) => { await p.mouse.move(x, y, { steps: 8 }); at = { x, y }; };
  const centre = async (sel) => {
    const el = p.locator(sel).first();
    await el.waitFor({ state: 'visible', timeout: 8000 });
    const b = await el.boundingBox();
    return [b.x + Math.min(b.width / 2, 40), b.y + b.height / 2];
  };
  await p.mouse.move(at.x, at.y);
  for (const [kind, a, b] of steps) {
    if (kind === 'wait') await p.waitForTimeout(a);
    if (kind === 'hover') await moveTo(...await centre(a));
    if (kind === 'click') { await moveTo(...await centre(a)); await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); }
    if (kind === 'mapHover') { const pt = await p.evaluate(([lng, lat]) => { const m = window.__map; const r = m.getContainer().getBoundingClientRect(); const q = m.project([lng, lat]); return [r.left + q.x, r.top + q.y]; }, [a, b]); await moveTo(...pt); }
    if (kind === 'key') await p.keyboard.press(a);
    if (kind === 'select') { await moveTo(...await centre(a)); await p.locator(a).first().selectOption(b); }
    if (kind === 'fill') { await moveTo(...await centre(a)); await p.locator(a).first().fill(b); await p.locator(a).first().dispatchEvent('input'); }
  }
  return at;
}
// Recorded frames land in the video later than the wall clock says, so keep a short tail after the last step.
const TAIL = 0.8;
async function demoSegment(browser, url, steps, out) {
  const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: tmpDir, size } });
  await ctx.addInitScript(CURSOR);
  const t0 = Date.now();
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  let start = 0;
  let length = 0;
  try {
    await p.goto(url);
    await ready(p);
    await p.waitForTimeout(300);
    start = (Date.now() - t0) / 1000;
    await runSteps(p, steps);
    await p.waitForTimeout(300);
    length = (Date.now() - t0) / 1000 - start;
  } catch (e) {
    errors.push(String(e.message || e));
  }
  const video = p.video();
  await ctx.close();
  const raw = await video.path();
  rmSync(out, { force: true });
  const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-ss', start.toFixed(2), '-i', raw, '-t', Math.min(length + TAIL, 9.8).toFixed(2), '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '38',
    '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', '-an', out]);
  if (r.status !== 0) errors.push(`ffmpeg: ${String(r.stderr).slice(0, 300)}`);
  rmSync(raw, { force: true });
  return { errors, seconds: +Math.min(length + TAIL, 9.8).toFixed(1), scripted: +length.toFixed(1) };
}

const browser = await chromium.launch();
const report = [];
for (const job of jobs) {
  const [slug, spec] = job.split('=');
  const [page, mode] = spec.split(':');
  const url = (q) => `${base}/${page}.html?${q}`;
  const file = (suffix) => resolve(outDir, `${slug}${suffix}.webm`);
  if (mode === 'demo') {
    const { DEMOS } = await import('./demo-steps-m4m6.mjs');
    const demo = DEMOS[page];
    if (!demo) throw new Error(`no demo steps for ${page}`);
    const light = await demoSegment(browser, `${base}/${page}.html?${demo.light.q}`, demo.light.steps, file(''));
    const dark = await demoSegment(browser, `${base}/${page}.html?${demo.dark.q}`, demo.dark.steps, file('-dark'));
    report.push({ slug, page, seconds: [light.seconds, dark.seconds], scripted: [light.scripted, dark.scripted], errors: [...light.errors, ...dark.errors] });
    continue;
  }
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
