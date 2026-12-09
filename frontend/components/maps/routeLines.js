// Route lines chosen in the maps design review (M3, option B "Sailed and to go"): the part already
// sailed is a solid line and the part still to sail is dashed, split at the vessel. A route with no
// vessel on it (an estimate) is one solid line. A ring marks the start port and a square the end port.
// Per the review, no information card is drawn on the line.
import L from 'leaflet';
import { mapTheme } from './mapThemes.js';
import styles from './routeLines.module.css';

const LINE_WIDTH = 3.5;
const CASING = 2;
const TO_GO_DASH = '7 6';

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function validPoints(waypoints) {
  return (waypoints || []).filter((wp) => Number.isFinite(wp?.lat) && Number.isFinite(wp?.lng));
}

/** Shifts longitudes so a line crossing the antimeridian is drawn the short way. */
function unwrap(points) {
  let prev = null;
  return points.map((p) => {
    let lng = p.lng;
    if (prev != null) {
      while (lng - prev > 180) lng -= 360;
      while (prev - lng > 180) lng += 360;
    }
    prev = lng;
    return [p.lat, lng];
  });
}

function casedLine(group, latlngs, color, halo, { dashed = false } = {}) {
  L.polyline(latlngs, {
    color: halo,
    weight: LINE_WIDTH + CASING * 2,
    opacity: 0.9,
    lineCap: 'round',
    lineJoin: 'round',
    interactive: false,
  }).addTo(group);
  L.polyline(latlngs, {
    color,
    weight: LINE_WIDTH,
    opacity: 1,
    lineCap: dashed ? 'butt' : 'round',
    lineJoin: 'round',
    dashArray: dashed ? TO_GO_DASH : null,
    interactive: false,
  }).addTo(group);
}

function portEnd(group, latlng, name, kind, color, marks) {
  const mark = kind === 'start' ? styles.start : styles.finish;
  const vars = `--rl-c:${color};--rl-ink:${marks.ink};--rl-halo:${marks.halo};--rl-surface:${marks.surface}`;
  L.marker(latlng, {
    icon: L.divIcon({
      className: styles.root,
      html: `<span class="${styles.end}" style="${vars}"><i class="${mark}"></i>${
        name ? `<span class="${styles.port}" title="${escapeHtml(name)}">${escapeHtml(name)}</span>` : ''
      }</span>`,
      iconSize: [14, 14],
      iconAnchor: [7, 7],
    }),
    interactive: false,
    keyboard: false,
  }).addTo(group);
}

/**
 * One route as a Leaflet layer group.
 * `split` ({lat, lng, segmentIndex}) is the vessel's place on the route; without it the route is solid.
 * `colorKey` picks the theme colour: 'leg' for a voyage leg, 'route' for an estimate route.
 */
export function routeLayer({
  waypoints,
  split = null,
  themeId = 'light',
  colorKey = 'leg',
  fromName = '',
  toName = '',
} = {}) {
  const points = validPoints(waypoints);
  if (points.length < 2) return null;
  const marks = mapTheme(themeId).marks;
  const color = marks[colorKey] || marks.leg;
  const group = L.layerGroup();

  const canSplit = split
    && Number.isFinite(split.lat)
    && Number.isFinite(split.lng)
    && Number.isInteger(split.segmentIndex)
    && split.segmentIndex >= 0
    && split.segmentIndex < points.length - 1;

  if (canSplit) {
    const cut = split.segmentIndex + 1;
    const all = unwrap([...points.slice(0, cut), { lat: split.lat, lng: split.lng }, ...points.slice(cut)]);
    casedLine(group, all.slice(cut), color, marks.halo, { dashed: true });
    casedLine(group, all.slice(0, cut + 1), color, marks.halo);
    portEnd(group, all[0], fromName, 'start', color, marks);
    portEnd(group, all[all.length - 1], toName, 'finish', color, marks);
  } else {
    const all = unwrap(points);
    casedLine(group, all, color, marks.halo);
    portEnd(group, all[0], fromName, 'start', color, marks);
    portEnd(group, all[all.length - 1], toName, 'finish', color, marks);
  }
  return group;
}
