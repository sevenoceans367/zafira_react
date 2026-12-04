// M2 option D: rich chips. Each of our vessels carries a chip on the map with its name, status and ETA, tied to
// its position by a short stem. Market vessels stay as faint dots in the background. Clicking a chip opens it
// into a card in place; the other chips move aside so nothing overlaps.
import {
  maplibregl, params, T, fleet, market, createMap, markReady, mountChrome, statusSvg, fc, pointF, lineF,
  esc, fmtNm, fmtDay, fmtWhen, SAMPLE_TAG, STATUS_SHORT,
} from './map-markers-kit.js';
import './map-markers-status-chips.css';

const { style, state, sel } = params();
const t = T[style];

mountChrome({
  decision: 'M2 Vessel icons',
  option: 'D',
  name: 'Status chips',
  sentence: 'Our vessels carry a chip with name, status and ETA. Market vessels fade into the background as dots.',
  states: true,
  legend: `
    <div class="kit-row"><span class="pd-legend-chip"><b>NAME</b><span>${statusSvg('laden', t, { size: 12 })}Status</span><span>ETA</span></span>Our fleet vessel</div>
    <div class="kit-row">${statusSvg('laden', t, { size: 16 })}${statusSvg('ballast', t, { size: 16 })}${statusSvg('port', t, { size: 16 })}Laden, ballast, in port</div>
    <div class="kit-row"><span class="sw sw-dot" style="color:${t.market};opacity:.55;width:6px;height:6px"></span>Market vessel</div>`,
  sample: 'Market vessels and every status, speed and ETA. Fleet positions are placed along each real leg.',
});

const { map, ready } = createMap({ style });

function chipHtml(v) {
  return `<b class="pd-name">${esc(v.name)}</b><span class="pd-sep"></span>
    <span class="pd-status">${statusSvg(v.status, t, { size: 12 })}${STATUS_SHORT[v.status]}</span>
    <span class="pd-eta">ETA ${fmtDay(v.etaMs)}</span>${SAMPLE_TAG}`;
}
function cardHtml(v) {
  return `
    <div class="vc">
      <div class="vc-head"><span class="vc-name">${esc(v.name)}</span><span class="vc-tag">${esc(v.contract)}</span>
        <button class="vc-close" type="button" aria-label="Close" data-close>&times;</button></div>
      <p class="vc-sub">${esc(v.type)}, voyage ${esc(v.voyageNo)}</p>
    </div>
    <div class="pd-leg">
      <div class="pd-ends"><span title="${esc(v.fromFull)}">${esc(v.from)}</span><span title="${esc(v.toFull)}">${esc(v.to)}</span></div>
      <div class="vc-progress" role="img" aria-label="${Math.round(v.frac * 100)} percent of the leg sailed"><b style="width:${(v.frac * 100).toFixed(1)}%"></b></div>
      <div class="pd-ends pd-muted"><span>${fmtNm(v.sailedNm)} sailed</span><span>${fmtNm(v.toGoNm)} to go${SAMPLE_TAG}</span></div>
    </div>
    <dl class="vc-facts">
      <div><dt>Status</dt><dd><span class="vc-status">${statusSvg(v.status, t, { size: 13 })}${STATUS_SHORT[v.status]}</span>${SAMPLE_TAG}</dd></div>
      <div><dt>Speed</dt><dd>${v.speedKn.toFixed(1)} kn${SAMPLE_TAG}</dd></div>
      <div><dt>ETA, UTC</dt><dd>${fmtWhen(v.etaMs)}${SAMPLE_TAG}</dd></div>
      <div><dt>Cargo</dt><dd title="${esc(v.cargo || 'Not on file')}">${esc(v.cargo || 'Not on file')}</dd></div>
    </dl>
    <button class="vc-btn" type="button">Full details</button>`;
}

ready.then(() => {
  map.addSource('market', { type: 'geojson', data: fc(market.map((v) => pointF(v.lng, v.lat))) });
  map.addLayer({ id: 'market', type: 'circle', source: 'market', paint: { 'circle-color': t.market, 'circle-radius': 2.6, 'circle-opacity': 0.55 } });
  map.addSource('leg', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'leg', type: 'line', source: 'leg', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': t.navy, 'line-width': 2, 'line-opacity': 0.65 } });

  const markers = fleet.map((v) => {
    const el = document.createElement('div');
    el.className = 'pd-anchor';
    el.innerHTML = `<span class="pd-pos">${statusSvg(v.status, t, { size: 20, heading: v.heading })}</span><span class="pd-stem"></span>
      <div class="pd-chip" role="button" tabindex="0" aria-label="${esc(v.name)}">${chipHtml(v)}</div>`;
    const chip = el.querySelector('.pd-chip');
    chip.addEventListener('click', (e) => { e.stopPropagation(); if (!el.classList.contains('open')) select(v.name); });
    chip.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(v.name); } });
    const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([v.lng, v.lat]).addTo(map);
    return { v, el, chip, marker };
  });

  // Each chip takes the first corner (up-right, up-left, down-right, down-left) that stays on screen and clear of
  // the open card, the other chips and the page panels. The open card is placed first.
  const GAP = 16;
  const placeChips = () => {
    const W = map.getCanvas().clientWidth;
    const H = map.getCanvas().clientHeight;
    const taken = [...document.querySelectorAll('.kit-card')].map((n) => n.getBoundingClientRect())
      .map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
    const order = [...markers].sort((a, b) => Number(b.el.classList.contains('open')) - Number(a.el.classList.contains('open')));
    for (const m of order) {
      const p = map.project([m.v.lng, m.v.lat]);
      const w = m.chip.offsetWidth;
      const h = m.chip.offsetHeight;
      const cands = ['ne', 'nw', 'se', 'sw'].map((side) => ({
        side, w, h, x: side[1] === 'e' ? p.x + GAP : p.x - GAP - w, y: side[0] === 'n' ? p.y - GAP - h : p.y + GAP,
      }));
      const onScreen = (r) => r.x >= 4 && r.y >= 4 && r.x + r.w <= W - 4 && r.y + r.h <= H - 4;
      const clear = (r) => taken.every((q) => r.x + r.w + 6 < q.x || q.x + q.w + 6 < r.x || r.y + r.h + 6 < q.y || q.y + q.h + 6 < r.y);
      const pick = cands.find((r) => onScreen(r) && clear(r)) || cands.find(onScreen) || cands[0];
      m.el.dataset.side = pick.side;
      taken.push(pick);
    }
  };
  placeChips();
  map.on('move', placeChips);

  function select(name) {
    for (const m of markers) {
      const open = m.v.name === name;
      m.el.classList.toggle('open', open);
      m.el.style.zIndex = open ? '3' : '';
      m.chip.innerHTML = open ? cardHtml(m.v) : chipHtml(m.v);
      if (open) m.chip.querySelector('[data-close]').addEventListener('click', (e) => { e.stopPropagation(); select(null); });
    }
    const v = fleet.find((x) => x.name === name);
    map.getSource('leg').setData(v ? lineF(v.pts) : fc([]));
    placeChips();
  }
  map.on('click', () => select(null));

  if (state === 'selected') select(sel);
  markReady(map);
});
