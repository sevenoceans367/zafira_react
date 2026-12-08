// M6 option B: Docked panel. One panel on the right replaces both today's popup and the Full Details drawer.
// The map keeps working beside it (no dark overlay), the panel steps through the fleet with Previous and Next,
// and with nothing selected it lists the fleet.
import { protoBar } from './map-distance-kit.js';
import {
  fleetMap, vessels, byName, markReady, esc, progress, nowFacts, moneyBlock, detailsRows, hoverTip, fmtNm0, SAMPLE_TAG,
} from './map-card-kit.js';
import './map-card-docked.css';

const { style, state } = protoBar({
  decision: 'M6 Vessel card', option: 'B', name: 'Docked panel',
  states: [['normal', 'Nothing selected'], ['open', 'Vessel selected']],
});

const main = document.createElement('main');
main.className = 'dk-main ck-page m6b-page';
main.innerHTML = `<div class="m6b-mapcol"><div id="m6b-map" class="ck-map" aria-label="Vessels on Water map"></div></div>
  <aside class="m6b-panel" aria-label="Vessel details" tabindex="-1"></aside>`;
document.body.appendChild(main);
const panel = main.querySelector('.m6b-panel');
let api;
let current = null;

function listHtml() {
  return `
    <header class="m6b-head"><div><h2 class="ck-name">Our fleet</h2><p class="ck-sub">${vessels.length} vessels in Spot Ops. Select one on the map or below.</p></div></header>
    <ul class="m6b-list">${vessels.map((v) => `
      <li><button type="button" class="m6b-item" data-v="${esc(v.name)}">
        <span class="m6b-item-top"><b>${esc(v.name)}</b><span class="ck-chip">${esc(v.contract.toUpperCase())}</span></span>
        <span class="m6b-item-leg">${esc(v.legFrom)} to ${esc(v.legTo)}</span>
        <span class="m6b-item-nums tnum">${fmtNm0(v.toGoNm)} to go ${SAMPLE_TAG}</span>
      </button></li>`).join('')}</ul>`;
}

function panelHtml(v) {
  const i = vessels.indexOf(v);
  const d = detailsRows(v);
  return `
    <header class="m6b-head">
      <div class="m6b-nav">
        <button class="ck-x" type="button" data-step="-1" aria-label="Previous vessel"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M9 3 5 7l4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
        <span class="tnum">${i + 1} of ${vessels.length}</span>
        <button class="ck-x" type="button" data-step="1" aria-label="Next vessel"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="m5 3 4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
        <button class="ck-x m6b-close" type="button" aria-label="Close" data-close>&#x2715;</button>
      </div>
      <div class="m6b-id">
        <h2 class="ck-name m6b-name">${esc(v.name)}</h2><span class="ck-chip">${esc(v.contract.toUpperCase())}</span>
      </div>
      <p class="ck-sub">${esc(v.type)}. Voyage ${esc(v.voyageNo)}. IMO ${esc(v.imo)}</p>
    </header>
    <div class="m6b-body">
      <section class="m6b-block">${progress(v)}</section>
      <section class="m6b-block">${nowFacts(v)}</section>
      <section class="m6b-block">${moneyBlock(v)}
        <dl class="ck-rows m6b-eta"><div><dt>ETA ${esc(v.legTo)}</dt><dd><span class="ck-empty">No ETA</span> <span class="dk-notv5">Not in V5 yet</span></dd></div></dl>
      </section>
      <details class="m6b-sec" open><summary>Voyage</summary>${d.voyage}</details>
      <details class="m6b-sec" open><summary>Commercial</summary>${d.commercial}</details>
      <details class="m6b-sec"><summary>Position from AIS</summary>${d.ais}</details>
      <details class="m6b-sec"><summary>Agent and broker</summary>${d.agents}</details>
    </div>
    <footer class="m6b-foot"><button class="dk-btn" type="button">Zoom to leg</button><button class="dk-btn dk-btn-primary" type="button">Voyage Worksheet</button></footer>`;
}

function select(v, { fly = true, focus = true } = {}) {
  current = v;
  panel.innerHTML = panelHtml(v);
  panel.classList.add('is-vessel');
  api.showRoute(v, { fit: fly, pad: { top: 80, bottom: 80, left: 80, right: 80 } });
  if (focus) panel.querySelector('.m6b-name').setAttribute('tabindex', '-1'), panel.querySelector('.m6b-name').focus({ preventScroll: true });
}
function clear({ restore = true } = {}) {
  const was = current;
  current = null;
  panel.classList.remove('is-vessel');
  panel.innerHTML = listHtml();
  api.clearRoute();
  if (restore && was) api.markers[was.name].el.querySelector('button').focus({ preventScroll: true });
}

panel.addEventListener('click', (e) => {
  const item = e.target.closest('[data-v]');
  if (item) { select(byName(item.dataset.v)); return; }
  const step = e.target.closest('[data-step]');
  if (step) { const i = (vessels.indexOf(current) + Number(step.dataset.step) + vessels.length) % vessels.length; select(vessels[i], { focus: false }); panel.querySelector(`[data-step="${step.dataset.step}"]`).focus(); return; }
  if (e.target.closest('[data-close]')) clear();
  if (e.target.closest('.m6b-foot .dk-btn:not(.dk-btn-primary)') && current) api.showRoute(current, { fit: true, pad: 80 });
});
// Hovering a list item lifts its vessel on the map.
panel.addEventListener('mouseover', (e) => {
  const n = e.target.closest('[data-v]')?.dataset.v;
  for (const [name, mk] of Object.entries(api?.markers || {})) mk.el.querySelector('.dk-vessel').classList.toggle('is-hot', name === n);
});
panel.addEventListener('mouseleave', () => Object.values(api?.markers || {}).forEach((mk) => mk.el.querySelector('.dk-vessel').classList.remove('is-hot')));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && current) clear();
  if (current && (e.key === ']' || e.key === '[')) select(vessels[(vessels.indexOf(current) + (e.key === ']' ? 1 : -1) + vessels.length) % vessels.length], { focus: false });
});

panel.innerHTML = listHtml();
fleetMap({
  container: 'm6b-map', style, padding: 50,
  onSelect: (v) => (current === v ? clear() : select(v)),
  onHover: (v, on) => {
    const pt = api.map.project([v.lng, v.lat]);
    if (on && current !== v) api.tip.show(pt.x, pt.y - 14, hoverTip(v)); else api.tip.hide();
    panel.querySelector(`[data-v="${v.name}"]`)?.classList.toggle('is-hot', on);
  },
}).then((a) => {
  api = a;
  if (state === 'open') select(byName('POLYAIGOS'), { fly: false, focus: false }), api.map.jumpTo({ center: [104.5, 10.2], zoom: 4.9 });
  markReady(api.map);
});
