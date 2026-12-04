// M1 round 2: five basemap directions drawn by MapLibre GL from the same CARTO vector tiles.
// Each direction is a set of named colour tokens plus a short list of layers. Only water, land,
// coastline, country borders and English place names are drawn. Roads, land cover and buildings
// are left out on purpose: at fleet zooms they make every map read as a road map.

// Font stacks served by CARTO's glyph endpoint (the same stacks CARTO's own styles request).
const FONT = {
  italic: ['Montserrat Regular Italic', 'Open Sans Italic', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
  italicBold: ['Montserrat SemiBold Italic', 'Open Sans Italic', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
  medium: ['Montserrat Medium', 'Open Sans Regular', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
  bold: ['Montserrat SemiBold', 'Open Sans Bold', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
};

// English first. CARTO tiles carry the local name in `name` (the Red Sea is Arabic there).
const EN = ['coalesce', ['get', 'name:en'], ['get', 'name']];
const SRC = 'carto';

// Esri World Imagery. The copyright line is the service's own `copyrightText`
// (services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer?f=json, read 2026-12-04).
export const ESRI_IMAGERY = {
  tiles: ['https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
  attribution: 'Powered by <a href="https://www.esri.com/">Esri</a>. Source: Esri, Vantor, Earthstar Geographics, and the GIS User Community',
};

/** Layers shared by every direction; `t` is the direction's token set. */
function layers(t) {
  const out = [];
  if (t.imagery) {
    out.push({ id: 'background', type: 'background', paint: { 'background-color': t.water } });
    out.push({
      id: 'imagery', type: 'raster', source: 'imagery',
      paint: { 'raster-saturation': t.imagery.saturation, 'raster-brightness-max': t.imagery.brightnessMax, 'raster-contrast': t.imagery.contrast },
    });
  } else {
    out.push({ id: 'background', type: 'background', paint: { 'background-color': t.land } });
    out.push({ id: 'water', type: 'fill', source: SRC, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': t.water, 'fill-antialias': true } });
  }
  if (t.coast) {
    out.push({
      id: 'coastline', type: 'line', source: SRC, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': t.coast.color, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, t.coast.width[0], 8, t.coast.width[1]], 'line-opacity': t.coast.opacity ?? 1 },
    });
  }
  if (t.grid) {
    // Lat/long grid: every 10 degrees at world zoom, 5 from zoom 4, 1 from zoom 6.
    const grid = (id, order, minzoom, width, opacity) => ({
      id, type: 'line', source: 'graticule', minzoom, filter: ['==', ['get', 'order'], order],
      paint: { 'line-color': t.grid.color, 'line-width': width, 'line-opacity': opacity },
    });
    out.push(grid('grid-1', 1, 6, 0.5, 0.45), grid('grid-5', 5, 4, 0.6, 0.6), grid('grid-10', 10, 0, 0.8, 0.75));
  }
  out.push({
    id: 'border-country', type: 'line', source: SRC, 'source-layer': 'boundaries', filter: ['==', ['get', 'kind_detail'], 2],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': t.border.color,
      'line-width': ['interpolate', ['linear'], ['zoom'], 2, t.border.width[0], 7, t.border.width[1]],
      'line-opacity': t.border.opacity ?? 1,
      ...(t.border.dash ? { 'line-dasharray': t.border.dash } : {}),
    },
  });

  const halo = (color, width = 1.2) => ({ 'text-halo-color': color, 'text-halo-width': width });
  // Sea names sit below place names, so place names win label collisions. Put the other way round,
  // CARTO's Bay of Bengal point (it sits in the Palk Strait) hides Sri Lanka at world zoom.
  out.push({
    id: 'label-ocean', type: 'symbol', source: SRC, 'source-layer': 'water', maxzoom: 6,
    filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'kind'], 'ocean']],
    layout: { 'text-field': EN, 'text-font': FONT.italicBold, 'text-size': ['interpolate', ['linear'], ['zoom'], 2, 13, 5, 17], 'text-letter-spacing': 0.18, 'text-max-width': 7, 'text-line-height': 1.3 },
    paint: { 'text-color': t.label.ocean, ...halo(t.label.oceanHalo ?? t.water, t.label.haloWidth ?? 1.2) },
  });
  out.push({
    id: 'label-sea', type: 'symbol', source: SRC, 'source-layer': 'water', minzoom: 3,
    filter: ['all', ['==', ['geometry-type'], 'Point'], ['in', ['get', 'kind'], ['literal', ['sea', 'bay', 'strait', 'gulf']]]],
    layout: { 'text-field': EN, 'text-font': FONT.italic, 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 6, 13], 'text-letter-spacing': 0.08, 'text-max-width': 6 },
    paint: { 'text-color': t.label.sea, ...halo(t.label.oceanHalo ?? t.water, t.label.haloWidth ?? 1.2) },
  });
  out.push({
    id: 'label-country', type: 'symbol', source: SRC, 'source-layer': 'places', minzoom: 2, maxzoom: 9,
    filter: ['==', ['get', 'kind'], 'country'],
    layout: {
      'text-field': EN, 'text-font': FONT.bold, 'text-transform': 'uppercase', 'text-letter-spacing': t.label.countrySpacing ?? 0.08,
      'text-size': ['interpolate', ['linear'], ['zoom'], 2, 9.5, 5, 11.5, 8, 13], 'text-max-width': 8,
      'symbol-sort-key': ['coalesce', ['get', 'min_zoom'], 20],
    },
    paint: { 'text-color': t.label.country, ...halo(t.label.countryHalo ?? t.land, t.label.haloWidth ?? 1.2) },
  });
  const city = ['all', ['==', ['get', 'kind'], 'locality'], ['==', ['get', 'kind_detail'], 'city'], ['<=', ['coalesce', ['get', 'min_zoom'], 20], 5]];
  out.push({
    id: 'city-dot', type: 'circle', source: SRC, 'source-layer': 'places', minzoom: 4, filter: city,
    paint: { 'circle-radius': 2.2, 'circle-color': t.label.cityDot, 'circle-stroke-color': t.label.countryHalo ?? t.land, 'circle-stroke-width': 1 },
  });
  out.push({
    id: 'label-city', type: 'symbol', source: SRC, 'source-layer': 'places', minzoom: 4, filter: city,
    layout: {
      'text-field': EN, 'text-font': FONT.medium, 'text-size': 11.5, 'text-anchor': 'left', 'text-offset': [0.55, 0], 'text-max-width': 9,
      'symbol-sort-key': ['coalesce', ['get', 'min_zoom'], 20],
    },
    paint: { 'text-color': t.label.city, ...halo(t.label.countryHalo ?? t.land, t.label.haloWidth ?? 1.2) },
  });
  return out;
}

// Colour tokens. `markers` picks round 1's light or dark marker set (route, legs, vessel icons).
const TOKENS = {
  ocean: {
    light: {
      markers: 'light', water: '#93c5e8', land: '#fdfdfb',
      border: { color: '#cfd6de', width: [0.6, 1] },
      label: { ocean: '#1c5585', sea: '#1c5585', country: '#6b7480', city: '#4f5864', cityDot: '#6b7480' },
    },
  },
  grey: {
    light: {
      markers: 'light', water: '#f7f7f6', land: '#dcdcd9',
      border: { color: '#f7f7f6', width: [0.7, 1.2] },
      label: { ocean: '#70706c', sea: '#70706c', country: '#5f5f5b', countryHalo: 'rgba(247, 247, 246, .7)', city: '#4e4e4a', cityDot: '#6f6f6b' },
    },
    dark: {
      markers: 'dark', water: '#141517', land: '#2c2d30',
      border: { color: '#141517', width: [0.7, 1.2] },
      label: { ocean: '#85888d', sea: '#85888d', country: '#9a9da2', city: '#b4b7bc', cityDot: '#8b8e93' },
    },
  },
  night: {
    dark: {
      markers: 'dark', water: '#0d2540', land: '#060c16',
      coast: { color: '#2f6aa3', width: [0.7, 1.4] },
      border: { color: '#1d3049', width: [0.6, 1] },
      label: { ocean: '#6f9dd0', sea: '#6f9dd0', country: '#6a85a8', city: '#9db6d6', cityDot: '#4f7fb3' },
    },
  },
  chart: {
    light: {
      markers: 'light', water: '#dfedf2', land: '#efdcae',
      coast: { color: '#4b3d24', width: [0.7, 1.3] },
      grid: { color: '#5f7f8e' },
      border: { color: '#8e7748', width: [0.7, 1], dash: [3, 2] },
      label: { ocean: '#2f5a78', sea: '#2f5a78', country: '#5a4a2a', countrySpacing: 0.16, city: '#4a3d22', cityDot: '#4a3d22' },
    },
  },
  satellite: {
    dark: {
      markers: 'dark', water: '#0d2138', land: '#0d2138',
      imagery: { saturation: -0.25, brightnessMax: 0.78, contrast: 0.05 },
      border: { color: '#ffffff', width: [0.6, 1], opacity: 0.45 },
      label: {
        ocean: '#cfe3f7', sea: '#cfe3f7', oceanHalo: 'rgba(5, 20, 38, .75)', country: '#ffffff', countryHalo: 'rgba(0, 0, 0, .7)',
        city: '#ffffff', cityDot: '#ffffff', haloWidth: 1.4,
      },
    },
  },
};

export const THEMES = {
  ocean: {
    name: 'Ocean first',
    description: 'The sea carries the colour and land is near white, so anything at sea stands out.',
    variants: ['light'],
  },
  grey: {
    name: 'Quiet grey',
    description: 'Land and sea in greys only. Colour is kept for vessels and routes.',
    variants: ['light', 'dark'],
  },
  night: {
    name: 'Night ops',
    description: 'Dark navy sea, near-black land and a lit coastline, for dark mode and wall screens.',
    variants: ['dark'],
  },
  chart: {
    name: 'Paper chart',
    description: 'Buff land, pale blue sea, an inked coastline and a lat/long grid with degree marks.',
    variants: ['light'],
  },
  satellite: {
    name: 'Satellite',
    description: 'Esri satellite imagery with English place names and borders drawn on top.',
    variants: ['dark'],
  },
};

export const ORDER = ['ocean', 'grey', 'night', 'chart', 'satellite'];

/** Tokens and layers for one direction and variant ('light' or 'dark'). */
export function themeStyle(slug, variant) {
  const t = TOKENS[slug][variant];
  return { tokens: t, layers: layers(t) };
}
