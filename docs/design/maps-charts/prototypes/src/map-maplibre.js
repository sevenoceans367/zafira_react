import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre 6 finds its worker next to its own module file, which a bundler moves. Vite builds the
// worker separately and passes its URL in; without this the map never loads (seen in this prototype).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { COLORS, mountChrome, portHtml, scene, vesselHtml, views } from './shared/mapScene.js';

// Option B: CARTO vector tiles drawn by MapLibre GL. Same provider and licence as option A,
// but the style is data, so water, land and label colours are set from code to match Zafira.
maplibregl.setWorkerUrl(workerUrl);

const STYLE_URL = {
  light: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
};
const TUNE = {
  light: { water: '#c8dbeb', land: '#f7f7f4' },
  dark: { water: '#0b1626', land: '#1e2835', hideLandcover: true },
};

const { style, view } = mountChrome({
  option: 'B',
  title: 'CARTO vector tiles',
  detail: 'MapLibre GL 6.19. Voyager and Dark Matter vector styles; water, land and sea-name language set from code.',
  styles: ['light', 'dark'],
});

const v = views[view];
const map = new maplibregl.Map({
  container: 'map',
  style: STYLE_URL[style],
  attributionControl: { compact: false },
  renderWorldCopies: true,
  center: [v.center[1], v.center[0]],
  zoom: v.zoom - 1,
});
// MapLibre uses 512px tiles, so its zoom is one less than Leaflet's for the same view.
map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

map.on('load', () => {
  const t = TUNE[style];
  for (const layer of map.getStyle().layers) {
    if (layer.id === 'background') map.setPaintProperty(layer.id, 'background-color', t.land);
    if (layer.type === 'fill' && /^water$|^water_shadow$/.test(layer.id)) map.setPaintProperty(layer.id, 'fill-color', t.water);
    // CARTO labels seas in the local language only (the Red Sea shows in Arabic); prefer the English name.
    if (/^watername_(ocean|sea)$/.test(layer.id)) map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:en'], layer.layout['text-field']]);
    if (t.hideLandcover && layer.type === 'fill' && /^(landcover|landuse|park)/.test(layer.id)) map.setLayoutProperty(layer.id, 'visibility', 'none');
  }
  const c = COLORS[style];
  const line = (coords) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords.map(([lat, lng]) => [lng, lat]) } });
  map.addSource('legs', { type: 'geojson', data: { type: 'FeatureCollection', features: scene.legs.map((l) => line(l.coords)) } });
  map.addLayer({ id: 'legs', type: 'line', source: 'legs', paint: { 'line-color': c.leg, 'line-width': 2, 'line-opacity': 0.7 } });
  map.addSource('route', { type: 'geojson', data: line(scene.route.coords) });
  map.addLayer({ id: 'route', type: 'line', source: 'route', paint: { 'line-color': c.route, 'line-width': 3 } });

  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
  new maplibregl.Marker({ element: el(portHtml(scene.route.from, 'from')) }).setLngLat([scene.route.from.lng, scene.route.from.lat]).addTo(map);
  new maplibregl.Marker({ element: el(portHtml(scene.route.to, 'to')) }).setLngLat([scene.route.to.lng, scene.route.to.lat]).addTo(map);
  scene.vessels.forEach((ves) => new maplibregl.Marker({ element: el(vesselHtml(ves)) }).setLngLat([ves.lng, ves.lat]).addTo(map));
  map.once('idle', () => { window.__mapReady = true; });
});
window.__map = map;
