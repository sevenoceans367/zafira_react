// M6 option C: Voyage sheet. Clicking a vessel slides up a sheet along the bottom of the map. Its middle is the
// voyage as a port timeline drawn to distance, with the vessel where it is now. Hovering a port lights it on the
// map; clicking a port flies there. The sheet folds down to a one-line bar, and Escape folds, then closes.
import { protoBar, domMarker, DART_D } from './map-distance-kit.js';
import {
  fleetMap, byName, markReady, esc, nowFacts, moneyBlock, hoverTip, fmtNm0, SAMPLE_TAG, NOT_V5,
} from './map-card-kit.js';
import './map-card-sheet.css';

const { style, state } = protoBar({
  decision: 'M6 Vessel card', option: 'C', name: 'Voyage sheet',
  states: [['normal', 'Map'], ['open', 'Sheet open'], ['folded', 'Sheet folded']],
});

const main = document.createElement('main');
main.className = 'dk-main ck-page';
main.innerHTML = `<div id="m6c-map" class="ck-map" aria-label="Vessels on Water map"></div>
  <section class="m6c-sheet" hidden aria-labelledby="m6c-name" role="region"></section>`;
document.body.appendChild(main);
const sheet = main.querySelector('.m6c-sheet');
let api;
let current = null;
let folded = false;
let glow = null;

/** Stops on the timeline: the passage start when V5 has one, the leg start, the vessel, the leg end. */
function stops(v) {
  const out = [];
  if (v.passageFrom) out.push({ kind: 'earlier', name: v.passageFrom, note: 'Passage start' });
  out.push({ kind: 'from', name: v.legFrom, note: 'Departed', p: v.pts[0] });
  out.push({ kind: 'to', name: v.legTo, note: 'Next port', p: v.pts.at(-1) });
  return out;
}

function timeline(v) {
  const st = stops(v);
  const earlier = st[0].kind === 'earlier';
  return `
    <div class="m6c-tl${earlier ? ' has-earlier' : ''}" style="--f:${v.frac}">
      <div class="m6c-track"><span class="m6c-sailed"></span><span class="m6c-togo"></span>${earlier ? '<span class="m6c-gap"></span>' : ''}</div>
      ${st.map((s) => `
        <button type="button" class="m6c-stop m6c-${s.kind}" data-stop="${s.kind}" ${s.p ? '' : 'disabled'} aria-label="${esc(s.name)}, ${esc(s.note)}${s.p ? '. Show on the map' : ''}">
          <i aria-hidden="true"></i><b>${esc(s.name)}</b><small>${esc(s.note)}</small><small class="m6c-date">Date ${NOT_V5}</small>
        </button>`).join('')}
      <div class="m6c-now" aria-hidden="true"><span class="m6c-boat"><svg width="18" height="18" viewBox="0 0 24 24" style="transform:rotate(90deg)"><path d="${DART_D}" fill="var(--laden)" stroke="var(--surface)" stroke-width="1.8" stroke-linejoin="round"/></svg></span><small class="tnum">Now. ${fmtNm0(v.sailedNm)} sailed, ${fmtNm0(v.toGoNm)} to go ${SAMPLE_TAG}</small></div>
    </div>`;
}

function render() {
  const v = current;
  sheet.classList.toggle('is-folded', folded);
  sheet.innerHTML = folded ? `
    <div class="m6c-peek">
      <b id="m6c-name" class="ck-name">${esc(v.name)}</b><span class="ck-chip">${esc(v.contract.toUpperCase())}</span>
      <span class="m6c-peek-leg">${esc(v.legFrom)} to ${esc(v.legTo)}</span>
      <span class="m6c-peek-bar" style="--f:${v.frac}"><i></i></span>
      <span class="tnum m6c-peek-num">${fmtNm0(v.toGoNm)} to go ${SAMPLE_TAG}</span>
      <button class="dk-btn dk-btn-sm" type="button" data-fold aria-expanded="false">Show voyage</button>
      <button class="ck-x" type="button" aria-label="Close" data-close>&#x2715;</button>
    </div>` : `
    <div class="m6c-grip" aria-hidden="true"></div>
    <div class="m6c-grid">
      <div class="m6c-id">
        <div class="m6c-idtop"><h2 id="m6c-name" class="ck-name">${esc(v.name)}</h2><span class="ck-chip">${esc(v.contract.toUpperCase())}</span></div>
        <p class="ck-sub">${esc(v.type)}</p>
        <p class="ck-sub">Voyage ${esc(v.voyageNo)}${v.cargo ? `, ${esc(v.cargo)}` : ''}</p>
        <div class="m6c-btns"><button class="dk-btn dk-btn-primary dk-btn-sm" type="button">Voyage Worksheet</button><button class="dk-btn dk-btn-sm" type="button">All details</button></div>
      </div>
      <div class="m6c-mid">${timeline(v)}</div>
      <div class="m6c-side">${nowFacts(v)}${moneyBlock(v)}</div>
    </div>
    <div class="m6c-tools"><button class="dk-btn dk-btn-ghost dk-btn-sm" type="button" data-fold aria-expanded="true">Fold</button><button class="ck-x" type="button" aria-label="Close" data-close>&#x2715;</button></div>`;
}

function open(v, { fly = true } = {}) {
  current = v; folded = false;
  sheet.hidden = false;
  render();
  api.showRoute(v, { fit: fly, pad: { top: 70, left: 90, right: 90, bottom: sheet.offsetHeight + 60 } });
  sheet.querySelector('[data-fold]').focus({ preventScroll: true });
}
function close() {
  const was = current;
  current = null; sheet.hidden = true;
  api.clearRoute(); setGlow(null);
  if (was) api.markers[was.name].el.querySelector('button').focus({ preventScroll: true });
}
function setGlow(p) {
  glow?.marker.remove(); glow = null;
  if (p) glow = domMarker(api.map, p, '<span class="m6c-glow"></span>', 'm6c-glow-root');
}

sheet.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) { close(); return; }
  if (e.target.closest('[data-fold]')) { folded = !folded; render(); sheet.querySelector('[data-fold]').focus(); return; }
  const s = e.target.closest('[data-stop]');
  if (s) { const st = stops(current).find((x) => x.kind === s.dataset.stop); if (st?.p) api.map.flyTo({ center: [st.p.lng, st.p.lat], zoom: 6.5, duration: 900 }); }
});
sheet.addEventListener('mouseover', (e) => {
  const s = e.target.closest('[data-stop]');
  const st = s && stops(current).find((x) => x.kind === s.dataset.stop);
  setGlow(st?.p || null);
});
sheet.addEventListener('mouseleave', () => setGlow(null));
sheet.addEventListener('focusin', (e) => { const s = e.target.closest('[data-stop]'); const st = s && stops(current).find((x) => x.kind === s.dataset.stop); setGlow(st?.p || null); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !current) return;
  if (!folded) { folded = true; render(); sheet.querySelector('[data-fold]').focus(); } else close();
});

fleetMap({
  container: 'm6c-map', style,
  onSelect: (v) => (current === v ? close() : open(v)),
  onHover: (v, on) => { const pt = api.map.project([v.lng, v.lat]); if (on && current !== v) api.tip.show(pt.x, pt.y - 14, hoverTip(v)); else api.tip.hide(); },
}).then((a) => {
  api = a;
  if (state !== 'normal') {
    open(byName('POLYAIGOS'), { fly: false });
    api.map.jumpTo({ center: [103.2, 9.4], zoom: 5.2 });
    if (state === 'folded') { folded = true; render(); }
    document.activeElement?.blur();
  }
  markReady(api.map);
});
