// M6 option D: Hover and pin. Hovering a vessel shows a short preview next to it. Clicking pins its card to a
// column on the left, so two vessels can be read side by side; numbered badges tie each card to its vessel.
// A third pin replaces the oldest. Escape unpins the last one.
import { protoBar, domMarker, casedLine, removeLine, portEnds, splitAt, boundsOf } from './map-distance-kit.js';
import {
  fleetMap, byName, markReady, esc, progress, nowFacts, moneyBlock, SAMPLE_TAG,
} from './map-card-kit.js';
import './map-card-pinned.css';

const { style, state } = protoBar({
  decision: 'M6 Vessel card', option: 'D', name: 'Hover and pin',
  states: [['normal', 'Map'], ['hover', 'Hover preview'], ['pinned', 'Two pinned']],
});

const main = document.createElement('main');
main.className = 'dk-main ck-page';
main.innerHTML = `<div id="m6d-map" class="ck-map" aria-label="Vessels on Water map"></div>
  <div class="m6d-col" aria-label="Pinned vessels" role="region"><p class="m6d-empty">Hover a vessel for a preview. Click it to pin its card here. You can pin two.</p></div>
  <div class="m6d-toast" role="status" hidden></div>`;
document.body.appendChild(main);
const col = main.querySelector('.m6d-col');
const toast = main.querySelector('.m6d-toast');
let api;
let pins = [];          // vessel names, oldest first
let preview = null;
const extras = {};      // per vessel: badge marker and port ends

function previewHtml(v) {
  return `<div class="m6d-prev">
    <div class="m6d-prev-top"><b>${esc(v.name)}</b><span class="ck-chip">${esc(v.contract.toUpperCase())}</span></div>
    ${progress(v, { compact: true })}
    <p class="m6d-prev-meta tnum">${v.speedKn.toFixed(1)} kn, course ${v.course}&deg; ${SAMPLE_TAG}</p>
    <p class="m6d-prev-hint">Click to pin</p></div>`;
}
function showPreview(v) {
  hidePreview();
  if (pins.includes(v.name)) return;
  const pt = api.map.project([v.lng, v.lat]);
  const right = pt.x < api.map.getContainer().clientWidth - 320;
  preview = domMarker(api.map, v, previewHtml(v), 'm6d-prev-root', { anchor: right ? 'left' : 'right', offset: right ? [24, 0] : [-24, 0] });
}
function hidePreview() { preview?.marker.remove(); preview = null; }

function cardHtml(v, n) {
  return `
    <article class="m6d-card" data-v="${esc(v.name)}" aria-labelledby="m6d-n-${n}">
      <header class="m6d-head"><span class="m6d-badge">${n}</span><div class="m6d-title"><h2 id="m6d-n-${n}" class="ck-name">${esc(v.name)}</h2><p class="ck-sub">${esc(v.type)}, voyage ${esc(v.voyageNo)}</p></div><span class="ck-chip">${esc(v.contract.toUpperCase())}</span><button class="ck-x" type="button" data-unpin aria-label="Unpin ${esc(v.name)}">&#x2715;</button></header>
      ${progress(v, { compact: true })}
      ${nowFacts(v)}
      ${moneyBlock(v)}
      <div class="ck-actions"><button class="dk-btn dk-btn-sm" type="button" data-show>Show on map</button><button class="dk-btn dk-btn-sm dk-btn-primary" type="button">Voyage Worksheet</button></div>
    </article>`;
}

function drawPins() {
  const m = api.m;
  for (const name of Object.keys(extras)) {
    if (pins.includes(name)) continue;
    extras[name].badge.remove(); extras[name].ends.forEach((e) => e.remove());
    removeLine(api.map, `p-${name}-rest`); removeLine(api.map, `p-${name}-sailed`);
    api.markers[name].setSelected(false);
    delete extras[name];
  }
  pins.forEach((name, i) => {
    const v = byName(name);
    const [sailed, rest] = splitAt(v.pts, v.frac);
    casedLine(api.map, `p-${name}-rest`, rest, m.leg, m, { width: 3, dash: [1.4, 1.1] });
    casedLine(api.map, `p-${name}-sailed`, sailed, m.leg, m, { width: 4 });
    extras[name]?.badge.remove();
    const badge = domMarker(api.map, v, `<span class="m6d-badge m6d-mapbadge">${i + 1}</span>`, 'm6d-badge-root', { anchor: 'bottom-right', offset: [-10, -10] }).marker;
    extras[name] = { badge, ends: extras[name]?.ends || portEnds(api.map, v.pts, v.legFrom, v.legTo, m.leg, { fromSide: 'e', toSide: name === 'POLYAIGOS' ? 'w' : 'e' }) };
    api.markers[name].setSelected(true);
  });
  col.innerHTML = pins.length
    ? pins.map((name, i) => cardHtml(byName(name), i + 1)).join('') + (pins.length === 2 ? '<p class="m6d-note">Two pinned. Pinning another replaces number 1.</p>' : '<p class="m6d-note">Click another vessel to compare.</p>')
    : '<p class="m6d-empty">Hover a vessel for a preview. Click it to pin its card here. You can pin two.</p>';
}

function pin(v) {
  hidePreview();
  if (pins.includes(v.name)) { flash(v.name); return; }
  let dropped = null;
  if (pins.length === 2) dropped = pins.shift();
  pins.push(v.name);
  drawPins();
  if (dropped) say(`Unpinned ${dropped} to make room for ${v.name}.`);
  col.querySelector(`[data-v="${v.name}"] [data-unpin]`).focus({ preventScroll: true });
}
function unpin(name, { restore = true } = {}) {
  pins = pins.filter((n) => n !== name);
  drawPins();
  if (restore) api.markers[name].el.querySelector('button').focus({ preventScroll: true });
}
function flash(name) { const c = col.querySelector(`[data-v="${name}"]`); c?.classList.remove('is-flash'); void c?.offsetWidth; c?.classList.add('is-flash'); }
function say(text) { toast.textContent = text; toast.hidden = false; clearTimeout(say.t); say.t = setTimeout(() => { toast.hidden = true; }, 2600); }
const hot = (name, on) => api.markers[name]?.el.querySelector('.dk-vessel').classList.toggle('is-hot', on);

col.addEventListener('click', (e) => {
  const card = e.target.closest('[data-v]');
  if (!card) return;
  if (e.target.closest('[data-unpin]')) unpin(card.dataset.v);
  if (e.target.closest('[data-show]')) { const v = byName(card.dataset.v); api.map.fitBounds(boundsOf(v.pts), { padding: { top: 80, bottom: 80, left: 420, right: 80 }, duration: 800, maxZoom: 6 }); }
});
col.addEventListener('mouseover', (e) => { const n = e.target.closest('[data-v]')?.dataset.v; pins.forEach((p) => hot(p, p === n)); });
col.addEventListener('mouseleave', () => pins.forEach((p) => hot(p, false)));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (preview) hidePreview(); else if (pins.length) unpin(pins.at(-1)); } });

fleetMap({
  container: 'm6d-map', style, padding: { top: 60, bottom: 60, left: 400, right: 60 },
  onSelect: (v) => pin(v),
  onHover: (v, on) => {
    if (on) showPreview(v); else hidePreview();
    col.querySelector(`[data-v="${v.name}"]`)?.classList.toggle('is-hot', on);
  },
}).then((a) => {
  api = a;
  if (state === 'pinned') {
    pin(byName('POLYAIGOS')); pin(byName('CRANE'));
    api.map.fitBounds(boundsOf(byName('CRANE').pts, byName('POLYAIGOS').pts), { padding: { top: 70, bottom: 70, left: 430, right: 170 }, duration: 0 });
    document.activeElement?.blur();
  }
  if (state === 'hover') {
    pin(byName('POLYAIGOS'));
    api.map.fitBounds(boundsOf(byName('CRANE').pts, byName('POLYAIGOS').pts), { padding: { top: 70, bottom: 70, left: 430, right: 170 }, duration: 0 });
    document.activeElement?.blur();
    showPreview(byName('CRANE'));
    hot('CRANE', true);
  }
  markReady(api.map);
});
