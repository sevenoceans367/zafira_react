// Shared pieces for the M3 (route lines) option pages: the camera on both routes, cased lines, HTML markers
// and the start and end port marks. Builds on map-markers-kit.js (basemap, data, geometry, chrome).
import { maplibregl, routes, T, createMap, lineF, esc, fmtNm } from './map-markers-kit.js';
import './map-routes-kit.css';

export const routeColor = (t, r) => (r.kind === 'estimate' ? t.route : t.leg);

export function routeBounds() {
  const all = routes.flatMap((r) => r.pts);
  return [[Math.min(...all.map((p) => p.lng)), Math.min(...all.map((p) => p.lat))], [Math.max(...all.map((p) => p.lng)), Math.max(...all.map((p) => p.lat))]];
}

/** Map framed on both routes, leaving room on the right for the page panel. */
export function routesMap({ style, padding = { top: 70, bottom: 70, left: 70, right: 380 }, container }) {
  return createMap({ style, bounds: routeBounds(), padding, controls: 'bottom-right', container });
}

/** Line with a casing underneath so it reads over water, land and labels in both modes. */
export function addCasedLine(map, id, pts, color, t, { width = 3.5, casing = 2, dash = null, casingOpacity = 0.9 } = {}) {
  map.addSource(id, { type: 'geojson', data: lineF(pts) });
  map.addLayer({
    id: `${id}-casing`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': t.halo, 'line-width': width + casing * 2, 'line-opacity': casingOpacity },
  });
  map.addLayer({
    id, type: 'line', source: id, layout: { 'line-cap': dash ? 'butt' : 'round', 'line-join': 'round' },
    paint: { 'line-color': color, 'line-width': width, ...(dash ? { 'line-dasharray': dash } : {}) },
  });
}

/** DOM marker; `html` is the element's inner markup. */
export function htmlMarker(map, lngLat, html, className, anchor = 'center', offset = [0, 0]) {
  const el = document.createElement('div');
  el.className = className;
  el.innerHTML = html;
  new maplibregl.Marker({ element: el, anchor, offset }).setLngLat([lngLat.lng, lngLat.lat]).addTo(map);
  return el;
}

// Which side each port label sits on, so labels stay off the lines.
const PORT_SIDE = { Mumbai: 'e', Aqaba: 'e', 'Kandla (IND)': 'w', 'Paradip (IND)': 'w' };

/**
 * Start (ring) and end (square) marks with the port name. `style` 'pill' gives a labelled pill (option A);
 * 'plain' gives a quieter text label.
 */
export function addPortEnds(map, r, t, { look = 'plain' } = {}) {
  const color = routeColor(t, r);
  const end = (p, name, full, kind) => htmlMarker(
    map, p,
    `<i class="rk-mark rk-${kind}" style="--c:${color}"></i><span class="rk-port rk-${look}" title="${esc(full)}">${look === 'pill' ? `<small>${kind === 'start' ? 'From' : 'To'}</small>` : ''}${esc(name)}</span>`,
    `rk-end rk-side-${PORT_SIDE[name] || 'e'}`,
  );
  return [end(r.pts[0], r.from, r.fromFull, 'start'), end(r.pts.at(-1), r.to, r.toFull, 'finish')];
}

/** Legend rows for the two routes (real names and distances). */
export const routeLegendRows = (t, swatch = 'sw-line') => routes.map((r) => `
  <div class="kit-row"><span class="sw ${swatch}" style="color:${routeColor(t, r)}"></span><span><b>${esc(r.title)}</b>, ${esc(r.from)} to ${esc(r.to)}, ${fmtNm(r.nm)}</span></div>`).join('');

export const endsLegend = (t) => `
  <div class="kit-row"><svg width="24" height="14" viewBox="0 0 24 14" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="${t.surface}" stroke="${t.ink}" stroke-width="2.5"/><rect x="14" y="2" width="9" height="9" rx="1.5" fill="${t.ink}" stroke="${t.halo}" stroke-width="1.5"/></svg>Ring: start port. Square: end port.</div>`;
