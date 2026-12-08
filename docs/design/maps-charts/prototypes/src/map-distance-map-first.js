// M4 option C: Map first. The map fills the popup. Ports sit in a floating bar, the canals and straits are buttons
// on the map (click to allow or block one), and the result is a bar along the bottom. A change recalculates at
// once, with Undo; there is no separate Calculate step.
import {
  protoBar, themedMap, markReady, casedLine, portEnds, boundsOf, domMarker, closable, mapTip,
  ROUTES, PASSAGES, DEFAULT_SETTINGS, routeFor, settingsFields, readSettings, settingsSummary,
  nm2, changeText, days2, SAMPLE_SPEED_KN, SAMPLE_TAG, esc, wait,
} from './map-distance-kit.js';
import './map-distance-map-first.css';

const { style, state, m } = protoBar({
  decision: 'M4 Distance calculator', option: 'C', name: 'Map first',
  states: [['normal', 'Result'], ['blocked', 'Suez blocked']],
});

let settings = DEFAULT_SETTINGS();
if (state === 'blocked') settings.passages = settings.passages.filter((id) => id !== 7);
let result = routeFor(settings);
let before = state === 'blocked' ? { settings: DEFAULT_SETTINGS(), result: ROUTES.suez, what: 'Suez Canal blocked' } : null;
let busy = false;

const main = document.createElement('main');
main.className = 'dk-main cc-page';
main.innerHTML = `
  <section class="cc-dialog" role="dialog" aria-label="Route for leg 2">
    <div id="cc-map" class="cc-map" aria-label="Route map. Canals and straits are buttons."></div>
    <div class="cc-top">
      <div class="cc-search" role="group" aria-label="Ports">
        <span class="cc-leg">Leg 2</span>
        <label class="cc-port"><span>From</span><input class="cc-input" value="Mumbai (IND)" aria-label="From port"></label>
        <button class="cc-swap" type="button" aria-label="Swap ports" title="Swap ports"><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 5h9m0 0-2.5-2.5M12 5l-2.5 2.5M13 11H4m0 0 2.5-2.5M4 11l2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <label class="cc-port"><span>To</span><input class="cc-input" value="Rotterdam (NLD)" aria-label="To port"></label>
        <button class="dk-btn cc-more" type="button" aria-expanded="false" aria-controls="cc-pop">Settings</button>
      </div>
      <button class="dk-btn cc-close" type="button" aria-label="Close" data-close>&#x2715;</button>
      <form class="dk-pop cc-pop" id="cc-pop" hidden aria-label="More settings"></form>
    </div>
    <div class="cc-hint" role="note">Click a canal or strait to block it. The route updates at once.</div>
    <div class="cc-off"></div>
    <footer class="cc-bar" aria-live="polite"></footer>
  </section>`;
document.body.appendChild(main);
const bar = main.querySelector('.cc-bar');
const pop = main.querySelector('.cc-pop');
const moreBtn = main.querySelector('.cc-more');

function renderBar() {
  const r = result;
  bar.classList.toggle('is-busy', busy);
  bar.innerHTML = `
    <div class="cc-progress" aria-hidden="true"></div>
    <div class="cc-figs">
      <div class="cc-fig cc-main"><span>${busy ? 'Calculating' : 'Distance'}</span><b class="tnum">${nm2(r.nm)}</b></div>
      <div class="cc-fig"><span>Sea days at ${SAMPLE_SPEED_KN} kn ${SAMPLE_TAG}</span><b class="tnum">${days2(r.nm, SAMPLE_SPEED_KN)}</b></div>
      <div class="cc-fig"><span>Inside SECA</span><b class="tnum">${nm2(r.secaNm)}</b></div>
      <div class="cc-fig"><span>Canals</span><b>${r.canals.length ? r.canals.join(', ') : 'None'}</b></div>
    </div>
    <div class="cc-change">${busy ? `<span>${esc(busy)}</span>` : before ? `<span><b>${esc(before.what)}.</b> ${changeText(r.nm - before.result.nm)}.</span><button class="dk-link" type="button" data-undo>Undo</button>` : `<span>${esc(settingsSummary(settings))}</span>`}</div>
    <div class="cc-actions"><button class="dk-btn dk-btn-primary cc-use" type="button" ${busy ? 'disabled' : ''}>Use ${nm2(r.nm)}</button></div>`;
}

let map;
let ends = [];
const pins = {};
function draw(fit) {
  casedLine(map, 'route', result.pts, m.route, m, { width: 4, opacity: busy ? 0.3 : 1 });
  if (fit) map.fitBounds(boundsOf(result.pts, ROUTES.suez.pts), { padding: { top: 110, bottom: 130, left: 80, right: 80 }, duration: 800 });
  ends.forEach((e) => e.remove());
  ends = portEnds(map, result.pts, 'Mumbai', 'Rotterdam', m.route, { fromSide: 'e', toSide: 'w' });
  const onRoute = new Set(result.id === 'cape' ? [] : [7]);
  for (const p of PASSAGES) {
    const el = pins[p.id];
    if (!el) continue;
    const blocked = !settings.passages.includes(p.id);
    el.classList.toggle('is-blocked', blocked);
    el.classList.toggle('is-on', onRoute.has(p.id));
    const btn = el.querySelector('button');
    btn.setAttribute('aria-pressed', String(blocked));
    btn.setAttribute('aria-label', `${p.label}: ${blocked ? 'blocked' : 'allowed'}${onRoute.has(p.id) ? ', on this route' : ''}. Click to ${blocked ? 'allow' : 'block'}.`);
  }
  renderOff();
}

// Passages outside the current view are listed in a chip, so none is hidden.
function renderOff() {
  if (!map) return;
  // A pin counts as on the map only when its label fits inside the view; the rest go in the list.
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const inView = (p) => { const pt = map.project([p.lng, p.lat]); return pt.x > 150 && pt.x < w - 150 && pt.y > 40 && pt.y < h - 110; };
  for (const p of PASSAGES) if (pins[p.id]) pins[p.id].hidden = !inView(p);
  const off = PASSAGES.filter((p) => !inView(p));
  const blockedOff = off.filter((p) => !settings.passages.includes(p.id)).length;
  main.querySelector('.cc-off').innerHTML = off.length ? `<details class="cc-offlist"><summary>${off.length} more passages off this map${blockedOff ? `, ${blockedOff} blocked` : ', all allowed'}</summary>
    <div class="cc-offgrid">${off.map((p) => `<label class="dk-check"><input type="checkbox" value="${p.id}" ${settings.passages.includes(p.id) ? 'checked' : ''}><span>${esc(p.label)}</span></label>`).join('')}</div></details>` : '';
}

async function apply(next, what) {
  const prev = { settings, result, what };
  settings = next;
  busy = `Calculating the route: ${what.toLowerCase()}`;
  renderBar(); draw(false);
  await wait(800);
  result = routeFor(settings);
  busy = false;
  before = prev;
  renderBar(); draw(result !== prev.result);
}

function togglePassage(id) {
  if (busy) return;
  const p = PASSAGES.find((x) => x.id === id);
  const allowed = settings.passages.includes(id);
  const passages = allowed ? settings.passages.filter((x) => x !== id) : [...settings.passages, id];
  apply({ ...settings, passages }, `${p.label} ${allowed ? 'blocked' : 'allowed'}`);
}

bar.addEventListener('click', (e) => {
  if (e.target.closest('[data-undo]') && before) {
    const b = before;
    before = null;
    settings = b.settings; result = b.result;
    renderBar(); draw(true);
  }
  const use = e.target.closest('.cc-use');
  if (use) { use.textContent = `Saved ${nm2(result.nm)} to leg 2`; use.classList.add('is-saved'); setTimeout(renderBar, 1600); }
});
main.querySelector('.cc-off').addEventListener('change', (e) => togglePassage(Number(e.target.value)));

// ---- settings popover (method, interval, SECA, ASL, piracy)
function openPop() {
  pop.innerHTML = `${settingsFields(settings, { passages: false })}<div class="cc-pop-actions"><button class="dk-btn" type="button" data-cancel>Cancel</button><button class="dk-btn dk-btn-primary" type="submit">Apply</button></div>`;
  pop.hidden = false; moreBtn.setAttribute('aria-expanded', 'true');
  pop.querySelector('select').focus();
}
function closePop() { pop.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); moreBtn.focus(); }
moreBtn.addEventListener('click', () => (pop.hidden ? openPop() : closePop()));
pop.addEventListener('click', (e) => { if (e.target.closest('[data-cancel]')) closePop(); });
pop.addEventListener('submit', (e) => {
  e.preventDefault();
  const next = readSettings(pop, settings);
  closePop();
  if (JSON.stringify(next) !== JSON.stringify(settings)) apply(next, settingsSummary(next) === 'Default settings' ? 'Default settings' : 'Settings changed');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); closePop(); } }, true);
document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && e.target !== moreBtn) closePop(); });
closable(main, main.querySelector('.cc-dialog'), { onOpen: () => map?.resize() });

renderBar();
themedMap({ container: 'cc-map', style, bounds: boundsOf(ROUTES.suez.pts, ROUTES.cape.pts), padding: { top: 110, bottom: 130, left: 80, right: 80 } }).then((mm) => {
  map = mm;
  const tip = mapTip(map.getContainer());
  for (const p of PASSAGES) {
    const { el } = domMarker(map, p, `<button type="button" class="cc-pass-btn"><i class="cc-pass-icon" aria-hidden="true"></i><span>${esc(p.label)}</span></button>`, `cc-pass cc-side-${[3, 4, 6, 7].includes(p.id) ? 'e' : 'w'}`);
    pins[p.id] = el;
    const btn = el.querySelector('button');
    btn.addEventListener('click', (e) => { e.stopPropagation(); togglePassage(p.id); btn.dispatchEvent(new Event('mouseenter')); });
    btn.addEventListener('mouseenter', () => {
      const pt = map.project([p.lng, p.lat]);
      const blocked = !settings.passages.includes(p.id);
      tip.show(pt.x, pt.y - 10, `${esc(p.label)}<small>${blocked ? 'Blocked. Click to allow it.' : 'Allowed. Click to block it.'}</small>`);
    });
    btn.addEventListener('mouseleave', () => tip.hide());
  }
  map.on('move', renderOff);
  draw(false);
  markReady(map);
});
