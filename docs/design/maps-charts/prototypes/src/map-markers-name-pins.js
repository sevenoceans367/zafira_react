// M2 option A: clean name pins. Today's idea kept (a pin per fleet vessel, orange when selected, a card on click),
// with the found problems fixed: names only when there is room and the map is close enough, no wrapping in the card.
import {
  maplibregl, params, T, fleet, createMap, markReady, mountChrome, addIcon, dartPath, fc, pointF, lineF,
  esc, fmtNm, SAMPLE_TAG,
} from './map-markers-kit.js';
import './map-markers-name-pins.css';

const { style, state, sel } = params();
const t = T[style];

const pinSvg = (fill) => `<svg width="18" height="22" viewBox="0 0 28 36" aria-hidden="true"><path d="M14 35C14 35 3 22.5 3 13.5a11 11 0 0 1 22 0C25 22.5 14 35 14 35Z" fill="${fill}" stroke="${t.halo}" stroke-width="2"/><path d="M14 6.5 18 18 14 15.6 10 18Z" fill="${t.halo}"/></svg>`;
mountChrome({
  decision: 'M2 Vessel icons',
  option: 'A',
  name: 'Clean name pins',
  sentence: 'Today’s pin, fixed. Names show only when there is room, and a compact card opens on click.',
  states: true,
  legend: `
    <div class="kit-row">${pinSvg(t.navy)}Our fleet vessel. Pins do not show heading or status.</div>
    <div class="kit-row">${pinSvg(t.accent)}Selected vessel</div>
    <div class="kit-row"><span class="sw sw-line" style="color:${t.navy};opacity:.6"></span>Leg of the selected vessel</div>
    <div class="kit-row" style="color:var(--muted)">Market vessels are not shown, as today.</div>`,
  sample: 'Fleet positions are placed along each real leg (no AIS on the test stack).',
});

const { map, ready } = createMap({ style });

const popup = new maplibregl.Popup({ anchor: 'bottom', offset: [0, -40], closeButton: false, closeOnClick: false, focusAfterOpen: false, maxWidth: '300px', className: 'pa-popup' });

function cardHtml(v) {
  return `
    <div class="vc pa-card">
      <div class="vc-head"><span class="vc-name">${esc(v.name)}</span><span class="vc-tag">${esc(v.contract)}</span>
        <button class="vc-close" type="button" aria-label="Close" data-close>&times;</button></div>
      <p class="vc-sub" title="${esc(v.type)}">${esc(v.type)}, voyage ${esc(v.voyageNo)}</p>
      <ol class="vc-route">
        <li class="from"><i></i><span class="lbl">From</span><span class="port" title="${esc(v.fromFull)}">${esc(v.from)}</span></li>
        <li class="to"><i></i><span class="lbl">To</span><span class="port" title="${esc(v.toFull)}">${esc(v.to)}</span></li>
      </ol>
      <dl class="vc-facts">
        <div><dt>IMO</dt><dd>${esc(v.imo)}</dd></div>
        <div><dt>Leg length</dt><dd>${fmtNm(v.legNm)}</dd></div>
        ${v.cargo ? `<div><dt>Cargo</dt><dd title="${esc(v.cargo)}">${esc(v.cargo)}</dd></div>` : ''}
        <div><dt>Position</dt><dd>On leg ${SAMPLE_TAG}</dd></div>
      </dl>
      <button class="vc-btn" type="button">Full details</button>
    </div>`;
}

ready.then(() => {
  const pin = (fill) => (ctx) => {
    ctx.beginPath();
    ctx.moveTo(14, 35);
    ctx.bezierCurveTo(14, 35, 3, 22.5, 3, 13.5);
    ctx.arc(14, 13.5, 11, Math.PI, 0);
    ctx.bezierCurveTo(25, 22.5, 14, 35, 14, 35);
    ctx.closePath();
    ctx.shadowColor = 'rgba(10,20,35,.35)';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 2;
    ctx.strokeStyle = t.halo;
    ctx.stroke();
    dartPath(ctx, 14, 12.5, 6);
    ctx.fillStyle = t.halo;
    ctx.fill();
  };
  addIcon(map, 'pin', 28, 37, pin(t.navy));
  addIcon(map, 'pin-sel', 28, 37, pin(t.accent));
  // Stretchable rounded label background, so names sit on a pill like today's labels.
  addIcon(map, 'pill', 24, 20, (ctx) => {
    ctx.beginPath();
    ctx.roundRect(1, 1, 22, 18, 5);
    ctx.fillStyle = t.surface;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = style === 'dark' ? '#33465c' : '#cfd8e3';
    ctx.stroke();
  }, (pr) => ({ stretchX: [[7 * pr, 17 * pr]], stretchY: [[7 * pr, 13 * pr]], content: [6 * pr, 4 * pr, 18 * pr, 16 * pr] }));

  const data = (selName) => fc(fleet.map((v) => pointF(v.lng, v.lat, { name: v.name, sel: v.name === selName })));
  map.addSource('fleet', { type: 'geojson', data: data(null) });
  map.addSource('leg', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'leg', type: 'line', source: 'leg', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': t.navy, 'line-width': 2, 'line-opacity': 0.6 } });
  // Labels first, pins above: pins are placed first, so labels give way to pins as well as to each other.
  map.addLayer({
    id: 'labels', type: 'symbol', source: 'fleet', minzoom: 2.5, filter: ['!', ['get', 'sel']],
    layout: {
      'text-field': ['get', 'name'], 'text-font': ['Open Sans Bold'], 'text-size': 11.5, 'text-letter-spacing': 0.02,
      'text-variable-anchor-offset': ['left', [1.95, -1.75], 'right', [-1.95, -1.75], 'bottom', [0, -3.9], 'top', [0, 0.7]],
      'icon-image': 'pill', 'icon-text-fit': 'both', 'icon-text-fit-padding': [2, 6, 2, 6],
      'text-padding': 4, 'symbol-sort-key': ['case', ['get', 'sel'], 0, 1],
    },
    paint: { 'text-color': t.ink },
  });
  map.addLayer({
    id: 'pins', type: 'symbol', source: 'fleet',
    layout: {
      'icon-image': ['case', ['get', 'sel'], 'pin-sel', 'pin'], 'icon-anchor': 'bottom',
      'icon-allow-overlap': true, 'icon-size': 0.92, 'symbol-sort-key': ['case', ['get', 'sel'], 1, 0],
    },
  });

  function select(name) {
    const v = fleet.find((x) => x.name === name);
    map.getSource('fleet').setData(data(v ? v.name : null));
    map.getSource('leg').setData(v ? lineF(v.pts) : fc([]));
    if (!v) { popup.remove(); return; }
    popup.setLngLat([v.lng, v.lat]).setHTML(cardHtml(v)).addTo(map);
    popup.getElement().querySelector('[data-close]').addEventListener('click', () => select(null));
  }
  map.on('click', 'pins', (e) => { e.preventDefault(); select(e.features[0].properties.name); });
  map.on('click', (e) => { if (!e.defaultPrevented) select(null); });
  map.on('mouseenter', 'pins', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'pins', () => { map.getCanvas().style.cursor = ''; });

  if (state === 'selected') select(sel);
  markReady(map);
});
