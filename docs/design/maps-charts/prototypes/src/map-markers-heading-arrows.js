// M2 option B: heading arrows. Every vessel (ours and market) is an arrow along its course. Status is carried by
// shape and colour together: solid arrow = laden, open arrow = ballast, square = in port or at anchor.
// Clicking opens a side panel; the map shifts so the vessel stays in view.
import {
  params, T, fleet, market, createMap, markReady, mountChrome, addStatusIcons, statusSvg, fc, pointF, lineF,
  esc, fmtNm, fmtWhen, SAMPLE_TAG, STATUS_LABEL, LABEL_FONT,
} from './map-markers-kit.js';
import './map-markers-heading-arrows.css';

const { style, state, sel } = params();
const t = T[style];

mountChrome({
  decision: 'M2 Vessel icons',
  option: 'B',
  name: 'Heading arrows',
  sentence: 'Every vessel is an arrow pointing along its course. Shape and colour both show laden, ballast or in port.',
  states: true,
  legend: `
    <div class="kit-row">${statusSvg('laden', t, { size: 18 })}Laden: solid arrow</div>
    <div class="kit-row">${statusSvg('ballast', t, { size: 18 })}Ballast: open arrow</div>
    <div class="kit-row">${statusSvg('port', t, { size: 18 })}In port or at anchor: square, no heading</div>
    <div class="kit-row" style="color:var(--muted)">Large with a name: our fleet. Small: market vessels.</div>`,
  sample: 'Market vessels, every status and speed. Fleet positions are placed along each real leg.',
});

const { map, ready } = createMap({ style, controls: 'bottom-right' });

const panel = document.createElement('aside');
panel.className = 'kit-card pb-panel';
panel.hidden = true;
document.body.appendChild(panel);

function panelHtml(v) {
  const moving = v.status !== 'port';
  return `
    <div class="vc">
      <div class="vc-head"><span class="vc-name">${esc(v.name)}</span>
        <span class="vc-tag">${esc(v.contract)}</span><button class="vc-close" type="button" aria-label="Close" data-close>&times;</button></div>
      <p class="vc-sub">${esc(v.type)}, IMO ${esc(v.imo)}</p>
    </div>
    <div class="pb-now">
      <div class="pb-status">${statusSvg(v.status, t, { size: 30, heading: v.heading })}<div><b>${STATUS_LABEL[v.status]}</b>${SAMPLE_TAG}<span>${moving ? 'Underway, arrow shows heading' : 'Not moving'}</span></div></div>
      <dl class="vc-facts">
        <div><dt>Heading</dt><dd>${Math.round(v.heading)}°${SAMPLE_TAG}</dd></div>
        <div><dt>Speed</dt><dd>${v.speedKn.toFixed(1)} kn${SAMPLE_TAG}</dd></div>
        <div><dt>Distance to go</dt><dd>${fmtNm(v.toGoNm)}${SAMPLE_TAG}</dd></div>
        <div><dt>ETA, UTC</dt><dd>${fmtWhen(v.etaMs)}${SAMPLE_TAG}</dd></div>
      </dl>
    </div>
    <div class="pb-voyage">
      <h2>Voyage ${esc(v.voyageNo)}</h2>
      <ol class="vc-route">
        <li class="from"><i></i><span class="lbl">From</span><span class="port" title="${esc(v.fromFull)}">${esc(v.from)}</span></li>
        <li class="to"><i></i><span class="lbl">To</span><span class="port" title="${esc(v.toFull)}">${esc(v.to)}</span></li>
      </ol>
      <dl class="vc-facts">
        <div><dt>Leg length</dt><dd>${fmtNm(v.legNm)}</dd></div>
        <div><dt>Cargo</dt><dd title="${esc(v.cargo || 'Not on file')}">${esc(v.cargo || 'Not on file')}</dd></div>
      </dl>
    </div>
    <button class="vc-btn" type="button">Open voyage</button>`;
}

ready.then(() => {
  addStatusIcons(map, t, 'f', 11);
  addStatusIcons(map, t, 'm', 6.2);

  const rot = ['case', ['==', ['get', 'status'], 'port'], 0, ['get', 'heading']];
  map.addSource('market', { type: 'geojson', data: fc(market.map((v) => pointF(v.lng, v.lat, { label: v.label, status: v.status, heading: v.heading }))) });
  map.addLayer({
    id: 'market', type: 'symbol', source: 'market',
    layout: { 'icon-image': ['concat', 'm-', ['get', 'status']], 'icon-rotate': rot, 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true },
  });
  map.addLayer({
    id: 'market-labels', type: 'symbol', source: 'market', minzoom: 6,
    layout: { 'text-field': ['get', 'label'], 'text-font': LABEL_FONT, 'text-size': 10.5, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-optional': true },
    paint: { 'text-color': t.muted, 'text-halo-color': t.halo, 'text-halo-width': 1.5 },
  });

  const fleetData = (selName) => fc(fleet.map((v) => pointF(v.lng, v.lat, { name: v.name, status: v.status, heading: v.heading, sel: v.name === selName })));
  map.addSource('fleet', { type: 'geojson', data: fleetData(null) });
  map.addSource('leg', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'leg', type: 'line', source: 'leg', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': t.ink, 'line-width': 1.6, 'line-opacity': 0.55, 'line-dasharray': [2, 2] } });
  // Our fleet sits on a pale disc with a thin ring, so it reads as "ours" before the name is read.
  map.addLayer({
    id: 'fleet-disc', type: 'circle', source: 'fleet',
    paint: {
      'circle-radius': ['case', ['get', 'sel'], 21, 16], 'circle-color': t.surface, 'circle-opacity': 0.88,
      'circle-stroke-color': t.ink, 'circle-stroke-width': ['case', ['get', 'sel'], 2.2, 1], 'circle-stroke-opacity': ['case', ['get', 'sel'], 1, 0.45],
    },
  });
  map.addLayer({
    id: 'fleet', type: 'symbol', source: 'fleet',
    layout: {
      'icon-image': ['concat', 'f-', ['get', 'status']], 'icon-rotate': rot, 'icon-rotation-alignment': 'map',
      'icon-size': ['case', ['get', 'sel'], 1.15, 1], 'icon-allow-overlap': true,
    },
  });
  map.addLayer({
    id: 'fleet-labels', type: 'symbol', source: 'fleet', minzoom: 2.5,
    layout: {
      'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': 12, 'text-letter-spacing': 0.02,
      'text-variable-anchor-offset': ['left', [1.8, 0], 'right', [-1.8, 0], 'top', [0, 1.8], 'bottom', [0, -1.8]],
    },
    paint: { 'text-color': t.ink, 'text-halo-color': t.halo, 'text-halo-width': 2 },
  });

  function select(name, animate = true) {
    const v = fleet.find((x) => x.name === name);
    map.getSource('fleet').setData(fleetData(v ? v.name : null));
    map.getSource('leg').setData(v ? lineF(v.pts) : fc([]));
    panel.hidden = !v;
    if (v) {
      panel.innerHTML = panelHtml(v);
      panel.querySelector('[data-close]').addEventListener('click', () => select(null));
    }
    // Keep the vessel clear of the panel: shift the map only when the panel would cover it.
    const W = map.getCanvas().clientWidth;
    const H = map.getCanvas().clientHeight;
    const x = v ? map.project([v.lng, v.lat]).x : 0;
    const limit = W - 392 - 80;
    if (v && x > limit) map.easeTo({ center: map.unproject([W / 2 + (x - limit), H / 2]), duration: animate ? 350 : 0 });
  }
  map.on('click', 'fleet', (e) => { e.preventDefault(); select(e.features[0].properties.name); });
  map.on('click', (e) => { if (!e.defaultPrevented) select(null); });
  map.on('mouseenter', 'fleet', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'fleet', () => { map.getCanvas().style.cursor = ''; });

  if (state === 'selected') select(sel, false);
  markReady(map);
});
