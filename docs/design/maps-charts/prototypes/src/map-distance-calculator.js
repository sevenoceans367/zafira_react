// M4 option A: Calculator panel. Settings in a compact column, the result pinned above the map, and an explicit
// Calculate button. Changing a setting marks the result as out of date until Calculate runs again.
import {
  protoBar, themedMap, closable, markReady, casedLine, portEnds, boundsOf, ROUTES, PASSAGES, REGIONS, PIRACY, NAV, DEFAULT_SETTINGS,
  routeFor, nm2, changeText, days2, SAMPLE_SPEED_KN, SAMPLE_TAG, esc, wait,
} from './map-distance-kit.js';
import './map-distance-calculator.css';

const { style, state, m } = protoBar({
  decision: 'M4 Distance calculator', option: 'A', name: 'Calculator panel',
  states: [['normal', 'Result'], ['changed', 'Settings changed']],
});

// `applied` = settings the shown result was calculated with; `draft` = what the form says now.
let applied = DEFAULT_SETTINGS();
let draft = DEFAULT_SETTINGS();
let result = routeFor(applied);
let previous = null;
if (state === 'changed') draft.passages = draft.passages.filter((id) => id !== 7);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const changedKeys = () => Object.keys(draft).filter((k) => JSON.stringify(draft[k]) !== JSON.stringify(applied[k]));

const main = document.createElement('main');
main.className = 'dk-main ca-page';
main.innerHTML = `
  <section class="ca-dialog" role="dialog" aria-labelledby="ca-title">
    <header class="ca-head">
      <h1 id="ca-title">Route for leg 2</h1>
      <div class="ca-ports">
        <div class="dk-port-box"><small>From</small><b>Mumbai (IND)</b></div>
        <span class="ca-arrow" aria-hidden="true"></span>
        <div class="dk-port-box"><small>To</small><b>Rotterdam (NLD)</b></div>
      </div>
      <button class="dk-btn dk-btn-ghost ca-close" type="button" aria-label="Close" data-close>&#x2715;</button>
    </header>
    <div class="ca-body">
      <form class="ca-settings" aria-label="Route settings"></form>
      <div class="ca-right">
        <div class="ca-result" aria-live="polite"></div>
        <div class="ca-mapwrap"><div id="ca-map" class="ca-map" aria-label="Route map"></div><div class="ca-busy" hidden>Calculating route</div></div>
      </div>
    </div>
    <footer class="ca-foot">
      <p class="dk-note"><b>Sample leg.</b> Mumbai to Rotterdam is not on an estimate in the test data. The routes and distances are real SeaMetrix results.</p>
      <div class="ca-actions"><button class="dk-btn" type="button" data-close>Cancel</button><button class="dk-btn dk-btn-primary ca-use" type="button"></button></div>
    </footer>
  </section>`;
document.body.appendChild(main);

const form = main.querySelector('.ca-settings');
const resultEl = main.querySelector('.ca-result');
const useBtn = main.querySelector('.ca-use');

function renderForm() {
  const changed = changedKeys();
  const dot = (k) => (changed.includes(k) ? '<i class="ca-dot" title="Changed since the last calculation"></i>' : '');
  const byRegion = REGIONS.map((r) => [r, PASSAGES.filter((p) => p.region === r)]);
  form.innerHTML = `
    <fieldset class="ca-group">
      <legend>Navigation ${dot('nav')}${dot('interval')}</legend>
      <div class="ca-row2">
        <div class="dk-field"><span>Method</span><div class="ca-seg" role="radiogroup" aria-label="Navigation method">${NAV.map((n) => `<label><input type="radio" name="nav" value="${n.value}" ${draft.nav === n.value ? 'checked' : ''}><span>${n.label}</span></label>`).join('')}</div></div>
        <label class="dk-field"><span>Interval (NM)</span><input class="dk-input" name="interval" type="number" min="0" max="500" value="${draft.interval}" ${draft.nav !== '1' ? 'disabled' : ''}></label>
      </div>
    </fieldset>
    <fieldset class="ca-group">
      <legend>Avoid ${dot('seca')}${dot('asl')}${dot('piracy')}</legend>
      <div class="ca-row2">
        <label class="dk-field"><span>SECA areas (%)</span><input class="dk-input" name="seca" type="number" min="0" max="100" value="${draft.seca}"></label>
        <label class="dk-field"><span>ASL compliance (%)</span><input class="dk-input" name="asl" type="number" min="0" max="100" value="${draft.asl}"></label>
      </div>
      <label class="dk-field"><span>Piracy, off Somalia</span><select class="dk-select" name="piracy">${PIRACY.map((p) => `<option value="${p.value}" ${draft.piracy === p.value ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select><small class="ca-hint">${esc(PIRACY.find((p) => p.value === draft.piracy).hint)}</small></label>
    </fieldset>
    <fieldset class="ca-group ca-pass">
      <legend>Passages allowed ${dot('passages')}<span class="ca-count tnum">${draft.passages.length} of ${PASSAGES.length}</span></legend>
      <div class="ca-pass-grid">${byRegion.map(([r, list]) => `
        <div class="ca-region"><h3>${esc(r)}</h3>${list.map((p) => `<label class="dk-check"><input type="checkbox" name="pass" value="${p.id}" ${draft.passages.includes(p.id) ? 'checked' : ''}><span>${esc(p.label)}</span></label>`).join('')}</div>`).join('')}
      </div>
    </fieldset>
    <div class="ca-calc">
      <button class="dk-btn ${changed.length ? 'dk-btn-accent' : ''} ca-calc-btn" type="submit">${changed.length ? 'Calculate with new settings' : 'Calculate again'}</button>
      ${changed.length ? `<button class="dk-link ca-reset" type="button">Undo changes</button>` : ''}
    </div>`;
}

function renderResult() {
  const stale = !same(draft, applied);
  const r = result;
  resultEl.classList.toggle('is-stale', stale);
  resultEl.innerHTML = `
    ${stale ? `<div class="ca-stale" role="status"><b>Settings changed.</b> These figures are for the old settings. Calculate to update them.</div>` : ''}
    <dl class="ca-figs">
      <div class="ca-fig ca-main"><dt>Distance</dt><dd class="tnum">${nm2(r.nm)}</dd>${previous ? `<span class="ca-delta tnum">${((t) => (t === 'Same distance' ? 'Same distance as the last result' : `${t} than the last result`))(changeText(r.nm - previous.nm))}</span>` : `<span class="ca-delta">${esc(r.title)}</span>`}</div>
      <div class="ca-fig"><dt>Sea days at ${SAMPLE_SPEED_KN} kn ${SAMPLE_TAG}</dt><dd class="tnum">${days2(r.nm, SAMPLE_SPEED_KN)}</dd></div>
      <div class="ca-fig"><dt>Inside SECA</dt><dd class="tnum">${nm2(r.secaNm)}</dd></div>
      <div class="ca-fig"><dt>Canals</dt><dd>${r.canals.length ? r.canals.join(', ') : 'None'}</dd></div>
    </dl>`;
  useBtn.textContent = `Use ${nm2(r.nm)}`;
  useBtn.classList.remove('is-saved');
  useBtn.disabled = stale;
  useBtn.title = stale ? 'Calculate first: the settings changed' : '';
}

let map;
let ends = [];
function drawRoute(fit) {
  const stale = !same(draft, applied);
  casedLine(map, 'route', result.pts, m.route, m, { width: 3.5, opacity: stale ? 0.4 : 1 });
  ends.forEach((e) => e.remove());
  ends = portEnds(map, result.pts, 'Mumbai', 'Rotterdam', m.route, { fromSide: 'e', toSide: 'w' });
  if (fit) map.fitBounds(boundsOf(ROUTES.suez.pts, ROUTES.cape.pts), { padding: { top: 40, bottom: 40, left: 40, right: 40 }, duration: fit === 'animate' ? 700 : 0 });
}

function readForm() {
  const f = new FormData(form);
  draft = {
    nav: f.get('nav') || draft.nav,
    interval: Number(f.get('interval') ?? draft.interval) || 0,
    seca: Math.min(100, Math.max(0, Number(f.get('seca')) || 0)),
    asl: Math.min(100, Math.max(0, Number(f.get('asl')) || 0)),
    piracy: f.get('piracy') ?? '',
    passages: f.getAll('pass').map(Number),
  };
}
function refresh() { renderForm(); renderResult(); if (map) drawRoute(false); }
form.addEventListener('change', () => { readForm(); refresh(); });
form.addEventListener('click', (e) => {
  if (e.target.closest('.ca-reset')) { draft = structuredClone(applied); refresh(); }
});
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const busy = main.querySelector('.ca-busy');
  const btn = form.querySelector('.ca-calc-btn');
  btn.disabled = true; btn.textContent = 'Calculating';
  busy.hidden = false;
  await wait(700);
  previous = result;
  applied = structuredClone(draft);
  result = routeFor(applied);
  if (result === previous) previous = null;
  busy.hidden = true;
  refresh();
  drawRoute('animate');
});

useBtn.addEventListener('click', () => {
  useBtn.textContent = `Saved ${nm2(result.nm)} to leg 2`;
  useBtn.classList.add('is-saved');
  setTimeout(renderResult, 1600);
});
closable(main, main.querySelector('.ca-dialog'), { onOpen: () => map?.resize() });

renderForm();
renderResult();
themedMap({ container: 'ca-map', style, bounds: boundsOf(ROUTES.suez.pts, ROUTES.cape.pts), padding: 40 }).then((mm) => {
  map = mm;
  drawRoute(false);
  markReady(map);
});
