// M4 option D: In the leg row. No popup. Each leg row on the estimate shows its distance, a small route drawing
// and its canals. "Route" opens the row in place: a map and the settings, with Calculate. A changed setting marks
// the row's distance as out of date until it is calculated again.
import {
  protoBar, themedMap, markReady, casedLine, portEnds, boundsOf, routeThumb, nmBetween, closestOnRoute,
  ROUTES, PASSAGES, PIRACY, NAV, DEFAULT_SETTINGS, settingsSummary, MARKS,
  nm2, num2, SAMPLE_TAG, esc, wait,
} from './map-distance-kit.js';
import './map-distance-inline.css';

const { style, state, m } = protoBar({
  decision: 'M4 Distance calculator', option: 'D', name: 'In the leg row',
  states: [['normal', 'Rows'], ['open', 'Leg 2 open'], ['changed', 'Setting changed']],
});

const lineNm = (pts) => pts.slice(1).reduce((s, p, i) => s + nmBetween(pts[i], p), 0);
// Leg 1 has no stored route line in the test data: the drawing is a sample. Its distance is the estimate's.
const KANDLA = [[23.0, 70.2], [22.75, 69.95], [22.55, 69.3], [22.3, 68.85], [21.6, 68.95], [20.7, 70.0], [19.9, 71.4], [19.2, 72.45], [18.95, 72.83]].map(([lat, lng]) => ({ lat, lng }));
// Leg 3 is a sample new leg. Its line joins the real Mumbai to Rotterdam route at the Gulf of Suez.
const join = closestOnRoute(ROUTES.suez.pts, { lat: 27.6, lng: 33.95 });
const joinAt = ROUTES.suez.pts.findIndex((p) => Math.abs(p.lat - join.lat) < 0.6 && Math.abs(p.lng - join.lng) < 0.6);
const AQABA_RTM = [{ lat: 29.52, lng: 35.0 }, { lat: 29.0, lng: 34.85 }, { lat: 28.3, lng: 34.62 }, { lat: 27.97, lng: 34.45 }, { lat: 27.72, lng: 34.2 }, ...ROUTES.suez.pts.slice(Math.max(joinAt, 0))];

const legs = [
  { n: 1, kind: 'Ballast', from: 'Kandla (IND)', to: 'Mumbai (IND)', nm: 446.439, secaNm: 0, days: 1.5, canals: [], pts: KANDLA, sampleLine: true, calculated: true },
  { n: 2, kind: 'Laden', from: 'Mumbai (IND)', to: 'Aqaba (JOR)', nm: ROUTES.aqaba.nm, secaNm: 0, days: 9.48, canals: [], pts: ROUTES.aqaba.pts, calculated: true },
  { n: 3, kind: 'Laden', from: 'Aqaba (JOR)', to: 'Rotterdam (NLD)', nm: lineNm(AQABA_RTM), secaNm: null, days: null, canals: ['Suez Canal'], pts: AQABA_RTM, sampleLeg: true, calculated: false },
];
legs.forEach((l) => { l.applied = DEFAULT_SETTINGS(); l.draft = DEFAULT_SETTINGS(); });
let open = state === 'normal' ? null : 2;
if (state === 'changed') legs[1].draft.piracy = '10004';
const stale = (l) => JSON.stringify(l.draft) !== JSON.stringify(l.applied);

const main = document.createElement('main');
main.className = 'dk-main ci-page';
main.innerHTML = `
  <div class="ci-wrap">
    <header class="ci-pagehead">
      <h1>Spot Estimate 39</h1>
      <p>Port rotation. Distances and sea days for legs 1 and 2 are the estimate's saved values.</p>
    </header>
    <section class="ci-card" aria-label="Port rotation">
      <table class="ci-table">
        <thead><tr>
          <th scope="col" class="ci-n">Leg</th><th scope="col">From</th><th scope="col">To</th><th scope="col" class="ci-thumbcol">Route</th>
          <th scope="col" class="ci-num">Distance</th><th scope="col" class="ci-num">Inside SECA</th><th scope="col" class="ci-num">Sea days</th><th scope="col">Canals</th><th scope="col" class="ci-act"><span class="visually-hidden">Actions</span></th>
        </tr></thead>
        <tbody></tbody>
        <tfoot><tr><th scope="row" colspan="4">Total</th><td class="ci-num tnum ci-total"></td><td class="ci-num tnum">0.00 NM</td><td class="ci-num tnum ci-totdays"></td><td colspan="2"></td></tr></tfoot>
      </table>
    </section>
    <p class="dk-note ci-foot"><b>Sample data.</b> Leg 1's line is drawn by hand (its distance is real). Leg 3 is a sample new leg; its line joins the real Mumbai to Rotterdam route at the Gulf of Suez. After a setting change on leg 2 this prototype shows the route SeaMetrix gave with no Somalia avoidance, which is the same 2,924.96 NM.</p>
  </div>`;
document.body.appendChild(main);
const tbody = main.querySelector('tbody');

function calcRow(l) {
  const old = stale(l);
  return `${old ? '<p class="ci-stale" role="status"><b>Settings changed.</b> The distance in the row is for the old settings.</p>' : `<p class="ci-ok">${esc(settingsSummary(l.applied))}. The row shows this result.</p>`}
    <div class="ci-btns">${old ? '<button class="dk-link" type="button" data-undo>Undo</button>' : ''}<button class="dk-btn ${old ? 'dk-btn-accent' : ''}" type="submit">${old ? 'Calculate with new settings' : 'Calculate again'}</button></div>`;
}
function rowHtml(l) {
  const isOpen = open === l.n;
  const old = stale(l);
  const color = l.n === 1 ? m.leg : m.route;
  const dist = !l.calculated
    ? `<span class="ci-empty">Not calculated</span>`
    : `<span class="tnum ${old ? 'ci-old' : ''}">${nm2(l.nm)}</span>${l.sampleLeg ? SAMPLE_TAG : ''}${old ? '<span class="ci-chip">Out of date</span>' : ''}`;
  return `
    <tr class="ci-row${isOpen ? ' is-open' : ''}" data-leg="${l.n}">
      <th scope="row" class="ci-n"><span class="ci-legn">${l.n}</span><small>${l.kind}</small></th>
      <td><b>${esc(l.from)}</b></td>
      <td><b>${esc(l.to)}</b></td>
      <td class="ci-thumbcol">${l.calculated ? routeThumb(l.pts, color, 104, 40, 8, m) : '<span class="ci-thumb-empty" aria-hidden="true"></span>'}${l.sampleLine ? '<small class="ci-sline">Sample line</small>' : ''}</td>
      <td class="ci-num">${dist}</td>
      <td class="ci-num tnum">${l.calculated && l.secaNm != null ? nm2(l.secaNm) : '<span class="ci-dash">-</span>'}</td>
      <td class="ci-num tnum">${l.days != null ? `${num2(l.days)}` : '<span class="ci-dash">-</span>'}</td>
      <td>${l.calculated ? (l.canals.length ? l.canals.join(', ') : 'None') : '<span class="ci-dash">-</span>'}</td>
      <td class="ci-act">${l.calculated
        ? `<button class="dk-btn dk-btn-sm ci-toggle" type="button" aria-expanded="${isOpen}" aria-controls="ci-panel-${l.n}">${isOpen ? 'Close' : 'Route'}<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>`
        : `<button class="dk-btn dk-btn-sm dk-btn-primary ci-calc-new" type="button">Calculate</button>`}</td>
    </tr>
    ${isOpen ? `<tr class="ci-panelrow"><td colspan="9"><div class="ci-panel" id="ci-panel-${l.n}">
      <div class="ci-mapbox"><div id="ci-map" class="ci-map" aria-label="Route map for leg ${l.n}"></div></div>
      <form class="ci-settings" aria-label="Route settings for leg ${l.n}">
        <div class="ci-srow">
          <div class="dk-field"><span>Method</span><div class="ci-seg" role="radiogroup" aria-label="Method">${NAV.map((n) => `<label><input type="radio" name="nav" value="${n.value}" ${l.draft.nav === n.value ? 'checked' : ''}><span>${n.label}</span></label>`).join('')}</div></div>
          <label class="dk-field"><span>Interval (NM)</span><input class="dk-input" name="interval" type="number" min="0" max="500" value="${l.draft.interval}"></label>
        </div>
        <div class="ci-srow">
          <label class="dk-field"><span>Avoid SECA (%)</span><input class="dk-input" name="seca" type="number" min="0" max="100" step="10" value="${l.draft.seca}"></label>
          <label class="dk-field"><span>ASL compliance (%)</span><input class="dk-input" name="asl" type="number" min="0" max="100" step="10" value="${l.draft.asl}"></label>
        </div>
        <label class="dk-field"><span>Piracy, off Somalia</span><select class="dk-select" name="piracy">${PIRACY.map((p) => `<option value="${p.value}" ${l.draft.piracy === p.value ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
        <details class="ci-pass"><summary>Passages allowed: <b>${l.draft.passages.length} of ${PASSAGES.length}</b></summary>
          <div class="ci-passgrid">${PASSAGES.map((p) => `<label class="dk-check"><input type="checkbox" name="pass" value="${p.id}" ${l.draft.passages.includes(p.id) ? 'checked' : ''}><span>${esc(p.label)}</span></label>`).join('')}</div></details>
        <div class="ci-calcrow">${calcRow(l)}</div>
      </form>
    </div></td></tr>` : ''}`;
}

let map = null;
function render(focusSel) {
  if (map) { map.remove(); map = null; window.__map = null; }
  tbody.innerHTML = legs.map(rowHtml).join('');
  const calc = legs.filter((l) => l.calculated);
  main.querySelector('.ci-total').innerHTML = `${nm2(calc.reduce((s, l) => s + l.nm, 0))}${calc.some((l) => l.sampleLeg) ? SAMPLE_TAG : ''}`;
  main.querySelector('.ci-totdays').textContent = num2(legs.reduce((s, l) => s + (l.days || 0), 0));
  if (focusSel) main.querySelector(focusSel)?.focus();
  const l = legs.find((x) => x.n === open);
  if (!l) { window.__mapReady = true; return; }
  window.__mapReady = false;
  themedMap({ container: 'ci-map', style, bounds: boundsOf(l.pts), padding: 50 }).then((mm) => {
    map = mm;
    casedLine(map, 'route', l.pts, l.n === 1 ? m.leg : m.route, m, { width: 3.5, opacity: stale(l) ? 0.4 : 1 });
    const [a, b] = [l.from.replace(/ \(.*/, ''), l.to.replace(/ \(.*/, '')];
    portEnds(map, l.pts, a, b, l.n === 1 ? m.leg : m.route, { fromSide: l.n === 2 ? 's' : 'e', toSide: l.n === 3 ? 'e' : 'w' });
    markReady(map);
  });
}

tbody.addEventListener('click', async (e) => {
  const row = e.target.closest('tr[data-leg]');
  const t = e.target.closest('.ci-toggle');
  if (t) { const n = Number(row.dataset.leg); open = open === n ? null : n; render(`tr[data-leg="${n}"] .ci-toggle`); return; }
  if (e.target.closest('.ci-calc-new')) {
    const l = legs.find((x) => x.n === Number(row.dataset.leg));
    e.target.closest('button').textContent = 'Calculating';
    e.target.closest('button').disabled = true;
    row.classList.add('is-busy');
    await wait(900);
    l.calculated = true; l.secaNm = 0; open = l.n;
    render(`tr[data-leg="${l.n}"] .ci-toggle`);
    return;
  }
  if (e.target.closest('[data-undo]')) { const l = legs.find((x) => x.n === open); l.draft = structuredClone(l.applied); render(); }
  // Clicking anywhere else on a calculated row opens or closes it, like the Route button.
  if (row && !e.target.closest('button, a, input') && legs.find((x) => x.n === Number(row.dataset.leg)).calculated) {
    const n = Number(row.dataset.leg); open = open === n ? null : n; render();
  }
});
tbody.addEventListener('change', (e) => {
  const form = e.target.closest('.ci-settings');
  if (!form) return;
  const l = legs.find((x) => x.n === open);
  const f = new FormData(form);
  l.draft = { nav: f.get('nav'), interval: Number(f.get('interval')) || 0, seca: Number(f.get('seca')) || 0, asl: Number(f.get('asl')) || 0, piracy: f.get('piracy') ?? '', passages: f.getAll('pass').map(Number) };
  // Update only the row and the status line, so the map and the form keep their state and focus.
  const tmp = document.createElement('tbody');
  tmp.innerHTML = rowHtml({ ...l, n: l.n });
  main.querySelector(`tr[data-leg="${l.n}"]`).replaceWith(tmp.querySelector('tr[data-leg]'));
  form.querySelector('.ci-calcrow').innerHTML = calcRow(l);
  form.querySelector('.ci-pass summary b').textContent = `${l.draft.passages.length} of ${PASSAGES.length}`;
  if (map) casedLine(map, 'route', l.pts, l.n === 1 ? m.leg : m.route, m, { width: 3.5, opacity: stale(l) ? 0.4 : 1 });
});
tbody.addEventListener('submit', async (e) => {
  e.preventDefault();
  const l = legs.find((x) => x.n === open);
  const btn = e.target.querySelector('[type=submit]');
  btn.textContent = 'Calculating'; btn.disabled = true;
  main.querySelector(`tr[data-leg="${l.n}"]`).classList.add('is-busy');
  await wait(900);
  l.applied = structuredClone(l.draft);
  render(`tr[data-leg="${l.n}"] .ci-toggle`);
});
// Escape closes the open row and puts focus back on its button.
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && open != null) { const n = open; open = null; render(`tr[data-leg="${n}"] .ci-toggle`); }
});

render();
