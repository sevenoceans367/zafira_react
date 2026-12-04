// M2 option C: dots with grouping. Market vessels are small grey dots that merge into count bubbles where they
// crowd; our fleet is a larger ringed dot with its name and is never merged into a group. Clicking a bubble
// zooms in; clicking our vessel opens a strip along the bottom of the map.
import {
  params, T, fleet, market, createMap, markReady, mountChrome, fc, pointF, lineF, nmBetween,
  esc, fmtNm, fmtWhen, SAMPLE_TAG, STATUS_LABEL, LABEL_FONT,
} from './map-markers-kit.js';
import './map-markers-dot-clusters.css';

const { style, state, sel } = params();
const t = T[style];
const NEARBY_NM = 150;

const dot = (fill, r, ring) => `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="${r}" fill="${fill}" stroke="${t.halo}" stroke-width="${ring}"/></svg>`;
mountChrome({
  decision: 'M2 Vessel icons',
  option: 'C',
  name: 'Dots and groups',
  sentence: 'Small dots, and a count where vessels crowd. Our fleet is never grouped and always keeps its name.',
  states: true,
  legend: `
    <div class="kit-row">${dot(t.fleet, 6.5, 2.5)}Our fleet vessel, with name</div>
    <div class="kit-row">${dot(t.market, 3.6, 1)}Market vessel</div>
    <div class="kit-row"><svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="10" fill="${t.cluster}" stroke="${t.halo}" stroke-width="1.5"/><text x="11" y="14.5" text-anchor="middle" font-size="10" font-weight="700" fill="${t.clusterInk}" font-family="Inter, sans-serif">12</text></svg>Group of market vessels. Click to zoom in.</div>`,
  sample: 'Market vessels and every status, speed and ETA. Fleet positions are placed along each real leg.',
});

const { map, ready } = createMap({ style });

const strip = document.createElement('section');
strip.className = 'kit-card pc-strip';
strip.hidden = true;
document.body.appendChild(strip);

function stripHtml(v) {
  const near = market.filter((m) => nmBetween(m, v) <= NEARBY_NM);
  const count = (s) => near.filter((m) => m.status === s).length;
  return `
    <div class="pc-col pc-id vc">
      <div class="vc-head"><svg width="16" height="16" viewBox="0 0 22 22" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="${t.fleet}" stroke="${t.halo}" stroke-width="3"/></svg>
        <span class="vc-name">${esc(v.name)}</span><span class="vc-tag">${esc(v.contract)}</span></div>
      <p class="vc-sub">${esc(v.type)}, IMO ${esc(v.imo)}</p>
      <p class="vc-sub">Voyage ${esc(v.voyageNo)}${v.cargo ? `, ${esc(v.cargo)}` : ''}</p>
    </div>
    <div class="pc-col pc-route vc">
      <ol class="vc-route">
        <li class="from"><i></i><span class="lbl">From</span><span class="port" title="${esc(v.fromFull)}">${esc(v.from)}</span></li>
        <li class="to"><i></i><span class="lbl">To</span><span class="port" title="${esc(v.toFull)}">${esc(v.to)}</span></li>
      </ol>
      <div class="pc-prog"><div class="vc-progress" role="img" aria-label="${Math.round(v.frac * 100)} percent of the leg sailed"><b style="width:${(v.frac * 100).toFixed(1)}%"></b></div>
        <span>${fmtNm(v.sailedNm)} of ${fmtNm(v.legNm)}${SAMPLE_TAG}</span></div>
    </div>
    <dl class="pc-col vc-facts">
      <div><dt>Status</dt><dd>${STATUS_LABEL[v.status]}${SAMPLE_TAG}</dd></div>
      <div><dt>Speed</dt><dd>${v.speedKn.toFixed(1)} kn${SAMPLE_TAG}</dd></div>
      <div><dt>Distance to go</dt><dd>${fmtNm(v.toGoNm)}${SAMPLE_TAG}</dd></div>
      <div><dt>ETA, UTC</dt><dd>${fmtWhen(v.etaMs)}${SAMPLE_TAG}</dd></div>
    </dl>
    <div class="pc-col pc-near">
      <b>${near.length} market vessels</b> within ${NEARBY_NM} NM${SAMPLE_TAG}
      <span>${count('laden')} laden, ${count('ballast')} ballast, ${count('port')} in port</span>
    </div>
    <div class="pc-col pc-actions">
      <button class="vc-btn" type="button">Full details</button>
      <button class="vc-close" type="button" aria-label="Close" data-close>&times;</button>
    </div>`;
}

ready.then(() => {
  map.addSource('market', {
    type: 'geojson', cluster: true, clusterRadius: 42, clusterMaxZoom: 7,
    data: fc(market.map((v) => pointF(v.lng, v.lat, { label: v.label, status: v.status }))),
  });
  map.addLayer({
    id: 'clusters', type: 'circle', source: 'market', filter: ['has', 'point_count'],
    paint: {
      'circle-color': t.cluster,
      'circle-radius': ['step', ['get', 'point_count'], 11, 6, 14, 15, 18],
      'circle-stroke-color': t.halo, 'circle-stroke-width': 1.5,
    },
  });
  map.addLayer({
    id: 'market', type: 'circle', source: 'market', filter: ['!', ['has', 'point_count']],
    paint: { 'circle-color': t.market, 'circle-radius': 3.6, 'circle-stroke-color': t.halo, 'circle-stroke-width': 1 },
  });

  // Fleet names always show. Each name takes the side of its dot that overlaps bubbles and dots the least,
  // worked out from what is on screen after every move.
  let selected = null;
  const anchors = {};
  const fleetData = () => fc(fleet.map((v) => pointF(v.lng, v.lat, { name: v.name, sel: v.name === selected, anchor: anchors[v.name] || 'left' })));
  map.addSource('fleet', { type: 'geojson', data: fleetData() });
  map.addSource('leg', { type: 'geojson', data: fc([]) });
  map.addLayer({ id: 'leg', type: 'line', source: 'leg', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': t.fleet, 'line-width': 2, 'line-opacity': 0.7 } });
  map.addLayer({
    id: 'fleet-sel', type: 'circle', source: 'fleet', filter: ['get', 'sel'],
    paint: { 'circle-radius': 14, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': t.ink, 'circle-stroke-width': 2 },
  });
  map.addLayer({
    id: 'fleet', type: 'circle', source: 'fleet',
    paint: { 'circle-color': t.fleet, 'circle-radius': 7, 'circle-stroke-color': t.halo, 'circle-stroke-width': 2.5 },
  });
  map.addLayer({
    id: 'fleet-labels', type: 'symbol', source: 'fleet',
    layout: {
      'text-field': ['get', 'name'], 'text-font': LABEL_FONT, 'text-size': 12, 'text-letter-spacing': 0.02,
      'text-anchor': ['get', 'anchor'],
      'text-offset': ['match', ['get', 'anchor'], 'left', ['literal', [1.2, 0]], 'right', ['literal', [-1.2, 0]], 'top', ['literal', [0, 1.1]], ['literal', [0, -1.1]]],
      'text-allow-overlap': true, 'text-ignore-placement': true,
    },
    paint: { 'text-color': t.ink, 'text-halo-color': t.halo, 'text-halo-width': 2 },
  });
  map.addLayer({
    id: 'cluster-count', type: 'symbol', source: 'market', filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': LABEL_FONT, 'text-size': 11.5, 'text-allow-overlap': true, 'text-ignore-placement': true },
    paint: { 'text-color': t.clusterInk },
  }, 'fleet-sel');

  const placeLabels = () => {
    const radius = (n) => (n ? (n < 6 ? 11 : n < 15 ? 14 : 18) + 3 : 5);
    const marks = map.queryRenderedFeatures({ layers: ['clusters', 'market'] }).map((f) => ({
      p: map.project(f.geometry.coordinates), r: radius(f.properties.point_count),
    }));
    let changed = false;
    for (const v of fleet) {
      const p = map.project([v.lng, v.lat]);
      const w = v.name.length * 8 + 6;
      const h = 16;
      const boxes = {
        left: [p.x + 11, p.y - h / 2], right: [p.x - 11 - w, p.y - h / 2], bottom: [p.x - w / 2, p.y - 11 - h], top: [p.x - w / 2, p.y + 11],
      };
      const span = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
      const hits = (side) => {
        const [x, y] = boxes[side];
        return marks.reduce((sum, m) => sum + span(x, x + w, m.p.x - m.r, m.p.x + m.r) * span(y, y + h, m.p.y - m.r, m.p.y + m.r), 0);
      };
      const best = ['left', 'right', 'bottom', 'top'].reduce((a, b) => (hits(b) < hits(a) ? b : a));
      if (anchors[v.name] !== best) { anchors[v.name] = best; changed = true; }
    }
    if (changed) map.getSource('fleet').setData(fleetData());
  };
  map.once('idle', placeLabels);
  map.on('moveend', () => map.once('idle', placeLabels));

  function select(name, animate = true) {
    const v = fleet.find((x) => x.name === name);
    selected = v ? v.name : null;
    map.getSource('fleet').setData(fleetData());
    map.getSource('leg').setData(v ? lineF(v.pts) : fc([]));
    strip.hidden = !v;
    if (v) {
      strip.innerHTML = stripHtml(v);
      strip.querySelector('[data-close]').addEventListener('click', () => select(null));
    }
    // Move the map only if the strip would hide the vessel.
    if (v && map.project([v.lng, v.lat]).y > map.getCanvas().clientHeight - 170) map.easeTo({ center: [v.lng, v.lat], duration: animate ? 350 : 0 });
  }
  map.on('click', 'clusters', async (e) => {
    e.preventDefault();
    const f = e.features[0];
    const zoom = await map.getSource('market').getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom });
  });
  map.on('click', 'fleet', (e) => { e.preventDefault(); select(e.features[0].properties.name); });
  map.on('click', (e) => { if (!e.defaultPrevented) select(null); });
  for (const id of ['clusters', 'fleet']) {
    map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
  }

  if (state === 'selected') select(sel, false);
  markReady(map);
});
