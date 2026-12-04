// Shared kit for the M2 (vessel icons) and M3 (route lines) option pages.
// The basemap set-up is copied from map-maplibre.js and the leg maths from shared/mapScene.js, so the round-1
// files stay untouched. Every value that is not in data/maps.json is built here and flagged `sample`.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import data from '../data/maps.json';
import './map-markers-kit.css';

maplibregl.setWorkerUrl(workerUrl);
export { maplibregl, data };

// ---------------------------------------------------------------- page params and theme tokens

export function params() {
  const q = new URLSearchParams(location.search);
  return {
    style: q.get('style') === 'dark' ? 'dark' : 'light',
    state: q.get('state') === 'selected' ? 'selected' : 'normal',
    sel: q.get('sel') || 'POLYAIGOS',
  };
}

// Status colours were checked with the dataviz palette validator against water and land in both modes
// (all pairs: CVD and normal-vision separation pass, contrast >= 3:1). Shape carries status too, never colour alone.
export const T = {
  light: {
    water: '#c8dbeb', land: '#f7f7f4', ink: '#1b2430', muted: '#5b6675', surface: '#ffffff', halo: '#ffffff',
    navy: '#274670', accent: '#e4561b', route: '#e4561b', leg: '#274670',
    laden: '#1757ac', ballast: '#c24b12', port: '#00806a',
    market: '#5d6b7f', cluster: '#46566b', clusterInk: '#ffffff', fleet: '#c24b12',
  },
  dark: {
    water: '#0b1626', land: '#1e2835', ink: '#e6ebf2', muted: '#98a6b8', surface: '#152030', halo: '#0b1626',
    navy: '#9bb8e2', accent: '#ff7d4b', route: '#ff7d4b', leg: '#9bb8e2',
    laden: '#519ced', ballast: '#f47230', port: '#00b894',
    market: '#8a9ab0', cluster: '#a9b7ca', clusterInk: '#0b1626', fleet: '#f47230',
  },
};

// ---------------------------------------------------------------- formatting

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtNm = (n) => `${Math.round(n).toLocaleString('en-US')} NM`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');
export const fmtDay = (ms) => { const d = new Date(ms); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
export const fmtWhen = (ms) => { const d = new Date(ms); return `${fmtDay(ms)}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; };
export const SAMPLE_TAG = '<span class="sample" title="Sample value made up for this prototype">sample</span>';

const firstName = (label) => String(label || '').split(' /')[0].replace(/\s*\([A-Z]{3}\)$/, '').trim();
const countryCode = (label) => (String(label || '').match(/\(([A-Z]{3})\)\s*$/) || [])[1] || '';
export const portName = (label) => { const n = firstName(label); const c = countryCode(label); return c ? `${n} (${c})` : n; };
// 'BULK CARRIER - SUPRAMAX' -> 'Bulk carrier, Supramax'; tokens with digits keep their case (LR1).
export const vesselType = (raw) => String(raw || '').split(' - ').map((part) => {
  const words = part.split(' ').map((w) => (/\d/.test(w) ? w : w.toLowerCase()));
  const s = words.join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}).join(', ');

// ---------------------------------------------------------------- geometry (nautical miles, great circle)

const toRad = (d) => (d * Math.PI) / 180;
export function nmBetween(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.sqrt(h));
}
export function bearing(a, b) {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
function measure(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + nmBetween(pts[i - 1], pts[i]));
  return cum;
}
/** Point at `frac` (0..1) of the geometric length, with the segment heading. */
export function pointAt(pts, frac) {
  const cum = measure(pts);
  const target = cum.at(-1) * Math.min(Math.max(frac, 0), 1);
  for (let i = 1; i < pts.length; i += 1) {
    if (target <= cum[i] || i === pts.length - 1) {
      const seg = cum[i] - cum[i - 1];
      const t = seg ? (target - cum[i - 1]) / seg : 0;
      const a = pts[i - 1];
      const b = pts[i];
      // Zero-length segments (duplicated berth points) have no heading; look ahead for one that does.
      let j = i;
      while (j < pts.length - 1 && nmBetween(pts[j - 1], pts[j]) < 0.01) j += 1;
      return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t, heading: bearing(pts[j - 1], pts[j]), index: i };
    }
  }
  return { ...pts[0], heading: 0, index: 1 };
}
/** [sailed, remaining] split of a waypoint list at `frac`. */
export function splitAt(pts, frac) {
  const p = pointAt(pts, frac);
  const at = { lat: p.lat, lng: p.lng };
  return [[...pts.slice(0, p.index), at], [at, ...pts.slice(p.index)]];
}
/** Closest point on the route to `p`: distance off the route and fraction along it. */
export function closestOnRoute(pts, p) {
  const cum = measure(pts);
  let best = { distNm: Infinity };
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    const k = Math.cos(toRad((a.lat + b.lat) / 2));
    const ax = a.lng * k; const ay = a.lat; const bx = b.lng * k; const by = b.lat;
    const px = p.lng * k; const py = p.lat;
    const dx = bx - ax; const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.min(Math.max(((px - ax) * dx + (py - ay) * dy) / len2, 0), 1) : 0;
    const q = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
    const d = nmBetween(q, p);
    if (d < best.distNm) best = { distNm: d, ...q, alongNm: cum[i - 1] + (cum[i] - cum[i - 1]) * t };
  }
  return { ...best, frac: best.alongNm / cum.at(-1) };
}

// ---------------------------------------------------------------- real data, plus flagged sample values

// Sample clock so the ETAs in screenshots do not move. All ETAs = this time + distance to go / sample speed.
export const SAMPLE_NOW = Date.UTC(2026, 11, 4, 12, 0);
export const toHour = (ms) => Math.round(ms / 3600e3) * 3600e3;
// No AIS on the test stack: each fleet vessel is placed part-way along its declared leg (same fractions as round 1).
const FRACTION = { 'OCEAN CHARM': 0.45, POLYAIGOS: 0.55, CRANE: 0.35 };
const SAMPLE_DYNAMIC = {
  'OCEAN CHARM': { status: 'laden', speedKn: 11.5 },
  POLYAIGOS: { status: 'laden', speedKn: 12.0 },
  CRANE: { status: 'ballast', speedKn: 12.5 },
};

export const fleet = data.fleet.map((f) => {
  const leg = data.legs.find((l) => l.vessel === f.name);
  const pts = leg.waypoints;
  const frac = FRACTION[f.name] ?? 0.5;
  const pos = pointAt(pts, frac);
  const dyn = SAMPLE_DYNAMIC[f.name] ?? { status: 'laden', speedKn: 12 };
  const toGoNm = leg.nm * (1 - frac);
  const sailedNm = leg.nm * frac;
  return {
    name: f.name,
    imo: f.imo,
    type: vesselType(f.vesselType),
    voyageNo: f.voyageNo,
    contract: f.contract === 'spot' ? 'Spot' : f.contract,
    cargo: f.cargo,
    fromFull: f.from,
    toFull: f.to,
    from: portName(f.from),
    to: portName(f.to),
    legNm: leg.nm,
    pts,
    frac,
    lat: pos.lat,
    lng: pos.lng,
    heading: pos.heading,
    // sample from here down
    status: dyn.status,
    speedKn: dyn.speedKn,
    sailedNm,
    toGoNm,
    etaMs: toHour(SAMPLE_NOW + (toGoNm / dyn.speedKn) * 3600e3),
    departedMs: toHour(SAMPLE_NOW - (sailedNm / dyn.speedKn) * 3600e3),
  };
});

export const STATUS_LABEL = { laden: 'Laden', ballast: 'Ballast', port: 'In port or at anchor' };
export const STATUS_SHORT = { laden: 'Laden', ballast: 'Ballast', port: 'In port' };

// The two routes every M3 option draws.
export const routes = (() => {
  const est = data.estimateRoute;
  const crane = data.legs.find((l) => l.vessel === 'CRANE');
  const craneVessel = fleet.find((v) => v.name === 'CRANE');
  return [
    {
      id: 'estimate', kind: 'estimate', title: 'Estimate 39, leg 2', short: 'Estimate 39',
      from: firstName(est.origin), to: firstName(est.destination), fromFull: est.origin, toFull: est.destination,
      nm: est.nm, pts: est.waypoints,
      // sample: the estimate is a plan, nobody is sailing it. Options that need a vessel on it use a sample one.
      sample: { frac: 0.42, speedKn: 12.5, departMs: Date.UTC(2026, 11, 10, 8, 0), etaMs: toHour(Date.UTC(2026, 11, 10, 8, 0) + (est.nm / 12.5) * 3600e3) },
      labelAt: 0.3,
    },
    {
      id: 'crane', kind: 'leg', title: 'CRANE, voyage DRY001', short: 'CRANE',
      from: portName(fleet.find((v) => v.name === 'CRANE').fromFull), to: craneVessel.to,
      fromFull: craneVessel.fromFull, toFull: craneVessel.toFull,
      nm: crane.nm, pts: crane.waypoints,
      sample: { frac: craneVessel.frac, speedKn: craneVessel.speedKn, departMs: craneVessel.departedMs, etaMs: craneVessel.etaMs },
      labelAt: 0.78,
    },
  ];
})();

// Named straits, canals and capes with public coordinates. A route "passes" one when it comes within 40 NM.
// In the app these would come from the routing provider's passage data; here they are found by distance.
export const PASSAGES = [
  { name: 'Bab-el-Mandeb', kind: 'Strait', lat: 12.58, lng: 43.33, side: 'sw' },
  { name: 'Strait of Tiran', kind: 'Strait', lat: 27.97, lng: 34.45, side: 'e' },
  { name: 'Suez Canal', kind: 'Canal', lat: 29.93, lng: 32.56, side: 'w' },
  { name: 'Strait of Hormuz', kind: 'Strait', lat: 26.57, lng: 56.25, side: 'n' },
  { name: 'Cape Comorin', kind: 'Cape', lat: 8.08, lng: 77.55, side: 'w' },
  { name: 'Dondra Head', kind: 'Cape', lat: 5.92, lng: 80.59, side: 'se' },
  { name: 'Palk Strait', kind: 'Strait', lat: 10.0, lng: 79.7, side: 'e' },
  { name: 'Singapore Strait', kind: 'Strait', lat: 1.2, lng: 103.9, side: 's' },
  { name: 'Bosphorus', kind: 'Strait', lat: 41.12, lng: 29.07, side: 'n' },
];
export function passagesOn(route) {
  return PASSAGES.map((p) => ({ ...p, hit: closestOnRoute(route.pts, p) }))
    .filter((p) => p.hit.distNm <= 40)
    .map((p) => ({ ...p, alongNm: p.hit.frac * route.nm }))
    .sort((a, b) => a.alongNm - b.alongNm);
}

// ---------------------------------------------------------------- sample market vessels (fixed seed, sea only)

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Hand-drawn lanes through open water: [lng, lat, max sideways spread in degrees]. Spread is small in straits.
const LANES = [
  { n: 10, pts: [[-5.4, 35.95, 0.04], [-2, 36.2, 0.25], [3, 37.5, 0.35], [8, 37.8, 0.35], [11.4, 37.35, 0.1], [15, 35.3, 0.45], [20, 34.4, 0.5], [25, 33.9, 0.4], [29.5, 32.3, 0.35], [32.3, 31.5, 0.06]] },
  { n: 5, pts: [[29.4, 41.6, 0.08], [30.5, 42.6, 0.35], [33, 43.3, 0.45], [35.5, 42.75, 0.3], [38, 42.0, 0.35], [40.5, 41.75, 0.2]] },
  { n: 12, pts: [[32.68, 29.55, 0.03], [32.98, 29.0, 0.04], [33.31, 28.3, 0.05], [34.5, 27.0, 0.2], [35.3, 26.0, 0.25], [36.6, 24.0, 0.3], [38.0, 21.5, 0.35], [39.6, 19.0, 0.35], [40.6, 16.6, 0.25], [42.0, 14.3, 0.2], [43.0, 13.1, 0.08], [43.36, 12.59, 0.03]] },
  { n: 8, pts: [[43.6, 12.45, 0.06], [44.8, 12.0, 0.2], [46.5, 12.2, 0.3], [48.5, 12.6, 0.35], [50.5, 13.0, 0.3], [52.5, 13.4, 0.25]] },
  { n: 10, pts: [[53.5, 14.2, 0.4], [58.8, 15.8, 0.9], [64.6, 17.3, 0.9], [69.5, 18.6, 0.6], [72.3, 18.82, 0.06]] },
  { n: 7, pts: [[56.45, 26.5, 0.03], [57.0, 25.9, 0.1], [58.0, 24.8, 0.18], [59.2, 24.2, 0.25], [61.0, 22.8, 0.5], [64.0, 20.6, 0.8], [67.5, 19.8, 0.8]] },
  { n: 9, pts: [[56.0, 26.45, 0.04], [55.4, 25.95, 0.05], [54.3, 26.2, 0.15], [52.8, 26.3, 0.2], [51.6, 27.0, 0.2], [50.6, 27.8, 0.2], [49.6, 28.7, 0.15]] },
  { n: 5, route: 'CRANE', from: 0.08, to: 0.45, spread: 0.12 },
  { n: 8, pts: [[73.0, 8.9, 0.15], [76.5, 7.3, 0.35], [79.6, 5.7, 0.12], [81.5, 5.5, 0.12], [84.0, 5.8, 0.35], [88.0, 5.9, 0.45], [92.0, 6.2, 0.3], [94.6, 6.4, 0.12], [97.2, 5.9, 0.12], [98.6, 5.25, 0.06]] },
  { n: 8, pts: [[98.6, 5.25, 0.06], [99.7, 4.0, 0.1], [100.7, 2.95, 0.08], [101.3, 2.45, 0.05], [102.4, 1.88, 0.04], [103.3, 1.3, 0.02], [103.95, 1.2, 0.01], [104.4, 1.27, 0.02]] },
  { n: 8, pts: [[104.6, 1.6, 0.08], [105.5, 3.2, 0.35], [107.2, 6.0, 0.5], [109.6, 10.0, 0.35], [110.6, 13.2, 0.35], [111.0, 17.6, 0.3], [113.2, 19.6, 0.4], [114.3, 21.5, 0.15]] },
  { n: 4, route: 'POLYAIGOS', from: 0.05, to: 0.9, spread: 0.15 },
  { n: 5, pts: [[80.55, 13.1, 0.04], [82.0, 15.0, 0.25], [84.4, 17.4, 0.12], [87.0, 20.2, 0.12], [88.1, 20.9, 0.08], [90.5, 21.2, 0.15], [91.4, 21.5, 0.06]] },
  { n: 5, pts: [[52.6, 11.0, 0.25], [52.8, 8.0, 0.5], [50.6, 4.0, 0.5], [47.6, 0.5, 0.5], [43.4, -3.0, 0.4], [41.0, -6.5, 0.35]] },
];
// Anchorages off real ports: sample vessels here are "in port or at anchor".
const ANCHORAGES = [
  [56.55, 25.2, 4], [104.05, 1.24, 3], [32.35, 31.52, 2], [55.0, 25.27, 2], [72.68, 18.85, 2],
  [79.78, 6.95, 2], [101.2, 2.95, 2], [101.1, 12.55, 1], [69.6, 22.6, 2], [41.45, 41.68, 1], [39.05, 21.45, 1],
];

function sampleMarket(seed = 20261204) {
  const rnd = mulberry32(seed);
  const out = [];
  const add = (lng, lat, heading, status) => {
    const id = out.length + 1;
    out.push({ id, label: `Sample ${String(id).padStart(3, '0')}`, lng, lat, heading, status });
  };
  for (const lane of LANES) {
    let pts;
    let spreads;
    if (lane.route) {
      const leg = data.legs.find((l) => l.vessel === lane.route).waypoints;
      pts = [];
      for (let k = 0; k <= 20; k += 1) pts.push(pointAt(leg, lane.from + ((lane.to - lane.from) * k) / 20));
      spreads = pts.map(() => lane.spread);
    } else {
      pts = lane.pts.map(([lng, lat]) => ({ lng, lat }));
      spreads = lane.pts.map((p) => p[2]);
    }
    for (let k = 0; k < lane.n; k += 1) {
      const frac = rnd();
      const p = pointAt(pts, frac);
      const i = p.index;
      const spread = spreads[i - 1] + (spreads[i] - spreads[i - 1]) * 0.5;
      // Sideways offset, perpendicular to the lane direction.
      const h = toRad(p.heading);
      const off = (rnd() * 2 - 1) * spread;
      const lng = p.lng + Math.cos(h) * off;
      const lat = p.lat - Math.sin(h) * off;
      const reverse = rnd() < 0.5;
      add(lng, lat, (p.heading + (reverse ? 180 : 0) + (rnd() * 16 - 8) + 360) % 360, rnd() < 0.55 ? 'laden' : 'ballast');
    }
  }
  for (const [lng, lat, n] of ANCHORAGES) {
    for (let k = 0; k < n; k += 1) add(lng + (rnd() * 2 - 1) * 0.05, lat + (rnd() * 2 - 1) * 0.04, rnd() * 360, 'port');
  }
  return out;
}
export const market = sampleMarket();

// ---------------------------------------------------------------- GeoJSON helpers

export const fc = (features) => ({ type: 'FeatureCollection', features });
export const pointF = (lng, lat, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [lng, lat] } });
export const lineF = (pts, properties = {}) => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lng, p.lat]) } });

// ---------------------------------------------------------------- map

const STYLE_URL = {
  light: 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
};
// Fixed views. World is the round-1 world view (MapLibre zoom = Leaflet zoom - 1).
export const VIEWS = { world: { center: [64, 25], zoom: 3 } };
export const LABEL_FONT = ['Open Sans Bold'];

/** Map with the M1 option B basemap (CARTO vector, recoloured to Zafira blues). */
export function createMap({ style, view = VIEWS.world, bounds, padding, controls = 'top-right', container = 'map' }) {
  const map = new maplibregl.Map({
    container,
    style: STYLE_URL[style],
    attributionControl: { compact: false },
    renderWorldCopies: true,
    ...(bounds ? { bounds, fitBoundsOptions: { padding } } : { center: view.center, zoom: view.zoom }),
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), controls);
  window.__map = map;
  const ready = new Promise((resolve) => {
    map.on('load', () => {
      const t = T[style];
      for (const layer of map.getStyle().layers) {
        if (layer.id === 'background') map.setPaintProperty(layer.id, 'background-color', t.land);
        if (layer.type === 'fill' && /^water$|^water_shadow$/.test(layer.id)) map.setPaintProperty(layer.id, 'fill-color', t.water);
        if (/^watername_(ocean|sea)$/.test(layer.id)) map.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:en'], layer.layout['text-field']]);
        if (style === 'dark' && layer.type === 'fill' && /^(landcover|landuse|park)/.test(layer.id)) map.setLayoutProperty(layer.id, 'visibility', 'none');
      }
      resolve(map);
    });
  });
  map.on('error', (e) => console.warn('map error', e?.error?.message || e));
  return { map, ready };
}

/** Sets window.__mapReady once everything added so far has rendered and tiles have loaded. */
export function markReady(map) {
  window.__mapReady = false;
  const done = () => {
    if (map.areTilesLoaded() && map.isStyleLoaded()) window.__mapReady = true;
    else map.once('idle', done);
  };
  map.once('idle', done);
  map.triggerRepaint();
}

/** Checks which sample positions in the current view fall on the basemap water layer. Used by the capture script. */
window.__checkWater = () => {
  const map = window.__map;
  const b = map.getBounds();
  const res = [];
  for (const v of market) {
    if (!b.contains([v.lng, v.lat])) continue;
    const pt = map.project([v.lng, v.lat]);
    if (pt.x < 2 || pt.y < 2 || pt.x > map.getCanvas().clientWidth - 2 || pt.y > map.getCanvas().clientHeight - 2) continue;
    const onWater = map.queryRenderedFeatures(pt, { layers: ['water'] }).length > 0;
    res.push({ id: v.id, onWater, lng: +v.lng.toFixed(3), lat: +v.lat.toFixed(3) });
  }
  return res;
};
window.__marketCount = market.length;
window.__market = market.map((v) => ({ id: v.id, lng: v.lng, lat: v.lat }));

// ---------------------------------------------------------------- canvas icons

/** Registers a canvas-drawn icon. `draw(ctx)` paints in CSS pixels on a w x h box. */
export function addIcon(map, id, w, h, draw, extra = () => ({})) {
  const pr = 2;
  const c = document.createElement('canvas');
  c.width = Math.round(w * pr);
  c.height = Math.round(h * pr);
  const ctx = c.getContext('2d');
  ctx.scale(pr, pr);
  draw(ctx);
  if (map.hasImage(id)) map.removeImage(id);
  map.addImage(id, ctx.getImageData(0, 0, c.width, c.height), { pixelRatio: pr, ...extra(pr) });
}
export const noExtra = () => ({});

/** Dart (arrow head) centred on (cx, cy), pointing up, half-height s. */
export function dartPath(ctx, cx, cy, s) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - s);
  ctx.lineTo(cx + 0.74 * s, cy + 0.86 * s);
  ctx.lineTo(cx, cy + 0.42 * s);
  ctx.lineTo(cx - 0.74 * s, cy + 0.86 * s);
  ctx.closePath();
}
/** SVG path string of the same dart in a 24 x 24 box, for HTML markers and legends. */
export const DART_D = 'M12 2.5 18.7 21.2 12 17 5.3 21.2Z';

/** Status glyph as SVG: solid dart (laden), open dart (ballast), square (in port). */
export function statusSvg(status, t, { size = 16, heading = 0, cls = '' } = {}) {
  const col = t[status];
  if (status === 'port') {
    return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="${col}" stroke="${t.halo}" stroke-width="2"/></svg>`;
  }
  const solid = status === 'laden';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(heading)}deg)"><path d="${DART_D}" fill="${solid ? col : t.surface}" stroke="${solid ? t.halo : col}" stroke-width="${solid ? 1.8 : 3}" stroke-linejoin="round"/></svg>`;
}

/** Registers solid/open dart and square icons for one size, in the theme colours. */
export function addStatusIcons(map, t, prefix, s) {
  const box = Math.ceil(s * 2 + 8);
  const c = box / 2;
  addIcon(map, `${prefix}-laden`, box, box, (ctx) => {
    dartPath(ctx, c, c, s);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(1.4, s / 7);
    ctx.strokeStyle = t.halo;
    ctx.stroke();
    ctx.fillStyle = t.laden;
    ctx.fill();
  }, noExtra);
  addIcon(map, `${prefix}-ballast`, box, box, (ctx) => {
    dartPath(ctx, c, c, s);
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3.2, s / 3);
    ctx.strokeStyle = t.halo;
    ctx.stroke();
    ctx.fillStyle = t.surface;
    ctx.fill();
    ctx.lineWidth = Math.max(1.7, s / 5);
    ctx.strokeStyle = t.ballast;
    ctx.stroke();
  }, noExtra);
  addIcon(map, `${prefix}-port`, box, box, (ctx) => {
    const r = s * 0.62;
    ctx.beginPath();
    ctx.roundRect(c - r, c - r, r * 2, r * 2, Math.max(1, s / 6));
    ctx.lineWidth = Math.max(1.4, s / 7);
    ctx.strokeStyle = t.halo;
    ctx.stroke();
    ctx.fillStyle = t.port;
    ctx.fill();
  }, noExtra);
}

// ---------------------------------------------------------------- page chrome

/**
 * Title card (top-left by default) and legend card (bottom-left by default).
 * `states` adds a Normal/Selected switch. Links keep the other query params.
 */
export function mountChrome({ decision, option, name, sentence, states, legend, sample, corner = 'left' }) {
  const { style, state } = params();
  document.documentElement.dataset.mapStyle = style;
  const link = (key, value) => {
    const q = new URLSearchParams(location.search);
    q.set(key, value);
    return `?${q}`;
  };
  const seg = (key, current, items) => `<div class="kit-seg" role="group">${items.map(([v, label]) => `<a href="${link(key, v)}" aria-current="${v === current}">${label}</a>`).join('')}</div>`;
  const card = document.createElement('div');
  card.className = `kit-card kit-title kit-${corner}`;
  card.innerHTML = `
    <div class="kit-kicker">${esc(decision)}, option ${esc(option)}</div>
    <h1>${esc(name)}</h1>
    <p>${esc(sentence)}</p>
    <div class="kit-controls">
      ${seg('style', style, [['light', 'Light'], ['dark', 'Dark']])}
      ${states ? seg('state', state, [['normal', 'Normal'], ['selected', 'Selected']]) : ''}
    </div>`;
  document.body.appendChild(card);
  if (legend || sample) {
    const lg = document.createElement('div');
    lg.className = `kit-card kit-legend kit-${corner}`;
    lg.innerHTML = `${legend || ''}${sample ? `<div class="kit-sample"><b>Sample data</b> ${sample}</div>` : ''}`;
    (corner === 'right' ? card : document.body).appendChild(lg);
  }
  return { style, state };
}
