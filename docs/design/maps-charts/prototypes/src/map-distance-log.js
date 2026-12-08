// M4 option E: Results log. Settings are chips along the top of the map; each chip opens just that setting.
// Every Calculate adds a row to a results log beside the map, so earlier answers stay one click away.
// Hovering a row previews its line; picking a row chooses what goes into the estimate.
import {
  protoBar, themedMap, markReady, casedLine, removeLine, portEnds, boundsOf, closable, hitLine, mapTip,
  ROUTES, PASSAGES, PIRACY, NAV, DEFAULT_SETTINGS, routeFor, settingsSummary,
  nm2, num2, changeText, days2, SAMPLE_SPEED_KN, SAMPLE_TAG, esc, wait,
} from './map-distance-kit.js';
import './map-distance-log.css';

const { style, state, m } = protoBar({
  decision: 'M4 Distance calculator', option: 'E', name: 'Results log',
  states: [['normal', 'First result'], ['log', 'Three results']],
});

const D = DEFAULT_SETTINGS();
let log = [{ id: 1, at: '09:12', settings: D, route: routeFor(D) }];
if (state === 'log') {
  const s2 = { ...D, passages: D.passages.filter((x) => x !== 7) };
  const s3 = { ...D, seca: 100 };
  log.push({ id: 2, at: '09:14', settings: s2, route: routeFor(s2) }, { id: 3, at: '09:15', settings: s3, route: routeFor(s3) });
}
let shown = log.at(-1).id;    // the row on the map and in the chips
let picked = 1;               // the row that goes into the estimate
let preview = null;           // a hovered row
let draft = structuredClone(log.find((r) => r.id === shown).settings);
let busy = false;

const CHIPS = [
  { key: 'nav', label: (s) => NAV.find((n) => n.value === s.nav).label },
  { key: 'interval', label: (s) => `Interval ${s.interval} NM` },
  { key: 'seca', label: (s) => `Avoid SECA ${s.seca}%` },
  { key: 'asl', label: (s) => `ASL ${s.asl}%` },
  { key: 'piracy', label: (s) => PIRACY.find((p) => p.value === s.piracy).label },
  { key: 'passages', label: (s) => (s.passages.length === PASSAGES.length ? 'All passages allowed' : `${PASSAGES.length - s.passages.length} passage${PASSAGES.length - s.passages.length > 1 ? 's' : ''} blocked`) },
];

const main = document.createElement('main');
main.className = 'dk-main ce-page';
main.innerHTML = `
  <section class="ce-dialog" role="dialog" aria-labelledby="ce-title">
    <header class="ce-head">
      <h1 id="ce-title">Route for leg 2</h1>
      <p><b>Mumbai (IND)</b> to <b>Rotterdam (NLD)</b></p>
      <button class="dk-btn dk-btn-ghost ce-close" type="button" aria-label="Close" data-close>&#x2715;</button>
    </header>
    <div class="ce-body">
      <div class="ce-left">
        <div class="ce-chips" role="toolbar" aria-label="Route settings"></div>
        <div class="ce-mapwrap"><div id="ce-map" class="ce-map" aria-label="Route map"></div></div>
      </div>
      <aside class="ce-log" aria-label="Results">
        <h2>Results <span class="ce-count"></span></h2>
        <ol class="ce-list"></ol>
        <p class="dk-note"><b>Sample leg.</b> Mumbai to Rotterdam is not on an estimate in the test data. Each result is a real SeaMetrix run. Times are sample.</p>
      </aside>
    </div>
    <footer class="ce-foot"><div class="ce-actions"><button class="dk-btn" type="button" data-close>Cancel</button><button class="dk-btn dk-btn-primary ce-use" type="button"></button></div></footer>
    <div class="dk-pop ce-pop" hidden role="dialog" aria-label="Change setting"></div>
  </section>`;
document.body.appendChild(main);
const chipsEl = main.querySelector('.ce-chips');
const listEl = main.querySelector('.ce-list');
const pop = main.querySelector('.ce-pop');
const base = () => log.find((r) => r.id === shown).settings;
const changed = () => CHIPS.filter((c) => JSON.stringify(draft[c.key]) !== JSON.stringify(base()[c.key])).map((c) => c.key);

function renderChips() {
  const ch = changed();
  chipsEl.innerHTML = `${CHIPS.map((c) => `<button type="button" class="ce-chip${ch.includes(c.key) ? ' is-changed' : ''}" data-chip="${c.key}" aria-haspopup="dialog" aria-expanded="false">${ch.includes(c.key) ? '<i class="ce-dot" aria-hidden="true"></i>' : ''}${esc(c.label(draft))}<svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>`).join('')}
    <span class="ce-chips-end">
      ${ch.length ? `<button type="button" class="dk-link" data-reset>Undo</button>` : ''}
      <button type="button" class="dk-btn ${ch.length ? 'dk-btn-accent' : ''} ce-calc" ${busy ? 'disabled' : ''}>${busy ? 'Calculating' : ch.length ? `Calculate, ${ch.length} change${ch.length > 1 ? 's' : ''}` : 'Calculate'}</button>
    </span>`;
}

function renderLog() {
  const first = log[0].route.nm;
  main.querySelector('.ce-count').textContent = `${log.length}`;
  listEl.innerHTML = log.map((r) => `
    <li class="ce-row${r.id === picked ? ' is-picked' : ''}${r.id === shown ? ' is-shown' : ''}" data-id="${r.id}">
      <label class="ce-pick"><input type="radio" name="pick" value="${r.id}" ${r.id === picked ? 'checked' : ''}><span class="visually-hidden">Use result ${r.id}</span></label>
      <button type="button" class="ce-rowbtn" data-show="${r.id}" aria-pressed="${r.id === shown}">
        <span class="ce-row-top"><b class="tnum">${nm2(r.route.nm)}</b><span class="ce-time tnum">${r.at}</span></span>
        <span class="ce-row-what">${esc(r.route.title)}. ${esc(settingsSummary(r.settings))}</span>
        <span class="ce-row-meta tnum">${r.id === 1 ? 'First result' : changeText(r.route.nm - first) + ' than the first'}. SECA ${num2(r.route.secaNm)} NM. ${days2(r.route.nm, SAMPLE_SPEED_KN)} at ${SAMPLE_SPEED_KN} kn.</span>
        ${r.id === picked ? '<span class="ce-tag">Goes into the estimate</span>' : ''}
      </button>
    </li>`).join('') + (busy ? '<li class="ce-row is-busy"><span class="ce-skel"></span><span class="ce-skel ce-skel-s"></span></li>' : '');
  const p = log.find((r) => r.id === picked);
  main.querySelector('.ce-use').textContent = `Use result ${p.id}, ${nm2(p.route.nm)}`;
}

let map;
let ends = [];
function drawMap(fit) {
  if (!map) return;
  const cur = log.find((r) => r.id === shown);
  casedLine(map, 'shown', cur.route.pts, m.route, m, { width: 4, opacity: busy ? 0.3 : 1 });
  map.getSource('shown-hit')?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: cur.route.pts.map((q) => [q.lng, q.lat]) } });
  const pv = preview && preview !== shown ? log.find((r) => r.id === preview) : null;
  if (pv) casedLine(map, 'preview', pv.route.pts, m.alt, m, { width: 3, dash: [2, 1.5] });
  else removeLine(map, 'preview');
  ends.forEach((e) => e.remove());
  ends = portEnds(map, cur.route.pts, 'Mumbai', 'Rotterdam', m.route, { fromSide: 'e', toSide: 'w' });
  if (fit) map.fitBounds(boundsOf(cur.route.pts, ROUTES.suez.pts), { padding: 50, duration: 700 });
}

// ---- one-setting popovers
let openChip = null;
function chipForm(key) {
  if (key === 'nav') return `<div class="ce-radios">${NAV.map((n) => `<label class="dk-check"><input type="radio" name="v" value="${n.value}" ${draft.nav === n.value ? 'checked' : ''}><span>${n.label}</span></label>`).join('')}</div>`;
  if (key === 'piracy') return `<div class="ce-radios">${PIRACY.map((p) => `<label class="dk-check ce-wrap"><input type="radio" name="v" value="${p.value}" ${draft.piracy === p.value ? 'checked' : ''}><span><b>${esc(p.label)}</b><small>${esc(p.hint)}</small></span></label>`).join('')}</div>`;
  if (key === 'passages') return `<div class="ce-pass">${PASSAGES.map((p) => `<label class="dk-check"><input type="checkbox" name="v" value="${p.id}" ${draft.passages.includes(p.id) ? 'checked' : ''}><span>${esc(p.label)}</span></label>`).join('')}</div>`;
  const max = key === 'interval' ? 500 : 100;
  const unit = key === 'interval' ? 'NM' : '%';
  return `<label class="dk-field"><span>${{ interval: 'Great circle interval', seca: 'Avoid SECA areas', asl: 'ASL compliance' }[key]} (${unit})</span><input class="dk-input" name="v" type="number" min="0" max="${max}" step="${key === 'interval' ? 50 : 10}" value="${draft[key]}"></label>`;
}
function openPop(key, btn) {
  if (openChip === key) { closePop(); return; }
  openChip = key;
  chipsEl.querySelectorAll('[data-chip]').forEach((b) => b.setAttribute('aria-expanded', String(b === btn)));
  pop.innerHTML = chipForm(key);
  const host = main.querySelector('.ce-dialog').getBoundingClientRect();
  const r = btn.getBoundingClientRect();
  pop.hidden = false;
  pop.style.left = `${Math.min(r.left - host.left, host.width - pop.offsetWidth - 400)}px`;
  pop.style.top = `${r.bottom - host.top + 6}px`;
  pop.querySelector('input').focus();
}
function closePop(focus = true) {
  const k = openChip;
  pop.hidden = true; openChip = null;
  chipsEl.querySelectorAll('[data-chip]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  if (focus && k) chipsEl.querySelector(`[data-chip="${k}"]`)?.focus();
}
pop.addEventListener('change', () => {
  const vals = [...pop.querySelectorAll('[name=v]')];
  if (openChip === 'passages') draft.passages = vals.filter((v) => v.checked).map((v) => Number(v.value));
  else if (openChip === 'nav' || openChip === 'piracy') draft[openChip] = vals.find((v) => v.checked).value;
  else draft[openChip] = Math.max(0, Number(vals[0].value) || 0);
  const k = openChip;
  renderChips();
  chipsEl.querySelector(`[data-chip="${k}"]`).setAttribute('aria-expanded', 'true');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); closePop(); } }, true);
document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-chip]')) closePop(false); });

chipsEl.addEventListener('click', async (e) => {
  const chip = e.target.closest('[data-chip]');
  if (chip) { openPop(chip.dataset.chip, chip); return; }
  if (e.target.closest('[data-reset]')) { draft = structuredClone(base()); closePop(false); renderChips(); return; }
  if (e.target.closest('.ce-calc') && !busy) {
    closePop(false);
    busy = true; renderChips(); renderLog(); drawMap(false);
    await wait(900);
    const settings = structuredClone(draft);
    const id = log.length + 1;
    log.push({ id, at: `09:${String(15 + id).padStart(2, '0')}`, settings, route: routeFor(settings) });
    shown = id; busy = false;
    renderChips(); renderLog(); drawMap(true);
    listEl.querySelector(`[data-show="${id}"]`)?.focus({ preventScroll: true });
  }
});
listEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-show]');
  if (!b) return;
  shown = Number(b.dataset.show); preview = null;
  draft = structuredClone(log.find((r) => r.id === shown).settings);
  renderChips(); renderLog(); drawMap(true);
  listEl.querySelector(`[data-show="${shown}"]`)?.focus({ preventScroll: true });
});
listEl.addEventListener('change', (e) => { if (e.target.name === 'pick') { picked = Number(e.target.value); renderLog(); } });
listEl.addEventListener('mouseover', (e) => { const id = Number(e.target.closest('[data-id]')?.dataset.id) || null; if (id !== preview) { preview = id; drawMap(false); } });
listEl.addEventListener('mouseleave', () => { preview = null; drawMap(false); });
main.querySelector('.ce-use').addEventListener('click', (e) => {
  const p = log.find((r) => r.id === picked);
  e.target.textContent = `Saved ${num2(p.route.nm)} NM to leg 2`; e.target.classList.add('is-saved');
  setTimeout(() => { e.target.classList.remove('is-saved'); renderLog(); }, 1600);
});
closable(main, main.querySelector('.ce-dialog'), { onOpen: () => map?.resize() });

renderChips();
renderLog();
themedMap({ container: 'ce-map', style, bounds: boundsOf(ROUTES.suez.pts, ROUTES.cape.pts), padding: 50 }).then((mm) => {
  map = mm;
  drawMap(false);
  const tip = mapTip(map.getContainer());
  const id = hitLine(map, 'shown', log.find((r) => r.id === shown).route.pts);
  map.on('mousemove', id, (e) => { const r = log.find((x) => x.id === shown); tip.show(e.point.x, e.point.y, `Result ${r.id}: ${esc(r.route.title)}<small>${nm2(r.route.nm)}</small>`); map.getCanvas().style.cursor = 'default'; });
  map.on('mouseleave', id, () => tip.hide());
  markReady(map);
});
