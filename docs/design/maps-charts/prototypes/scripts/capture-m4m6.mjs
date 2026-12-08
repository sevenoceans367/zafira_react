// Screenshots and checks for the M4 (distance calculator) and M6 (vessel card) round 1 pages.
//
// Needs the pages served from docs/design/maps-charts/prototypes (npx vite or npx vite preview), then:
//   PW_MODULE=<playwright index.js> BASE=http://127.0.0.1:5331 node scripts/capture-m4m6.mjs [--only m4-compare,m6-anchored]
//
// Writes ../designs/m4-<slug>-{light,dark,state}.png and m6-<slug>-*.png at 1440 x 900, plus for the recommended
// option in each round a 390 px wide shot (-390.png) and a deuteranopia simulation (-deuteranopia.png).
// Records console errors, failed requests and horizontal scroll at 1440 and 1280 in ../designs/m4m6-checks.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(here, '../../designs');
const BASE = process.env.BASE || 'http://127.0.0.1:5331';
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const only = arg('--only') ? new Set(arg('--only').split(',')) : null;

// [file slug, page, light query, dark query, state query, js run before the state shot]
const SHOTS = [
  ['m4-calculator', 'map-distance-calculator', '', 'style=dark', 'state=changed'],
  ['m4-compare', 'map-distance-compare', '', 'style=dark&state=three', 'state=normal', "document.querySelector('[data-edit=new]').click()"],
  ['m4-map-first', 'map-distance-map-first', '', 'style=dark', 'state=blocked'],
  ['m4-inline', 'map-distance-inline', 'state=open', 'style=dark&state=open', 'state=changed'],
  ['m4-log', 'map-distance-log', 'state=log', 'style=dark&state=log', 'state=log', "document.querySelector('[data-chip=passages]').click(); setTimeout(() => document.querySelector('.ce-pop input[value=\"7\"]').click(), 100)"],
  ['m6-anchored', 'map-card-anchored', 'state=card', 'style=dark&state=card', 'state=details'],
  ['m6-docked', 'map-card-docked', 'state=open', 'style=dark&state=open', 'state=normal'],
  ['m6-sheet', 'map-card-sheet', 'state=open', 'style=dark&state=open', 'state=folded'],
  ['m6-pinned', 'map-card-pinned', 'state=pinned', 'style=dark&state=pinned', 'state=hover'],
  ['m6-list', 'map-card-list', 'state=open', 'style=dark&state=open', 'state=normal', "const i = document.querySelector('.m6e-search input'); i.value = 'kandla'; i.dispatchEvent(new Event('input')); document.querySelector('[data-v=CRANE] .m6e-rowbtn').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))"],
];
const RECOMMENDED = { m4: 'm4-compare', m6: 'm6-anchored' };
// Deuteranopia, Machado et al. 2009, severity 1.0.
const DEUTAN = '0.367322 0.860646 -0.227968 0 0  0.280085 0.672501 0.047413 0 0  -0.011820 0.042940 0.968881 0 0  0 0 0 1 0';

const pw = await import(pathToFileURL(process.env.PW_MODULE).href);
const chromium = pw.chromium ?? pw.default.chromium;
const browser = await chromium.launch();
const checksFile = path.join(OUT, 'm4m6-checks.json');
const checks = fs.existsSync(checksFile) ? JSON.parse(fs.readFileSync(checksFile, 'utf8')) : { pages: {} };
checks.capturedAt = new Date().toISOString();
checks.base = BASE;

async function open(query, page, { width = 1440, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = [];
  const failed = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('requestfailed', (r) => failed.push(`${r.failure()?.errorText} ${r.url().slice(0, 100)}`));
  p.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url().slice(0, 100)}`); });
  await p.goto(`${BASE}/${page}.html${query ? `?${query}` : ''}`);
  let ready = true;
  await p.waitForFunction(() => window.__mapReady === true, null, { timeout: 45000 }).catch(() => { ready = false; errors.push('map not ready in 45 s'); });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(900);
  return { ctx, p, errors, failed, ready };
}
const scroll = (p) => p.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth, hScroll: document.documentElement.scrollWidth > innerWidth }));

for (const [slug, page, lightQ, darkQ, stateQ, js] of SHOTS) {
  if (only && !only.has(slug)) continue;
  const rec = { page, shots: {} };
  for (const [kind, q, run] of [['light', lightQ, null], ['dark', darkQ, null], ['state', stateQ, js]]) {
    const s = await open(q, page);
    if (run) { await s.p.evaluate(run); await s.p.waitForTimeout(1200); }
    await s.p.screenshot({ path: path.join(OUT, `${slug}-${kind}.png`) });
    rec.shots[kind] = { query: q, ready: s.ready, errors: s.errors, failed: s.failed, at1440: await scroll(s.p) };
    await s.ctx.close();
    // Same view at 1280 wide, for the scroll check only.
    const n = await open(q, page, { width: 1280, height: 800 });
    if (run) { await n.p.evaluate(run); await n.p.waitForTimeout(1000); }
    rec.shots[kind].at1280 = await scroll(n.p);
    rec.shots[kind].errors1280 = n.errors;
    await n.ctx.close();
    console.log(slug, kind, JSON.stringify({ errors: rec.shots[kind].errors.length, failed: rec.shots[kind].failed.length, h1440: rec.shots[kind].at1440.hScroll, h1280: rec.shots[kind].at1280.hScroll }));
  }
  if (Object.values(RECOMMENDED).includes(slug)) {
    const narrow = await open(lightQ, page, { width: 390, height: 844 });
    await narrow.p.screenshot({ path: path.join(OUT, `${slug}-390.png`) });
    rec.at390 = { ...(await scroll(narrow.p)), errors: narrow.errors };
    await narrow.ctx.close();
    const cvd = await open(lightQ, page);
    await cvd.p.evaluate((m) => {
      document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute"><filter id="__deutan"><feColorMatrix type="matrix" values="${m}"/></filter></svg>`);
      document.documentElement.style.filter = 'url(#__deutan)';
    }, DEUTAN);
    await cvd.p.waitForTimeout(500);
    await cvd.p.screenshot({ path: path.join(OUT, `${slug}-deuteranopia.png`) });
    await cvd.ctx.close();
    rec.deuteranopia = `${slug}-deuteranopia.png (Machado 2009 matrix, severity 1.0)`;
  }
  checks.pages[slug] = rec;
}
await browser.close();
fs.writeFileSync(checksFile, JSON.stringify(checks, null, 1));
console.log('wrote', checksFile);
