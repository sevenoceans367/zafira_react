// M6 option E: Fleet list. A list of our vessels sits beside the map. Each row shows the leg, progress and
// position age; selecting a row or a vessel opens the row in place into the card and flies the map there.
// Hovering a row lights its vessel, and hovering a vessel lights its row. Up and Down move through the list.
import { protoBar } from './map-distance-kit.js';
import {
  fleetMap, vessels, byName, markReady, esc, progress, nowFacts, moneyBlock, detailsRows, hoverTip, fmtNm0, age, SAMPLE_TAG,
} from './map-card-kit.js';
import './map-card-list.css';

const { style, state } = protoBar({
  decision: 'M6 Vessel card', option: 'E', name: 'Fleet list',
  states: [['normal', 'List'], ['open', 'Row open']],
});

const main = document.createElement('main');
main.className = 'dk-main ck-page m6e-page';
main.innerHTML = `
  <aside class="m6e-side" aria-label="Our fleet">
    <div class="m6e-top">
      <h2 class="ck-name">Our fleet <span class="m6e-count">${vessels.length}</span></h2>
      <label class="m6e-search"><span class="visually-hidden">Find a vessel</span><input class="dk-input" type="search" placeholder="Find a vessel, port or voyage" autocomplete="off"></label>
    </div>
    <ul class="m6e-list" role="listbox" aria-label="Vessels"></ul>
    <p class="dk-note m6e-foot"><b>Sample data.</b> Positions, speeds, TCE and P&amp;L are sample. Names, voyages, legs and POLYAIGOS's commercial values are from the test data.</p>
  </aside>
  <div class="m6e-mapcol"><div id="m6e-map" class="ck-map" aria-label="Vessels on Water map"></div></div>`;
document.body.appendChild(main);
const list = main.querySelector('.m6e-list');
const search = main.querySelector('.m6e-search input');
let api;
let current = null;
let hotName = null;

function rowHtml(v) {
  const on = current === v;
  const d = detailsRows(v);
  return `
    <li class="m6e-row${on ? ' is-open' : ''}${hotName === v.name ? ' is-hot' : ''}" data-v="${esc(v.name)}" role="option" aria-selected="${on}">
      <button type="button" class="m6e-rowbtn" aria-expanded="${on}">
        <span class="m6e-r1"><b>${esc(v.name)}</b><span class="ck-chip">${esc(v.contract.toUpperCase())}</span><span class="m6e-age tnum">${age(v.posMs)} ${SAMPLE_TAG}</span></span>
        <span class="m6e-r2">${esc(v.legFrom)} to ${esc(v.legTo)}</span>
        <span class="m6e-mini" style="--f:${v.frac}"><i></i></span>
        <span class="m6e-r3 tnum">${fmtNm0(v.toGoNm)} to go, ${v.speedKn.toFixed(1)} kn ${SAMPLE_TAG}</span>
      </button>
      ${on ? `<div class="m6e-card">
        <p class="ck-sub">${esc(v.type)}. Voyage ${esc(v.voyageNo)}${v.cargo ? `, ${esc(v.cargo)}` : ''}</p>
        ${progress(v)}
        ${nowFacts(v)}
        ${moneyBlock(v)}
        <details class="m6e-more"><summary>Commercial and voyage</summary>${d.commercial}${d.voyage}</details>
        <div class="ck-actions"><button class="dk-btn dk-btn-sm" type="button" data-zoom>Zoom to leg</button><button class="dk-btn dk-btn-sm dk-btn-primary" type="button">Voyage Worksheet</button></div>
      </div>` : ''}
    </li>`;
}
function render() {
  const q = search.value.trim().toLowerCase();
  const shown = vessels.filter((v) => !q || [v.name, v.legFrom, v.legTo, v.voyageNo].join(' ').toLowerCase().includes(q));
  list.innerHTML = shown.length ? shown.map(rowHtml).join('') : `<li class="m6e-none">No vessel matches "${esc(search.value)}".</li>`;
}
function select(v, { fly = true, focus = true } = {}) {
  current = current === v ? null : v;
  render();
  if (current) api.showRoute(current, { fit: fly, pad: { top: 80, bottom: 80, left: 80, right: 160 } });
  else api.clearRoute();
  if (focus) list.querySelector(`[data-v="${v.name}"] .m6e-rowbtn`)?.focus({ preventScroll: true });
  list.querySelector(`[data-v="${v.name}"]`)?.scrollIntoView({ block: 'nearest' });
}
function setHot(name) {
  hotName = name;
  list.querySelectorAll('.m6e-row').forEach((r) => r.classList.toggle('is-hot', r.dataset.v === name));
  for (const [n, mk] of Object.entries(api?.markers || {})) mk.el.querySelector('.dk-vessel').classList.toggle('is-hot', n === name);
}

list.addEventListener('click', (e) => {
  const row = e.target.closest('[data-v]');
  if (!row) return;
  if (e.target.closest('.m6e-rowbtn')) select(byName(row.dataset.v));
  if (e.target.closest('[data-zoom]')) api.showRoute(current, { fit: true, pad: 80 });
});
list.addEventListener('mouseover', (e) => setHot(e.target.closest('[data-v]')?.dataset.v || null));
list.addEventListener('mouseleave', () => setHot(null));
list.addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const btns = [...list.querySelectorAll('.m6e-rowbtn')];
  const i = btns.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  btns[(i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length].focus();
});
list.addEventListener('focusin', (e) => setHot(e.target.closest('[data-v]')?.dataset.v || null));
search.addEventListener('input', render);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current) { const v = current; current = null; render(); api.clearRoute(); list.querySelector(`[data-v="${v.name}"] .m6e-rowbtn`)?.focus(); }
});

render();
fleetMap({
  container: 'm6e-map', style, padding: 50,
  onSelect: (v) => select(v),
  onHover: (v, on) => {
    const pt = api.map.project([v.lng, v.lat]);
    if (on && current !== v) api.tip.show(pt.x, pt.y - 14, hoverTip(v)); else api.tip.hide();
    setHot(on ? v.name : null);
  },
}).then((a) => {
  api = a;
  if (state === 'open') select(byName('POLYAIGOS'), { fly: false, focus: false }), api.map.jumpTo({ center: [103.6, 10.2], zoom: 5 });
  markReady(api.map);
});
