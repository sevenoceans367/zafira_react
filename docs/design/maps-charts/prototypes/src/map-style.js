import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// Same worker fix as round 1 (map-maplibre.js): Vite moves the module, so the worker URL is passed in.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { COLORS, portHtml, scene, vesselHtml, views } from './shared/mapScene.js';
import { ESRI_IMAGERY, ORDER, THEMES, themeStyle } from './map-style-themes.js';
import './map-style.css';

// M1 round 2. One page per basemap direction (map-style-<slug>.html sets data-slug on <body>).
// The scene (vessels, fleet legs, estimate route, ports) and the two views are round 1's, unchanged.
maplibregl.setWorkerUrl(workerUrl);

const slug = document.body.dataset.slug;
const theme = THEMES[slug];
const q = new URLSearchParams(location.search);
const variant = theme.variants.includes(q.get('style')) ? q.get('style') : theme.variants[0];
const viewName = q.get('view') === 'redsea' ? 'redsea' : 'world';
const { tokens, layers } = themeStyle(slug, variant);
document.documentElement.dataset.mapStyle = tokens.markers; // round 1 marker CSS keys off this
document.documentElement.dataset.basemap = slug;

// ---------- page chrome ----------
function href(params) {
  const next = new URLSearchParams(location.search);
  Object.entries(params).forEach(([k, v]) => (v == null ? next.delete(k) : next.set(k, v)));
  const s = next.toString();
  return s ? `?${s}` : '?';
}
const panel = document.createElement('div');
panel.className = 'ms-panel';
panel.innerHTML = `
  <div class="ms-kicker">M1 map style, round 2</div>
  <div class="ms-title">${theme.name}</div>
  <div class="ms-desc">${theme.description}</div>
  <nav class="ms-styles" aria-label="Basemap direction">
    ${ORDER.map((s) => `<a href="./map-style-${s}.html${href({ style: null })}" aria-current="${s === slug}">${THEMES[s].name}</a>`).join('')}
  </nav>
  ${theme.variants.length > 1 ? `<div class="ms-seg" role="group" aria-label="Light or dark">${theme.variants
    .map((v) => `<a href="${href({ style: v })}" aria-current="${v === variant}">${v === 'light' ? 'Light' : 'Dark'}</a>`).join('')}</div>` : ''}`;
document.body.appendChild(panel);

const legend = document.createElement('div');
legend.className = 'ms-legend';
legend.innerHTML = `
  <div><i class="ms-ln ms-ln-route"></i>Estimate route ${scene.route.from.name} to ${scene.route.to.name}, ${Math.round(scene.route.nm).toLocaleString('en-US')} NM</div>
  <div><i class="ms-ln ms-ln-leg"></i>Fleet legs, from Voyage Worksheets</div>
  <div><i class="ms-tri"></i>Vessel, placed along its leg (no AIS on the test stack)</div>`;
document.body.appendChild(legend);

// ---------- lat/long grid (Paper chart) ----------
function graticule() {
  const features = [];
  const order = (d) => (d % 10 === 0 ? 10 : d % 5 === 0 ? 5 : 1);
  for (let lng = -180; lng <= 180; lng += 1) {
    features.push({ type: 'Feature', properties: { order: order(Math.abs(lng)) }, geometry: { type: 'LineString', coordinates: [[lng, -85], [lng, 0], [lng, 85]] } });
  }
  for (let lat = -80; lat <= 80; lat += 1) {
    features.push({ type: 'Feature', properties: { order: order(Math.abs(lat)) }, geometry: { type: 'LineString', coordinates: [[-180, lat], [0, lat], [180, lat]] } });
  }
  return { type: 'FeatureCollection', features };
}
const deg = (v, pos, neg) => `${Math.abs(v)}°${v === 0 ? '' : v > 0 ? pos : neg}`;

// Degree marks along the top and right edges, inside a thin frame, like a chart's border scale.
function mountFrame(map) {
  const frame = document.createElement('div');
  frame.className = 'ms-frame';
  frame.setAttribute('aria-hidden', 'true');
  document.body.appendChild(frame);
  const draw = () => {
    const z = map.getZoom();
    const step = z < 4 ? 10 : z < 6 ? 5 : 1;
    const { width, height } = map.getContainer().getBoundingClientRect();
    const b = map.getBounds();
    const panelRight = panel.getBoundingClientRect().right + 12;
    const html = [];
    for (let lng = Math.ceil(b.getWest() / step) * step; lng <= b.getEast(); lng += step) {
      const x = map.project([lng, b.getNorth()]).x;
      if (x < panelRight || x > width - 70) continue;
      const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
      html.push(`<span class="ms-tick ms-tick-top" style="left:${(x - 6).toFixed(1)}px">${deg(wrapped, 'E', 'W')}</span>`);
    }
    for (let lat = Math.ceil(b.getSouth() / step) * step; lat <= b.getNorth(); lat += step) {
      const y = map.project([b.getEast(), lat]).y;
      if (y < 90 || y > height - 40) continue;
      html.push(`<span class="ms-tick ms-tick-right" style="top:${(y - 6).toFixed(1)}px">${deg(lat, 'N', 'S')}</span>`);
    }
    frame.innerHTML = html.join('');
  };
  map.on('move', draw);
  map.on('resize', draw);
  draw();
}

// ---------- map ----------
// The CARTO style document supplies the vector tile URL (it is versioned) and the glyph endpoint.
// Its layers are not used; the direction's own layers replace them. No top-level await: the shared
// Vite build targets browsers without it.
fetch('https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json').then((r) => r.json()).then(start);

function start(carto) {
  const sources = { carto: carto.sources.protomaps };
  if (tokens.imagery) sources.imagery = { type: 'raster', tiles: ESRI_IMAGERY.tiles, tileSize: 256, maxzoom: 19, attribution: ESRI_IMAGERY.attribution };
  if (tokens.grid) sources.graticule = { type: 'geojson', data: graticule() };

  const v = views[viewName];
  const map = new maplibregl.Map({
    container: 'map',
    style: { version: 8, glyphs: carto.glyphs, sources, layers },
    attributionControl: { compact: false },
    renderWorldCopies: true,
    center: [v.center[1], v.center[0]],
    zoom: v.zoom - 1, // MapLibre's 512-px tiles: one zoom level less than Leaflet for the same view
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

  map.on('load', () => {
    const c = COLORS[tokens.markers];
    const line = (coords) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords.map(([lat, lng]) => [lng, lat]) } });
    map.addSource('legs', { type: 'geojson', data: { type: 'FeatureCollection', features: scene.legs.map((l) => line(l.coords)) } });
    map.addLayer({ id: 'legs', type: 'line', source: 'legs', paint: { 'line-color': c.leg, 'line-width': 2, 'line-opacity': 0.7 } });
    map.addSource('route', { type: 'geojson', data: line(scene.route.coords) });
    map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': c.route, 'line-width': 3 } });

    const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
    new maplibregl.Marker({ element: el(portHtml(scene.route.from, 'from')) }).setLngLat([scene.route.from.lng, scene.route.from.lat]).addTo(map);
    new maplibregl.Marker({ element: el(portHtml(scene.route.to, 'to')) }).setLngLat([scene.route.to.lng, scene.route.to.lat]).addTo(map);
    scene.vessels.forEach((ves) => new maplibregl.Marker({ element: el(vesselHtml(ves)) }).setLngLat([ves.lng, ves.lat]).addTo(map));
    if (tokens.grid) mountFrame(map);
    map.once('idle', () => { window.__mapReady = true; });
  });
  window.__map = map;
}
