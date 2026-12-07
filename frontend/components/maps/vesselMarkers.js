// Vessel icons chosen in the maps design review (M2, option B "Heading arrows"): every vessel is an
// arrow pointing along its heading. Our fleet is larger, sits on a ringed disc and always shows its
// name; market vessels are small and show their name only when zoomed in or selected.
//
// V5 has no laden or ballast status yet, so the design's solid/open arrow split is not drawn: an
// arrow means underway, a square means moored or at anchor, and a dot means the heading is not known.
import L from 'leaflet';
import { mapTheme } from './mapThemes.js';
import styles from './vesselMarkers.module.css';

const DART_D = 'M12 2.5 18.7 21.2 12 17 5.3 21.2Z';
const STOPPED_STATUS = /moored|anchor|aground/i;
const HEADING_KEYS = ['Heading', 'TrueHeading', 'heading', 'CourseOverGround', 'COG', 'Cog', 'Course', 'course'];

/** Leaflet zoom from which market vessel names show without selecting them. */
export const MARKET_NAMES_MIN_ZOOM = 7;

const FLEET_BOX = 32;
const MARKET_BOX = 18;

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function validHeading(raw) {
  if (raw == null || String(raw).trim() === '') return null;
  const n = Number(raw);
  // AIS sends 511 (heading) or 360 (course) when the value is not available.
  return Number.isFinite(n) && n >= 0 && n < 360 ? n : null;
}

/** Heading in degrees: the AIS heading or course when sent, else the bearing of the planned route. */
export function vesselHeading(vessel) {
  for (const key of HEADING_KEYS) {
    const heading = validHeading(vessel?.[key]);
    if (heading != null) return heading;
  }
  return validHeading(vessel?.routeHeading);
}

/** 'stopped' (moored, at anchor or aground), 'underway' (heading known) or 'unknown'. */
export function vesselMotion(vessel) {
  const nav = String(
    vessel?.NavigationStatus || vessel?.NavStatus || vessel?.NavigationalStatus || '',
  );
  if (STOPPED_STATUS.test(nav)) return 'stopped';
  return vesselHeading(vessel) == null ? 'unknown' : 'underway';
}

/** Bearing in degrees from a to b ({lat, lng}). */
export function bearingBetween(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat))
    - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** SVG for one vessel glyph. */
export function vesselGlyphSvg(motion, heading, marks, size) {
  if (motion === 'stopped') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="5.5" width="13" height="13" rx="2" fill="${marks.stopped}" stroke="${marks.halo}" stroke-width="2"/></svg>`;
  }
  if (motion === 'unknown') {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" fill="${marks.underway}" stroke="${marks.halo}" stroke-width="2"/></svg>`;
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(heading)}deg)"><path d="${DART_D}" fill="${marks.underway}" stroke="${marks.halo}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

/** Leaflet icon for one vessel. */
export function vesselIcon(vessel, { name, fleet = false, selected = false, themeId = 'light' } = {}) {
  const marks = mapTheme(themeId).marks;
  const motion = vesselMotion(vessel);
  const heading = vesselHeading(vessel) ?? 0;
  const box = fleet ? FLEET_BOX : MARKET_BOX;
  const classes = [styles.vessel, fleet ? styles.fleet : styles.market];
  if (selected) classes.push(styles.selected);
  const label = String(name || 'Vessel').slice(0, 28);
  const vars = `--mk-ink:${marks.ink};--mk-halo:${marks.halo};--mk-surface:${marks.surface}`;

  return L.divIcon({
    className: styles.root,
    html: `
      <div class="${classes.join(' ')}" style="${vars}">
        ${fleet ? `<span class="${styles.disc}"></span>` : ''}
        <span class="${styles.glyph}">${vesselGlyphSvg(motion, heading, marks, fleet ? 26 : 16)}</span>
        <span class="${styles.name}">${escapeHtml(label)}</span>
      </div>
    `,
    iconSize: [box, box],
    iconAnchor: [box / 2, box / 2],
  });
}

/** Shows market vessel names once the map is zoomed in far enough. */
export function syncMarketNames(map, { minZoom = MARKET_NAMES_MIN_ZOOM } = {}) {
  const container = map?.getContainer?.();
  if (!container) return;
  container.classList.toggle(styles.showMarketNames, map.getZoom() >= minZoom);
}

/** Legend rows (HTML-free data) for the vessel glyphs. */
export function vesselLegendRows(themeId = 'light') {
  const marks = mapTheme(themeId).marks;
  return [
    { key: 'underway', svg: vesselGlyphSvg('underway', 0, marks, 16), text: 'Underway, pointing along its heading' },
    { key: 'stopped', svg: vesselGlyphSvg('stopped', 0, marks, 16), text: 'Moored or at anchor' },
    { key: 'unknown', svg: vesselGlyphSvg('unknown', 0, marks, 16), text: 'Heading not known' },
  ];
}
