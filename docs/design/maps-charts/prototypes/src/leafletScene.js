// Leaflet drawing of the shared scene, used by option A (CARTO raster) and option C (Esri ocean).
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { COLORS, portHtml, scene, vesselHtml, views } from './shared/mapScene.js';

export function drawLeaflet({ style, view, layers }) {
  const map = L.map('map', { zoomControl: true, worldCopyJump: true, attributionControl: true });
  map.attributionControl.setPrefix(false);
  map.zoomControl.setPosition('topright');
  let pending = 0;
  const done = () => { pending -= 1; if (pending === 0) window.__mapReady = true; };
  layers.forEach(({ url, attribution, opts }) => {
    pending += 1;
    L.tileLayer(url, { attribution, ...opts }).once('load', done).addTo(map);
  });
  const c = COLORS[style];
  scene.legs.forEach((leg) => L.polyline(leg.coords, { color: c.leg, weight: 2, opacity: 0.7 }).addTo(map));
  L.polyline(scene.route.coords, { color: c.route, weight: 3, opacity: 0.95 }).addTo(map);
  const icon = (html) => L.divIcon({ html, className: 'leaflet-div-icon-reset', iconSize: [0, 0] });
  L.marker([scene.route.from.lat, scene.route.from.lng], { icon: icon(portHtml(scene.route.from, 'from')) }).addTo(map);
  L.marker([scene.route.to.lat, scene.route.to.lng], { icon: icon(portHtml(scene.route.to, 'to')) }).addTo(map);
  scene.vessels.forEach((v) => L.marker([v.lat, v.lng], { icon: icon(vesselHtml(v)) }).addTo(map));
  const v = views[view];
  map.setView(v.center, v.zoom);
  window.__map = map;
  return map;
}
