// M4 option B: Compare routes. Up to three routes for the same leg sit side by side: each is drawn on the map and
// has a column in the table. "Add a route" and "Change" open the settings for one column; the column shows a
// calculating state, then its new figures. The user picks the column that goes into the estimate.
import {
  protoBar, themedMap, markReady, casedLine, removeLine, portEnds, boundsOf, domMarker, pointAt, hitLine, mapTip, closable,
  ROUTES, DEFAULT_SETTINGS, routeFor, settingsFields, readSettings, settingsSummary,
  nm2, num2, signedNm, days2, seaDays, SAMPLE_SPEED_KN, SAMPLE_TAG, esc, wait,
} from './map-distance-kit.js';
import './map-distance-compare.css';

const { style, state, m } = protoBar({
  decision: 'M4 Distance calculator', option: 'B', name: 'Compare routes',
  states: [['normal', 'Two routes'], ['three', 'Three routes'], ['cape', 'Cape picked']],
});

// Each column keeps its own look: colour plus line pattern, so the routes read apart without colour.
const LOOKS = [
  { color: m.route, dash: null },
  { color: m.alt, dash: [2.4, 1.6] },
  { color: m.alt2, dash: [0.2, 1.8] },
];
const S = (patch) => ({ ...DEFAULT_SETTINGS(), ...patch });
const noSuez = DEFAULT_SETTINGS().passages.filter((id) => id !== 7);
let cols = [
  { key: 'c1', settings: S({}) },
  { key: 'c2', settings: S({ passages: noSuez }) },
];
if (state !== 'normal') cols.push({ key: 'c3', settings: S({ seca: 100 }) });
cols.forEach((c, i) => Object.assign(c, LOOKS[i], { route: routeFor(c.settings) }));
let picked = state === 'cape' ? 'c2' : 'c1';
let hover = null;
let busy = null;
const BADGE_AT = { suez: 0.62, cape: 0.45, seca: 0.86 };
const nameOf = (c) => c.route.title;

const main = document.createElement('main');
main.className = 'dk-main cb-page';
main.innerHTML = `
  <section class="cb-dialog" role="dialog" aria-labelledby="cb-title">
    <header class="cb-head">
      <h1 id="cb-title">Route for leg 2</h1>
      <p class="cb-ports"><b>Mumbai (IND)</b> to <b>Rotterdam (NLD)</b></p>
      <button class="dk-btn dk-btn-ghost cb-close" type="button" aria-label="Close" data-close>&#x2715;</button>
    </header>
    <div class="cb-mapwrap"><div id="cb-map" class="cb-map" aria-label="Map of the routes"></div></div>
    <div class="cb-table-wrap"><table class="cb-table"></table></div>
    <footer class="cb-foot">
      <p class="dk-note"><b>Sample leg.</b> Mumbai to Rotterdam is not on an estimate in the test data. Every route here is a real SeaMetrix result.</p>
      <div class="cb-actions"><button class="dk-btn" type="button" data-close>Cancel</button><button class="dk-btn dk-btn-primary cb-use" type="button"></button></div>
    </footer>
    <form class="dk-pop cb-pop" hidden aria-label="Route settings"></form>
  </section>`;
document.body.appendChild(main);
const table = main.querySelector('.cb-table');
const pop = main.querySelector('.cb-pop');

const swatch = (c) => `<svg width="30" height="8" aria-hidden="true"><line x1="2" y1="4" x2="28" y2="4" stroke="${c.color}" stroke-width="3.5" stroke-linecap="round" ${c.dash ? `stroke-dasharray="${c.dash.map((d) => d * 3.5).join(' ')}"` : ''}/></svg>`;

function render() {
  const shortest = Math.min(...cols.map((c) => c.route.nm));
  const cls = (c) => `${c.key === picked ? 'is-picked' : ''}${c.key === busy ? ' is-busy' : ''}${c.key === hover ? ' is-hover' : ''}`;
  const dup = (c) => cols.find((o) => o !== c && o.route === c.route && cols.indexOf(o) < cols.indexOf(c));
  const rows = [
    ['Distance', (c) => `<b class="cb-big tnum">${nm2(c.route.nm)}</b>`],
    ['Against the shortest', (c) => (c.route.nm === shortest ? '<span class="cb-best">Shortest</span>' : `<span class="tnum">${signedNm(c.route.nm - shortest)}</span>`)],
    [`Sea days at ${SAMPLE_SPEED_KN} kn ${SAMPLE_TAG}`, (c) => `<span class="tnum">${days2(c.route.nm, SAMPLE_SPEED_KN)}</span>${c.route.nm === shortest ? '' : ` <small class="tnum">(+${num2(seaDays(c.route.nm - shortest, SAMPLE_SPEED_KN))})</small>`}`],
    ['Inside SECA', (c) => `<span class="tnum">${nm2(c.route.secaNm)}</span>`],
    ['Canals', (c) => (c.route.canals.length ? c.route.canals.join(', ') : 'None')],
    ['Settings', (c) => `<span class="cb-set">${esc(settingsSummary(c.settings))}</span>${dup(c) ? `<small class="cb-dup">Same line as ${esc(nameOf(dup(c)))}</small>` : ''}`],
  ];
  table.innerHTML = `
    <thead><tr><th scope="col" class="cb-rowhead"><span class="cb-th-note">${cols.length} of 3 routes</span></th>
      ${cols.map((c) => `<th scope="col" data-key="${c.key}" class="${cls(c)}">
        <div class="cb-th">
          <label class="cb-pick">
            <input type="radio" name="route" value="${c.key}" ${c.key === picked ? 'checked' : ''} ${c.key === busy ? 'disabled' : ''}>
            <span class="cb-pick-name">${swatch(c)}<b>${c.key === busy ? 'Calculating' : esc(nameOf(c))}</b></span>
            <span class="cb-pick-state">${c.key === picked ? 'Goes into the estimate' : 'Use this route'}</span>
          </label>
          <span class="cb-th-tools">
            <button class="dk-btn dk-btn-ghost dk-btn-sm" type="button" data-edit="${c.key}" aria-label="Change settings for ${esc(nameOf(c))}">Change</button>
            ${cols.length > 1 && c.key !== picked ? `<button class="dk-btn dk-btn-ghost dk-btn-sm cb-remove" type="button" data-remove="${c.key}" aria-label="Remove ${esc(nameOf(c))}">&#x2715;</button>` : ''}
          </span>
        </div></th>`).join('')}
      ${cols.length < 3 ? '<th scope="col" class="cb-add-col"><button class="dk-btn cb-add" type="button" data-edit="new">Add a route</button><small>Change one setting to compare</small></th>' : ''}
    </tr></thead>
    <tbody>${rows.map(([label, fn]) => `<tr><th scope="row" class="cb-rowhead">${label}</th>${cols.map((c) => `<td data-key="${c.key}" class="${cls(c)}">${c.key === busy ? '<span class="cb-skel"></span>' : fn(c)}</td>`).join('')}${cols.length < 3 ? '<td class="cb-add-col"></td>' : ''}</tr>`).join('')}</tbody>`;
  const p = cols.find((c) => c.key === picked);
  const use = main.querySelector('.cb-use');
  use.textContent = `Use this route, ${nm2(p.route.nm)}`;
  use.classList.remove('is-saved');
  use.disabled = Boolean(busy);
}

let map;
let tip;
const badges = {};
function drawRoutes() {
  if (!map) return;
  const order = [...cols].sort((a, b) => (a.key === picked) - (b.key === picked) || (a.key === hover) - (b.key === hover));
  for (const c of order) {
    const on = c.key === picked;
    const lift = c.key === hover;
    for (const id of [`r-${c.key}-casing`, `r-${c.key}`]) if (map.getLayer(id)) map.moveLayer(id);
    casedLine(map, `r-${c.key}`, c.route.pts, c.color, m, { width: on ? 4.5 : lift ? 4 : 3, dash: c.dash, opacity: c.key === busy ? 0.25 : on || lift || !hover ? 1 : 0.5 });
    if (!map.getLayer(`r-${c.key}-hit`)) bindHit(c);
    else map.getSource(`r-${c.key}-hit`).setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c.route.pts.map((p) => [p.lng, p.lat]) } });
    badges[c.key]?.marker.remove();
    const right = c.route.id === 'seca';
    badges[c.key] = domMarker(map, pointAt(c.route.pts, BADGE_AT[c.route.id] ?? 0.5),
      `<span class="cb-badge" style="--c:${c.color}">${c.key === busy ? 'Calculating' : esc(nameOf(c))}<small class="tnum">${c.key === busy ? 'New settings' : `${num2(c.route.nm)} NM`}</small></span>`,
      `cb-badge-root${on ? ' is-picked' : ''}${lift ? ' is-hover' : ''}`, { anchor: right ? 'right' : 'left', offset: right ? [-12, 0] : [12, 0] });
  }
  for (const id of Object.keys(badges)) if (!cols.find((c) => c.key === id)) { badges[id].marker.remove(); delete badges[id]; }
}
function bindHit(c) {
  const id = hitLine(map, `r-${c.key}`, c.route.pts);
  map.on('mousemove', id, (e) => {
    const col = cols.find((x) => x.key === c.key);
    if (!col) return;
    map.getCanvas().style.cursor = 'pointer';
    tip.show(e.point.x, e.point.y, `${esc(nameOf(col))}<small>${nm2(col.route.nm)}${col.key === picked ? '. Goes into the estimate' : '. Click to use this route'}</small>`);
    setHover(col.key);
  });
  map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; tip.hide(); setHover(null); });
  map.on('click', id, () => { if (cols.find((x) => x.key === c.key) && busy !== c.key) { picked = c.key; render(); drawRoutes(); } });
}
function setHover(key) { if (key !== hover) { hover = key; render(); drawRoutes(); } }

// ---- settings popover for one column
let editing = null;
function openPop(key, anchor) {
  editing = key;
  const col = cols.find((c) => c.key === key);
  pop.innerHTML = `
    <h2 class="cb-pop-title">${col ? `Change ${esc(nameOf(col))}` : 'Add a route'}</h2>
    ${settingsFields(col ? col.settings : DEFAULT_SETTINGS())}
    <div class="cb-pop-actions"><button class="dk-btn" type="button" data-cancel>Cancel</button><button class="dk-btn dk-btn-primary" type="submit">Calculate</button></div>`;
  const r = anchor.getBoundingClientRect();
  const host = main.querySelector('.cb-dialog').getBoundingClientRect();
  pop.hidden = false;
  pop.style.left = `${Math.max(12, Math.min(r.right - host.left - pop.offsetWidth, host.width - pop.offsetWidth - 12))}px`;
  pop.style.top = `${Math.max(12, r.top - host.top - pop.offsetHeight - 8)}px`;
  pop.querySelector('select, input').focus();
}
function closePop() { const k = editing; pop.hidden = true; editing = null; table.querySelector(`[data-edit="${k}"]`)?.focus(); }
pop.addEventListener('click', (e) => { if (e.target.closest('[data-cancel]')) closePop(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); closePop(); } }, true);
document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-edit]')) closePop(); });
pop.addEventListener('submit', async (e) => {
  e.preventDefault();
  let col = cols.find((c) => c.key === editing);
  const settings = readSettings(pop, col ? col.settings : DEFAULT_SETTINGS());
  pop.hidden = true; editing = null;
  if (!col) {
    col = { key: `c${cols.length + 1}${Date.now() % 1000}`, settings, route: routeFor(settings), ...LOOKS.find((l) => !cols.some((c) => c.color === l.color)) };
    cols.push(col);
  }
  col.settings = settings;
  busy = col.key;
  render(); drawRoutes();
  await wait(900);
  col.route = routeFor(settings);
  busy = null;
  render(); drawRoutes();
});

table.addEventListener('click', (e) => {
  const edit = e.target.closest('[data-edit]');
  if (edit) { openPop(edit.dataset.edit, edit); return; }
  const rm = e.target.closest('[data-remove]');
  if (rm) {
    cols = cols.filter((c) => c.key !== rm.dataset.remove);
    for (const l of [`r-${rm.dataset.remove}`, `r-${rm.dataset.remove}-hit`]) removeLine(map, l);
    hover = null; render(); drawRoutes();
    return;
  }
  const th = e.target.closest('th[data-key]');
  if (th && !e.target.closest('button, input') && busy !== th.dataset.key) { picked = th.dataset.key; render(); drawRoutes(); }
});
table.addEventListener('change', (e) => { if (e.target.name === 'route') { picked = e.target.value; render(); drawRoutes(); table.querySelector(`input[value="${picked}"]`)?.focus(); } });
table.addEventListener('mouseover', (e) => setHover(e.target.closest('[data-key]')?.dataset.key || null));
table.addEventListener('mouseleave', () => setHover(null));
main.querySelector('.cb-use').addEventListener('click', (e) => {
  const p = cols.find((c) => c.key === picked);
  e.target.textContent = `Saved ${num2(p.route.nm)} NM to leg 2`;
  e.target.classList.add('is-saved');
  setTimeout(render, 1600);
});
closable(main, main.querySelector('.cb-dialog'), { onOpen: () => map?.resize() });

render();
themedMap({ container: 'cb-map', style, bounds: boundsOf(ROUTES.suez.pts, ROUTES.cape.pts), padding: { top: 30, bottom: 30, left: 60, right: 60 } }).then((mm) => {
  map = mm;
  tip = mapTip(map.getContainer());
  portEnds(map, ROUTES.suez.pts, 'Mumbai', 'Rotterdam', m.ink, { fromSide: 'e', toSide: 'w' });
  drawRoutes();
  markReady(map);
});
