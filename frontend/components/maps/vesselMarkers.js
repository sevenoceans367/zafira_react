// Vessel icons chosen in the maps design review (M2, option B "Heading arrows"): every vessel is an
// arrow pointing along its heading. Our fleet is larger, sits on a ringed disc and always shows its
// name; market vessels are small and show their name only when zoomed in or selected.
//
// V5 has no laden or ballast status yet, so the design's solid/open arrow split is not drawn: an
// arrow means underway, a square means moored or at anchor, and a dot means the heading is not known.
import L from 'leaflet';
import { mapTheme } from './mapThemes.js';
import styles from './vesselMarkers.module.css';

// The dart is placed so it turns about the point equally far from its tip and back corners, which
// keeps it inside the smallest disc at every heading.
export const DART_D = 'M12 1.45 18.7 20.15 12 15.95 5.3 20.15Z';
const STOPPED_STATUS = /moored|anchor|aground/i;
const HEADING_KEYS = ['Heading', 'TrueHeading', 'heading', 'CourseOverGround', 'COG', 'Cog', 'Course', 'course'];

/** Leaflet zoom from which market vessel names show without selecting them. */
export const MARKET_NAMES_MIN_ZOOM = 7;

const FLEET_BOX = 20;
const FLEET_GLYPH = 20;
const MARKET_BOX = 18;
const MARKET_GLYPH = 16;

/** Where a name may sit around its vessel, in order of preference. */
const NAME_SPOTS = {
  fleet: ['right', 'left', 'above', 'below'],
  market: ['below', 'above', 'right', 'left'],
  // The summary popup opens above the selected vessel, so its name goes above last.
  selectedFleet: ['right', 'left', 'below', 'above'],
  selectedMarket: ['below', 'right', 'left', 'above'],
};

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
  const vars = `--mk-ink:${marks.ink};--mk-halo:${marks.halo};--mk-surface:${marks.surface};--mk-glass:${marks.glass};--mk-glass-edge:${marks.glassEdge}`;

  return L.divIcon({
    className: styles.root,
    html: `
      <div class="${classes.join(' ')}" style="${vars}">
        ${fleet ? `<span class="${styles.disc}"></span>` : ''}
        <span class="${styles.glyph}">${vesselGlyphSvg(motion, heading, marks, fleet ? FLEET_GLYPH : MARKET_GLYPH)}</span>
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

function nameBox(spot, x, y, reach, w, h) {
  switch (spot) {
    case 'left': return { x: x - reach - w, y: y - h / 2, w, h };
    case 'above': return { x: x - w / 2, y: y - reach - h, w, h };
    case 'below': return { x: x - w / 2, y: y + reach, w, h };
    default: return { x: x + reach, y: y - h / 2, w, h };
  }
}

function boxesOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Moves each visible vessel name to the first side of its vessel where it overlaps no other name
 * and no other vessel. The selected vessel is placed first, then the fleet, then market vessels.
 * A name with no free side is hidden and shows again on hover.
 */
export function declutterNames(map) {
  const pane = map?.getPane?.('markerPane');
  if (!pane) return;
  const size = map.getSize();
  const origin = map.getContainer().getBoundingClientRect();
  const items = [];
  // Other markers (route port ends and their names) are fixed: vessel names keep clear of them.
  const fixed = [];
  pane.querySelectorAll('.leaflet-marker-icon').forEach((icon) => {
    const el = icon.querySelector(`.${styles.vessel}`);
    if (!el) {
      icon.querySelectorAll('*').forEach((part) => {
        const r = part.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          fixed.push({ x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height });
        }
      });
      return;
    }
    if (!icon._leaflet_pos) return;
    const point = map.layerPointToContainerPoint(icon._leaflet_pos);
    const name = el.querySelector(`.${styles.name}`);
    const fleet = el.classList.contains(styles.fleet);
    const half = (fleet ? FLEET_BOX : MARKET_BOX) / 2;
    const gap = parseFloat(getComputedStyle(el).getPropertyValue('--name-gap')) || 4;
    items.push({
      el,
      fleet,
      selected: el.classList.contains(styles.selected),
      x: point.x,
      y: point.y,
      half,
      reach: half + gap,
      // Names hidden by CSS (market vessels zoomed out) measure 0 and take no space.
      w: name?.offsetWidth || 0,
      h: name?.offsetHeight || 0,
    });
  });

  const marks = items.map((item) => ({
    item,
    box: { x: item.x - item.half, y: item.y - item.half, w: item.half * 2, h: item.half * 2 },
  }));
  const placed = [...fixed];
  const rank = (item) => (item.selected ? 0 : item.fleet ? 1 : 2);
  items
    .filter((item) => item.w > 0)
    .sort((a, b) => rank(a) - rank(b))
    .forEach((item) => {
      const free = (box) => !placed.some((other) => boxesOverlap(box, other))
        && !marks.some((mark) => mark.item !== item && boxesOverlap(box, mark.box));
      const inside = (box) => box.x >= 0 && box.y >= 0
        && box.x + box.w <= size.x && box.y + box.h <= size.y;
      const kind = item.fleet ? 'Fleet' : 'Market';
      const spots = NAME_SPOTS[item.selected ? `selected${kind}` : kind.toLowerCase()];
      const boxes = spots.map((spot) => [spot, nameBox(spot, item.x, item.y, item.reach, item.w, item.h)]);
      const pick = boxes.find(([, box]) => free(box) && inside(box))
        || boxes.find(([, box]) => free(box));
      if (item.selected && !pick) {
        placed.push(boxes[0][1]);
        item.el.dataset.nameSpot = boxes[0][0];
        return;
      }
      if (!pick) {
        item.el.dataset.nameSpot = 'hidden';
        return;
      }
      placed.push(pick[1]);
      item.el.dataset.nameSpot = pick[0];
    });
  items.filter((item) => item.w === 0).forEach((item) => {
    delete item.el.dataset.nameSpot;
  });
}

/**
 * Keeps vessel names from overlapping: re-runs declutterNames whenever markers are added, moved or
 * restyled, and after every zoom. Returns a function that stops it.
 */
export function attachNameDeclutter(map) {
  const pane = map?.getPane?.('markerPane');
  if (!pane || typeof MutationObserver === 'undefined') return () => {};
  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      declutterNames(map);
    });
  };
  const observer = new MutationObserver(schedule);
  observer.observe(pane, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  map.on('zoomend viewreset resize', schedule);
  schedule();
  return () => {
    observer.disconnect();
    map.off('zoomend viewreset resize', schedule);
    if (frame) cancelAnimationFrame(frame);
  };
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
