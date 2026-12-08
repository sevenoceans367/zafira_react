// M6 option A: Card at the vessel. Today's summary popup, rebuilt: it sits on the vessel and moves with the map,
// shows the leg as progress, speed, course and position age, TCE and P&L, and two actions. "All details" opens
// the full set of V5 fields in a side drawer.
import { protoBar, domMarker } from './map-distance-kit.js';
import {
  fleetMap, byName, markReady, esc, progress, nowFacts, moneyBlock, detailsRows, hoverTip, pointAt,
} from './map-card-kit.js';
import './map-card-anchored.css';

const { style, state } = protoBar({
  decision: 'M6 Vessel card', option: 'A', name: 'Card at the vessel',
  states: [['normal', 'Map'], ['card', 'Card open'], ['details', 'All details']],
});

const main = document.createElement('main');
main.className = 'dk-main ck-page';
main.innerHTML = `<div id="ca6-map" class="ck-map" aria-label="Vessels on Water map"></div>
  <aside class="m6a-drawer" hidden role="dialog" aria-labelledby="m6a-dname"></aside>
  <p class="m6a-hint">Select a vessel to see its card.</p>`;
document.body.appendChild(main);
const drawer = main.querySelector('.m6a-drawer');

let api;
let current = null;
let card = null;

function cardHtml(v) {
  return `
    <section class="m6a-card" role="dialog" aria-labelledby="m6a-name">
      <header class="m6a-head">
        <div class="m6a-title"><h2 id="m6a-name" class="ck-name">${esc(v.name)}</h2><p class="ck-sub">${esc(v.type)}, voyage ${esc(v.voyageNo)}</p></div>
        <span class="ck-chip">${esc(v.contract.toUpperCase())}</span>
        <button class="ck-x" type="button" aria-label="Close card" data-close>&#x2715;</button>
      </header>
      ${progress(v, { compact: true })}
      ${nowFacts(v)}
      ${moneyBlock(v)}
      <div class="ck-actions"><button class="dk-btn" type="button" data-details>All details</button><button class="dk-btn dk-btn-primary" type="button">Voyage Worksheet</button></div>
    </section>`;
}

function open(v, { focus = true } = {}) {
  close({ restore: false });
  current = v;
  api.showRoute(v);
  // The card opens at the corner of the vessel that covers the least of its route, so the line stays visible.
  const pt = api.map.project([v.lng, v.lat]);
  const line = Array.from({ length: 60 }, (_, i) => pointAt(v.pts, i / 59)).map((p) => api.map.project([p.lng, p.lat]));
  const W = 316; const H = 340; const G = 22;
  const boxes = {
    'top-left': [pt.x + G, pt.y + G], 'top-right': [pt.x - G - W, pt.y + G],
    'bottom-left': [pt.x + G, pt.y - G - H], 'bottom-right': [pt.x - G - W, pt.y - G - H],
  };
  const { clientWidth: cw, clientHeight: ch } = api.map.getContainer();
  const score = ([x, y]) => line.filter((q) => q.x > x && q.x < x + W && q.y > y && q.y < y + H).length * 10
    + (x < 8 || y < 8 || x + W > cw - 50 || y + H > ch - 8 ? 5 : 0);
  const anchor = Object.keys(boxes).sort((a, b) => score(boxes[a]) - score(boxes[b]))[0];
  const off = { 'top-left': [G, G], 'top-right': [-G, G], 'bottom-left': [G, -G], 'bottom-right': [-G, -G] }[anchor];
  card = domMarker(api.map, v, cardHtml(v), `m6a-anchor is-${anchor}`, { anchor, offset: off });
  card.el.addEventListener('click', (e) => e.stopPropagation());
  card.el.addEventListener('mousedown', (e) => e.stopPropagation());
  card.el.querySelector('[data-close]').addEventListener('click', () => close());
  card.el.querySelector('[data-details]').addEventListener('click', () => openDrawer(v));
  // Keep the whole card in view.
  requestAnimationFrame(() => {
    const r = card.el.querySelector('.m6a-card').getBoundingClientRect();
    const host = main.getBoundingClientRect();
    const dx = r.left < host.left + 16 ? r.left - host.left - 16 : r.right > host.right - 60 ? r.right - host.right + 60 : 0;
    const dy = r.top < host.top + 16 ? r.top - host.top - 16 : r.bottom > host.bottom - 16 ? r.bottom - host.bottom + 16 : 0;
    if (dx || dy) api.map.panBy([dx, dy], { duration: 400 });
  });
  if (focus) card.el.querySelector('[data-close]').focus({ preventScroll: true });
  main.querySelector('.m6a-hint').hidden = true;
}
function close({ restore = true } = {}) {
  if (!current) return;
  const was = current;
  card?.marker.remove(); card = null;
  api.clearRoute();
  current = null;
  if (restore) api.markers[was.name].el.querySelector('button').focus({ preventScroll: true });
}
function openDrawer(v) {
  const d = detailsRows(v);
  drawer.innerHTML = `
    <header class="m6a-dhead"><div><h2 id="m6a-dname" class="ck-name">${esc(v.name)}</h2><p class="ck-sub">${esc(v.type)}. IMO ${esc(v.imo)}</p></div><button class="ck-x" type="button" aria-label="Close details" data-dclose>&#x2715;</button></header>
    <div class="m6a-dbody">
      <h3 class="ck-h">Voyage</h3>${d.voyage}
      <h3 class="ck-h">Commercial</h3>${d.commercial}
      ${moneyBlock(v)}
      <h3 class="ck-h">Position (AIS)</h3>${d.ais}
      <h3 class="ck-h">Agent and broker</h3>${d.agents}
    </div>`;
  drawer.hidden = false;
  drawer.querySelector('[data-dclose]').addEventListener('click', closeDrawer);
  drawer.querySelector('[data-dclose]').focus();
}
function closeDrawer() { drawer.hidden = true; card?.el.querySelector('[data-details]')?.focus(); }

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!drawer.hidden) closeDrawer();
  else close();
});

fleetMap({
  container: 'ca6-map', style,
  onSelect: (v) => (current === v ? close() : open(v)),
  onHover: (v, on) => {
    const pt = api.map.project([v.lng, v.lat]);
    if (on && current !== v) api.tip.show(pt.x, pt.y - 14, hoverTip(v)); else api.tip.hide();
  },
}).then((a) => {
  api = a;
  api.map.on('click', () => { if (drawer.hidden) close({ restore: false }); });
  if (state !== 'normal') {
    const v = byName('POLYAIGOS');
    api.map.jumpTo({ center: [v.lng + 4, v.lat + 4], zoom: 4.6 });
    open(v, { focus: false });
    if (state === 'details') openDrawer(v);
  }
  markReady(api.map);
});
