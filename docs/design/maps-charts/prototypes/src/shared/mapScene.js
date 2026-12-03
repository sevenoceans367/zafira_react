// Shared content for the M1 basemap options: the same vessels, legs, route, labels and page chrome,
// so the only thing that differs between option pages is the basemap and the library drawing it.
import data from '../../data/maps.json';
import './map.css';

const short = (label) => String(label || '').split(' /')[0].replace(/\s*\([A-Z]{3}\)$/, '').trim();

// No AIS token on the test stack: each vessel is placed part-way along its declared leg.
const FRACTION = { 'OCEAN CHARM': 0.45, POLYAIGOS: 0.55, CRANE: 0.35 };

const toRad = (d) => (d * Math.PI) / 180;
function haversineNm(a, b) {
  const R = 3440.065;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
function along(waypoints, fraction) {
  const seg = [];
  let total = 0;
  for (let i = 1; i < waypoints.length; i += 1) {
    const d = haversineNm(waypoints[i - 1], waypoints[i]);
    seg.push(d);
    total += d;
  }
  let target = total * fraction;
  for (let i = 0; i < seg.length; i += 1) {
    if (target <= seg[i] || i === seg.length - 1) {
      const t = seg[i] ? Math.min(target / seg[i], 1) : 0;
      const a = waypoints[i];
      const b = waypoints[i + 1];
      return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t, heading: bearing(a, b) };
    }
    target -= seg[i];
  }
  return { ...waypoints[0], heading: 0 };
}

export const scene = {
  vessels: data.legs.map((leg) => ({
    name: leg.vessel,
    ...along(leg.waypoints, FRACTION[leg.vessel] ?? 0.5),
  })),
  legs: data.legs.map((leg) => ({ name: leg.vessel, coords: leg.waypoints.map((w) => [w.lat, w.lng]) })),
  route: {
    coords: data.estimateRoute.waypoints.map((w) => [w.lat, w.lng]),
    from: { name: short(data.estimateRoute.origin), ...data.estimateRoute.waypoints[0] },
    to: { name: short(data.estimateRoute.destination), ...data.estimateRoute.waypoints.at(-1) },
    nm: data.estimateRoute.nm,
  },
};

// Fixed views so every option shows exactly the same area. Zoom is in 256-px tile terms (Leaflet);
// MapLibre uses 512-px tiles and subtracts one.
export const views = {
  world: { center: [25, 64], zoom: 4 },
  redsea: { center: [15.2, 42.6], zoom: 6 },
};

export const params = () => {
  const q = new URLSearchParams(location.search);
  return { style: q.get('style') === 'dark' ? 'dark' : 'light', view: q.get('view') === 'redsea' ? 'redsea' : 'world' };
};

export const vesselHtml = (v) => `<div class="vm"><svg viewBox="0 0 20 20" style="transform:rotate(${v.heading.toFixed(0)}deg)" aria-hidden="true"><path d="M10 1.5 16.5 18 10 14 3.5 18Z"/></svg><span>${v.name}</span></div>`;
export const portHtml = (p, end) => `<div class="pm pm-${end}"><i></i><span>${p.name}</span></div>`;

export const COLORS = {
  light: { leg: '#274670', route: '#f4652c' },
  dark: { leg: '#9bb8e2', route: '#ff7d4b' },
};

/** Floating title, style switch and legend. `styles` lists which styles this option offers. */
export function mountChrome({ option, title, detail, styles: offered }) {
  const { style, view } = params();
  document.documentElement.dataset.mapStyle = style;
  const link = (s) => {
    const q = new URLSearchParams(location.search);
    q.set('style', s);
    return `?${q}`;
  };
  const panel = document.createElement('div');
  panel.className = 'chrome';
  panel.innerHTML = `
    <div class="chrome-tag">M1 · Option ${option}</div>
    <div class="chrome-title">${title}</div>
    <div class="chrome-detail">${detail}</div>
    <div class="seg" role="group" aria-label="Map style">
      ${['light', 'dark'].map((s) => (offered.includes(s)
        ? `<a href="${link(s)}" aria-current="${s === style}">${s === 'light' ? 'Light' : 'Dark'}</a>`
        : `<span class="off" title="No dark style for this basemap">${s === 'light' ? 'Light' : 'Dark'}</span>`)).join('')}
    </div>`;
  document.body.appendChild(panel);
  const legend = document.createElement('div');
  legend.className = 'legend';
  legend.innerHTML = `
    <div><i class="ln ln-route"></i>Estimate route ${scene.route.from.name} → ${scene.route.to.name} · ${Math.round(scene.route.nm).toLocaleString('en-US')} NM</div>
    <div><i class="ln ln-leg"></i>Fleet legs, from Voyage Worksheets</div>
    <div><i class="tri"></i>Vessel · placed along its leg (no AIS on the test stack)</div>`;
  document.body.appendChild(legend);
  return { style, view };
}
