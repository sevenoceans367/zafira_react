// Shared kit for the M4 (distance calculator) and M6 (vessel card) round 1 pages.
// The basemap is the chosen pair from M1 round 2 (light "Ocean first", dark "Night ops"), drawn from the same
// tokens as map-style-themes.js. Vessel and route marks copy PR #99 (frontend/components/maps/*): ringed disc,
// heading arrow, solid sailed line, dashed line to go, ring at the start port, square at the end port.
// Routes in data/m4-routes.json are real SeaMetrix results (clone 13337, 10 calls in total). Anything else that
// is not in data/maps.json is a sample value and is tagged on the page.
import { maplibregl, data, esc, pointAt, splitAt, nmBetween, closestOnRoute, lineF, fc, pointF, DART_D, SAMPLE_TAG, SAMPLE_NOW } from './map-markers-kit.js';
import { themeStyle } from './map-style-themes.js';
import m4 from '../data/m4-routes.json';
import './map-distance-kit.css';

export { maplibregl, data, esc, pointAt, splitAt, nmBetween, closestOnRoute, lineF, fc, pointF, DART_D, SAMPLE_TAG, SAMPLE_NOW };

// ---------------------------------------------------------------- page params

export function params() {
  const q = new URLSearchParams(location.search);
  return { style: q.get('style') === 'dark' ? 'dark' : 'light', state: q.get('state') || 'normal', q };
}

// Vessel and route colours from PR #99 mapThemes.js (checked there for contrast on water and land).
export const MARKS = {
  light: { ink: '#1b2430', muted: '#5b6675', surface: '#ffffff', halo: '#ffffff', underway: '#1757ac', stopped: '#00806a', leg: '#274670', route: '#e4561b', alt: '#274670', alt2: '#6a4fa3', water: '#93c5e8' },
  dark: { ink: '#e6ebf2', muted: '#98a6b8', surface: '#152030', halo: '#0b1626', underway: '#519ced', stopped: '#00b894', leg: '#9bb8e2', route: '#ff7d4b', alt: '#9bb8e2', alt2: '#c3a6f0', water: '#0d2540' },
};

// ---------------------------------------------------------------- numbers, shared with the estimate

/** The estimate keeps distances to two decimals (2924.96). The calculator shows the same rounding, with a unit. */
export const nm2 = (n) => `${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} NM`;
export const num2 = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const signedNm = (n) => `${n >= 0 ? '+' : '-'}${num2(Math.abs(n))} NM`;
/** Sea days = distance / (speed x 24), two decimals, as the estimate's sea days column. */
export const seaDays = (nm, kn) => nm / (kn * 24);
export const days2 = (nm, kn) => `${num2(seaDays(nm, kn))} days`;
// Sample: the estimate's laden speed. The page tags it as sample.
export const SAMPLE_SPEED_KN = 12.5;

// ---------------------------------------------------------------- real routes

const est = data.estimateRoute;
const R = m4.routes;
const canalList = (c) => Object.entries(c || {}).filter(([, v]) => v).map(([k]) => ({ suez: 'Suez Canal', panama: 'Panama Canal', turkish: 'Turkish Straits' }[k]));

/** Each route: id, title, from/to labels, nm, secaNm, canals, waypoints, settings note. All values are SeaMetrix's. */
export const ROUTES = {
  aqaba: { id: 'aqaba', title: 'Mumbai to Aqaba', from: 'Mumbai', fromCountry: 'IND', to: 'Aqaba', toCountry: 'JOR', nm: est.nm, secaNm: est.secaNm ?? 0, canals: [], pts: est.waypoints, note: 'Estimate 39, leg 2. Default settings.' },
  suez: { id: 'suez', title: 'Via Suez', from: 'Mumbai', fromCountry: 'IND', to: 'Rotterdam', toCountry: 'NLD', nm: R.suez.nm, secaNm: R.suez.secaNm, canals: canalList(R.suez.canals), pts: R.suez.waypoints, note: 'All passages allowed.' },
  cape: { id: 'cape', title: 'Via the Cape', from: 'Mumbai', fromCountry: 'IND', to: 'Rotterdam', toCountry: 'NLD', nm: R.cape.nm, secaNm: R.cape.secaNm, canals: canalList(R.cape.canals), pts: R.cape.waypoints, note: 'Suez Canal not allowed.' },
  seca: { id: 'seca', title: 'Via Suez, avoid SECA', from: 'Mumbai', fromCountry: 'IND', to: 'Rotterdam', toCountry: 'NLD', nm: R['suez-seca'].nm, secaNm: R['suez-seca'].secaNm, canals: canalList(R['suez-seca'].canals), pts: R['suez-seca'].waypoints, note: 'SECA avoidance 100%.' },
};
export const ROUTES_CAPTURED = m4.capturedAt;

export function boundsOf(...lists) {
  const all = lists.flat();
  const lng = all.map((p) => p.lng);
  const lat = all.map((p) => p.lat);
  return [[Math.min(...lng), Math.min(...lat)], [Math.max(...lng), Math.max(...lat)]];
}

// ---------------------------------------------------------------- settings V5 has today (distanceFetch.constants.js)

export const PASSAGES = [
  { id: 1, label: 'Bahamas Canal', region: 'Americas', lat: 22.6, lng: -78.3 },
  { id: 2, label: 'Magellan Strait', region: 'Americas', lat: -53.4, lng: -70.6 },
  { id: 3, label: 'Kiel Canal', region: 'Europe', lat: 54.15, lng: 9.55 },
  { id: 4, label: 'Oresund strait', region: 'Europe', lat: 55.85, lng: 12.7 },
  { id: 5, label: 'Panama Canal', region: 'Americas', lat: 9.1, lng: -79.7 },
  { id: 6, label: 'Corinth Canal', region: 'Europe', lat: 37.93, lng: 22.98 },
  { id: 7, label: 'Suez Canal', region: 'Middle East and Africa', lat: 30.6, lng: 32.33 },
  { id: 8, label: 'Bonifacio Strait', region: 'Europe', lat: 41.35, lng: 9.2 },
  { id: 9, label: 'Providence Channel', region: 'Americas', lat: 25.9, lng: -78.2 },
  { id: 10, label: 'Messina Strait', region: 'Europe', lat: 38.2, lng: 15.62 },
  { id: 11, label: 'Spratly Passage', region: 'Asia-Pacific', lat: 9.6, lng: 113.5 },
  { id: 12, label: 'Kanmon Strait', region: 'Asia-Pacific', lat: 33.95, lng: 130.95 },
  { id: 13, label: 'La Perouse Strait', region: 'Asia-Pacific', lat: 45.7, lng: 142.0 },
  { id: 14, label: 'Unimak Pass', region: 'Asia-Pacific', lat: 54.35, lng: -164.8 },
  { id: 15, label: 'Hainan Strait', region: 'Asia-Pacific', lat: 20.2, lng: 110.3 },
];
export const REGIONS = ['Europe', 'Middle East and Africa', 'Asia-Pacific', 'Americas'];
export const PIRACY = [
  { value: '', label: 'Somalia zone 1', hint: 'Farthest from the coast, along the 65th meridian' },
  { value: '10001', label: 'Somalia zone 2', hint: 'Closer to the coast, along the 60th meridian' },
  { value: '10002', label: 'Somalia zone 3', hint: '400 to 500 NM off the coast' },
  { value: '10003', label: 'Somalia zone 4', hint: '250 to 300 NM off the coast' },
  { value: '10004', label: 'No Somalia avoidance', hint: 'Shortest line past Somalia' },
];
export const NAV = [{ value: '1', label: 'Great circle' }, { value: '2', label: 'Rhumb line' }];
export const DEFAULT_SETTINGS = () => ({ nav: '1', interval: 0, seca: 0, asl: 0, piracy: '', passages: PASSAGES.map((p) => p.id) });

/** Which real route a set of settings gives for Mumbai to Rotterdam (from the 5 SeaMetrix runs). */
export function routeFor(settings) {
  if (!settings.passages.includes(7)) return ROUTES.cape;
  if (Number(settings.seca) >= 100) return ROUTES.seca;
  return ROUTES.suez; // piracy setting: zone 1 and "no avoidance" gave the same 6,408.352 NM line
}

// ---------------------------------------------------------------- map

let cartoStyle;
const cartoReady = () => (cartoStyle ||= fetch('https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json').then((r) => r.json()));

/** Map on the chosen look. Resolves once the style has loaded. Sets window.__map unless `main` is false. */
export function themedMap({ container = 'map', style, bounds, padding = 60, center, zoom, interactive = true, main = true, attribution = true }) {
  const variant = style === 'dark' ? 'dark' : 'light';
  const { layers } = themeStyle(variant === 'dark' ? 'night' : 'ocean', variant);
  return cartoReady().then((carto) => new Promise((resolve) => {
    const map = new maplibregl.Map({
      container,
      style: { version: 8, glyphs: carto.glyphs, sources: { carto: carto.sources.protomaps }, layers },
      attributionControl: attribution ? { compact: true } : false,
      interactive,
      renderWorldCopies: true,
      ...(bounds ? { bounds, fitBoundsOptions: { padding } } : { center, zoom }),
    });
    if (interactive) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    if (main) window.__map = map;
    map.on('error', (e) => console.warn('map error', e?.error?.message || e));
    map.on('load', () => resolve(map));
  }));
}

/** Sets window.__mapReady once tiles are in and the map is idle. */
export function markReady(map) {
  window.__mapReady = false;
  const done = () => {
    if (map.areTilesLoaded() && map.isStyleLoaded()) window.__mapReady = true;
    else map.once('idle', done);
  };
  map.once('idle', done);
  map.triggerRepaint();
}

/** Cased route line. Call again with the same id to replace the geometry or style. */
export function casedLine(map, id, pts, color, m, { width = 3.5, dash = null, opacity = 1, casing = 2 } = {}) {
  const data = lineF(pts);
  if (map.getSource(id)) {
    map.getSource(id).setData(data);
    map.setPaintProperty(id, 'line-color', color);
    map.setPaintProperty(id, 'line-width', width);
    map.setPaintProperty(id, 'line-opacity', opacity);
    map.setPaintProperty(`${id}-casing`, 'line-width', width + casing * 2);
    map.setPaintProperty(`${id}-casing`, 'line-opacity', 0.9 * opacity);
    return;
  }
  map.addSource(id, { type: 'geojson', data });
  map.addLayer({ id: `${id}-casing`, type: 'line', source: id, layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': m.halo, 'line-width': width + casing * 2, 'line-opacity': 0.9 * opacity } });
  map.addLayer({ id, type: 'line', source: id, layout: { 'line-cap': dash ? 'butt' : 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width, 'line-opacity': opacity, ...(dash ? { 'line-dasharray': dash } : {}) } });
}
export function removeLine(map, id) {
  for (const l of [id, `${id}-casing`]) if (map.getLayer(l)) map.removeLayer(l);
  if (map.getSource(id)) map.removeSource(id);
}

/** DOM marker; returns { el, marker }. */
export function domMarker(map, p, html, className, { anchor = 'center', offset = [0, 0] } = {}) {
  const el = document.createElement('div');
  el.className = className;
  el.innerHTML = html;
  const marker = new maplibregl.Marker({ element: el, anchor, offset }).setLngLat([p.lng, p.lat]).addTo(map);
  return { el, marker };
}

/** Ring at the start port and square at the end port, with the port name, as PR #99 draws them. */
export function portEnds(map, pts, from, to, color, { fromSide = 'e', toSide = 'e' } = {}) {
  const end = (p, name, kind, side) => domMarker(map, p, `<i class="dk-mark dk-${kind}" style="--c:${color}"></i><span class="dk-port">${esc(name)}</span>`, `dk-end dk-side-${side}`).marker;
  return [end(pts[0], from, 'start', fromSide), end(pts.at(-1), to, 'finish', toSide)];
}

// ---------------------------------------------------------------- vessel marks (PR #99, option B heading arrows)

export function glyphSvg(motion, heading, m, size) {
  if (motion === 'stopped') return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><rect x="5.5" y="5.5" width="13" height="13" rx="2" fill="${m.stopped}" stroke="${m.halo}" stroke-width="2"/></svg>`;
  if (motion === 'unknown') return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" fill="${m.underway}" stroke="${m.halo}" stroke-width="2"/></svg>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(heading)}deg)"><path d="${DART_D}" fill="${m.underway}" stroke="${m.halo}" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

/** Fleet vessel: ringed disc, arrow and name. `onClick(v, el)` when given. */
export function fleetMarker(map, v, m, { selected = false, onClick, name = true } = {}) {
  const { el, marker } = domMarker(map, v, `
    <button type="button" class="dk-vessel${selected ? ' is-selected' : ''}" aria-label="${esc(v.name)}" style="--mk-ink:${m.ink};--mk-halo:${m.halo};--mk-surface:${m.surface}">
      <span class="dk-disc"></span><span class="dk-glyph">${glyphSvg(v.motion || 'underway', v.heading, m, 20)}</span>
      ${name ? `<span class="dk-name">${esc(v.name)}</span>` : ''}
    </button>`, 'dk-vessel-root');
  if (onClick) el.querySelector('button').addEventListener('click', (e) => { e.stopPropagation(); onClick(v, el); });
  return { el, marker, setSelected: (on) => el.querySelector('.dk-vessel').classList.toggle('is-selected', on) };
}

/** Sample market vessels as one symbol layer (small arrows, squares when stopped). */
export function addMarket(map, m, market) {
  const draw = (id, fn) => {
    const pr = 2; const s = 18; const c = document.createElement('canvas'); c.width = s * pr; c.height = s * pr;
    const ctx = c.getContext('2d'); ctx.scale(pr, pr); fn(ctx, s / 2); map.addImage(id, ctx.getImageData(0, 0, c.width, c.height), { pixelRatio: pr });
  };
  draw('mk-dart', (ctx, c) => { const r = 6.5; ctx.beginPath(); ctx.moveTo(c, c - r); ctx.lineTo(c + 0.74 * r, c + 0.86 * r); ctx.lineTo(c, c + 0.42 * r); ctx.lineTo(c - 0.74 * r, c + 0.86 * r); ctx.closePath(); ctx.lineJoin = 'round'; ctx.lineWidth = 1.6; ctx.strokeStyle = m.halo; ctx.stroke(); ctx.fillStyle = m.underway; ctx.globalAlpha = 0.85; ctx.fill(); });
  draw('mk-square', (ctx, c) => { ctx.beginPath(); ctx.roundRect(c - 4.5, c - 4.5, 9, 9, 1.5); ctx.lineWidth = 1.6; ctx.strokeStyle = m.halo; ctx.stroke(); ctx.fillStyle = m.stopped; ctx.fill(); });
  map.addSource('market', { type: 'geojson', data: fc(market.map((v) => pointF(v.lng, v.lat, { h: v.heading, stopped: v.status === 'port' ? 1 : 0 }))) });
  map.addLayer({ id: 'market', type: 'symbol', source: 'market', layout: { 'icon-image': ['case', ['==', ['get', 'stopped'], 1], 'mk-square', 'mk-dart'], 'icon-rotate': ['case', ['==', ['get', 'stopped'], 1], 0, ['get', 'h']], 'icon-rotation-alignment': 'map', 'icon-allow-overlap': true } });
}

// ---------------------------------------------------------------- page chrome

/**
 * Thin prototype bar along the top: decision, option, name, a light/dark switch and optional state links.
 * Everything below it is the design itself.
 */
export function protoBar({ decision, option, name, states = [] }) {
  const { style, state, q } = params();
  document.documentElement.dataset.mapStyle = style;
  const link = (k, v) => { const n = new URLSearchParams(q); n.set(k, v); return `?${n}`; };
  const bar = document.createElement('header');
  bar.className = 'dk-bar';
  bar.innerHTML = `
    <div class="dk-bar-name"><span class="dk-bar-kicker">${esc(decision)}, option ${esc(option)}</span><b>${esc(name)}</b></div>
    <div class="dk-bar-ctl">
      ${states.length ? `<nav class="dk-seg" aria-label="Show state">${states.map(([v, label]) => `<a href="${link('state', v)}" aria-current="${v === state}">${esc(label)}</a>`).join('')}</nav>` : ''}
      <nav class="dk-seg" aria-label="Light or dark">${[['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<a href="${link('style', v)}" aria-current="${v === style}">${l}</a>`).join('')}</nav>
    </div>`;
  document.body.prepend(bar);
  return { style, state, m: MARKS[style] };
}

/** Mini route drawn as SVG (for list rows): equirectangular, fitted to w x h, ring at start and square at end. */
export function routeThumb(pts, color, w = 120, h = 56, pad = 8, m = MARKS.light) {
  const [[x0, y0], [x1, y1]] = boundsOf(pts);
  const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
  const sx = (w - pad * 2) / Math.max((x1 - x0) * k, 0.01);
  const sy = (h - pad * 2) / Math.max(y1 - y0, 0.01);
  const s = Math.min(sx, sy);
  const ox = (w - (x1 - x0) * k * s) / 2;
  const oy = (h - (y1 - y0) * s) / 2;
  const xy = (p) => [ox + (p.lng - x0) * k * s, h - (oy + (p.lat - y0) * s)];
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${xy(p).map((v) => v.toFixed(1)).join(' ')}`).join('');
  const [ax, ay] = xy(pts[0]);
  const [bx, by] = xy(pts.at(-1));
  return `<svg class="dk-thumb" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${ax}" cy="${ay}" r="3.6" fill="${m.surface}" stroke="${color}" stroke-width="2"/><rect x="${bx - 3.5}" y="${by - 3.5}" width="7" height="7" rx="1.2" fill="${color}" stroke="${m.surface}" stroke-width="1.2"/></svg>`;
}

/** Invisible wide line on top of a route, so hover and click are easy to hit. Returns the layer id. */
export function hitLine(map, id, pts) {
  map.addSource(`${id}-hit`, { type: 'geojson', data: lineF(pts) });
  map.addLayer({ id: `${id}-hit`, type: 'line', source: `${id}-hit`, paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 16 } });
  return `${id}-hit`;
}

/**
 * Popup behaviour shared by the M4 popups: the close button, Cancel and Escape close it; a stand-in for the
 * estimate behind it offers to open it again. `onOpen` runs when it reopens.
 */
export function closable(page, dialog, { reopenLabel = 'Open the route for leg 2', onOpen } = {}) {
  const back = document.createElement('div');
  back.className = 'dk-closed';
  back.hidden = true;
  back.innerHTML = `<p>The route popup is closed. In V5 you are back on the estimate, leg 2.</p><button class="dk-btn dk-btn-primary" type="button">${esc(reopenLabel)}</button>`;
  page.appendChild(back);
  const close = () => { dialog.hidden = true; back.hidden = false; back.querySelector('button').focus(); };
  const open = () => { dialog.hidden = false; back.hidden = true; dialog.querySelector('[data-close]')?.focus({ preventScroll: true }); onOpen?.(); };
  back.querySelector('button').addEventListener('click', open);
  dialog.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || dialog.hidden) return;
    if (document.querySelector('.dk-pop:not([hidden])')) return; // a popover inside closes first
    close();
  });
  return { close, open };
}

/** Settings form fields (all six V5 settings), for popovers. Read it back with readSettings(form). */
export function settingsFields(s, { passages = true } = {}) {
  return `
    <div class="dk-sf-row">
      <label class="dk-field"><span>Method</span><select class="dk-select" name="nav">${NAV.map((n) => `<option value="${n.value}" ${s.nav === n.value ? 'selected' : ''}>${n.label}</option>`).join('')}</select></label>
      <label class="dk-field"><span>Interval (NM)</span><input class="dk-input" name="interval" type="number" min="0" max="500" value="${s.interval}"></label>
    </div>
    <div class="dk-sf-row">
      <label class="dk-field"><span>Avoid SECA (%)</span><input class="dk-input" name="seca" type="number" min="0" max="100" step="10" value="${s.seca}"></label>
      <label class="dk-field"><span>ASL compliance (%)</span><input class="dk-input" name="asl" type="number" min="0" max="100" step="10" value="${s.asl}"></label>
    </div>
    <label class="dk-field"><span>Piracy, off Somalia</span><select class="dk-select" name="piracy">${PIRACY.map((p) => `<option value="${p.value}" ${s.piracy === p.value ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select></label>
    ${passages ? `<div class="dk-field"><span>Passages allowed</span><div class="dk-sf-pass">${PASSAGES.map((p) => `<label class="dk-check"><input type="checkbox" name="pass" value="${p.id}" ${s.passages.includes(p.id) ? 'checked' : ''}><span>${esc(p.label)}</span></label>`).join('')}</div></div>` : ''}`;
}
export function readSettings(form, base) {
  const f = new FormData(form);
  return {
    nav: f.get('nav') ?? base.nav,
    interval: Number(f.get('interval') ?? base.interval) || 0,
    seca: Math.min(100, Math.max(0, Number(f.get('seca') ?? base.seca) || 0)),
    asl: Math.min(100, Math.max(0, Number(f.get('asl') ?? base.asl) || 0)),
    piracy: f.get('piracy') ?? base.piracy,
    passages: form.querySelector('[name=pass]') ? f.getAll('pass').map(Number) : base.passages,
  };
}
/** One-line summary of how settings differ from the defaults. */
export function settingsSummary(s) {
  const d = DEFAULT_SETTINGS();
  const out = [];
  if (s.nav !== d.nav) out.push('Rhumb line');
  if (s.interval) out.push(`Interval ${s.interval} NM`);
  if (s.seca) out.push(`Avoid SECA ${s.seca}%`);
  if (s.asl) out.push(`ASL ${s.asl}%`);
  if (s.piracy !== d.piracy) out.push(PIRACY.find((p) => p.value === s.piracy).label);
  const blocked = PASSAGES.filter((p) => !s.passages.includes(p.id)).map((p) => p.label);
  if (blocked.length) out.push(`${blocked.join(', ')} blocked`);
  return out.length ? out.join(', ') : 'Default settings';
}

/** Small dark tooltip inside a map container. */
export function mapTip(container) {
  const el = document.createElement('div');
  el.className = 'dk-tip';
  el.hidden = true;
  container.appendChild(el);
  return {
    show(x, y, html) { el.innerHTML = html; el.style.left = `${x}px`; el.style.top = `${y}px`; el.hidden = false; },
    hide() { el.hidden = true; },
  };
}

/** Simple "busy" helper: resolves after `ms` so a prototype can show a calculating state. */
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** "4,630.51 NM longer", "2.49 NM shorter" or "Same distance". */
export const changeText = (diff) => (Math.abs(diff) < 0.005 ? 'Same distance' : `${num2(Math.abs(diff))} NM ${diff > 0 ? 'longer' : 'shorter'}`);
