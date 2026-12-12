// Basemap looks chosen in the maps design review (docs/design/maps-charts, M1 round 2):
// light mode = "Ocean first", dark mode = "Night ops". Both are drawn by MapLibre GL from CARTO's
// vector tiles. Only water, coastline, country borders and English place names are drawn; roads,
// land cover and buildings are left out because at fleet zooms they make the map read as a road map.

/** Map style ids used by the map pages. */
export const MAP_THEME_IDS = { light: 'light', dark: 'dark' };

// Glyph stacks served by CARTO's glyph endpoint (the same stacks CARTO's own styles request).
const FONT = {
  italic: ['Montserrat Regular Italic', 'Open Sans Italic', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
  italicBold: ['Montserrat SemiBold Italic', 'Open Sans Italic', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
  medium: ['Montserrat Medium', 'Open Sans Regular', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
  bold: ['Montserrat SemiBold', 'Open Sans Bold', 'Noto Sans Regular', 'Noto Sans CJK JP Regular'],
};

// English first: CARTO tiles carry the local name in `name` (the Red Sea is Arabic there).
const EN = ['coalesce', ['get', 'name:en'], ['get', 'name']];
const SRC = 'carto';

/**
 * Colours for one look. `basemap` paints the map; `marks` paints vessels and routes on top of it.
 * Vessel and route colours were checked for contrast on both water and land in each mode.
 */
export const MAP_THEMES = {
  light: {
    id: 'light',
    label: 'Light',
    name: 'Ocean first',
    basemap: {
      water: '#93c5e8',
      land: '#fdfdfb',
      border: { color: '#cfd6de', width: [0.6, 1] },
      label: { ocean: '#1c5585', sea: '#1c5585', country: '#6b7480', city: '#4f5864', cityDot: '#6b7480' },
    },
    marks: {
      ink: '#1b2430',
      muted: '#5b6675',
      surface: '#ffffff',
      // Clear glass fill and inner edge for vessel discs (the map shows through, lightly blurred).
      glass: 'rgba(255, 255, 255, 0.24)',
      glassEdge: 'rgba(255, 255, 255, 0.75)',
      halo: '#ffffff',
      underway: '#1757ac',
      stopped: '#00806a',
      leg: '#274670',
      route: '#e4561b',
    },
  },
  dark: {
    id: 'dark',
    label: 'Dark',
    name: 'Night ops',
    basemap: {
      water: '#0d2540',
      land: '#060c16',
      coast: { color: '#2f6aa3', width: [0.7, 1.4] },
      border: { color: '#1d3049', width: [0.6, 1] },
      label: { ocean: '#6f9dd0', sea: '#6f9dd0', country: '#6a85a8', city: '#9db6d6', cityDot: '#4f7fb3' },
    },
    marks: {
      ink: '#e6ebf2',
      muted: '#98a6b8',
      surface: '#152030',
      glass: 'rgba(21, 32, 48, 0.28)',
      glassEdge: 'rgba(255, 255, 255, 0.16)',
      halo: '#0b1626',
      underway: '#519ced',
      stopped: '#00b894',
      leg: '#9bb8e2',
      route: '#ff7d4b',
    },
  },
};

export function mapTheme(id) {
  return MAP_THEMES[id] || MAP_THEMES.light;
}

/** MapLibre style layers for one look. */
export function basemapLayers(id) {
  const t = mapTheme(id).basemap;
  const halo = (color, width = 1.2) => ({ 'text-halo-color': color, 'text-halo-width': width });
  const out = [
    { id: 'background', type: 'background', paint: { 'background-color': t.land } },
    {
      id: 'water', type: 'fill', source: SRC, 'source-layer': 'water',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': t.water, 'fill-antialias': true },
    },
  ];
  if (t.coast) {
    out.push({
      id: 'coastline', type: 'line', source: SRC, 'source-layer': 'water',
      filter: ['==', ['geometry-type'], 'Polygon'],
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': t.coast.color,
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, t.coast.width[0], 8, t.coast.width[1]],
      },
    });
  }
  out.push({
    id: 'border-country', type: 'line', source: SRC, 'source-layer': 'boundaries',
    filter: ['==', ['get', 'kind_detail'], 2],
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: {
      'line-color': t.border.color,
      'line-width': ['interpolate', ['linear'], ['zoom'], 2, t.border.width[0], 7, t.border.width[1]],
    },
  });
  // Sea names sit below place names so place names win label collisions (otherwise CARTO's
  // Bay of Bengal point, which sits in the Palk Strait, hides Sri Lanka at world zoom).
  out.push({
    id: 'label-ocean', type: 'symbol', source: SRC, 'source-layer': 'water', maxzoom: 6,
    filter: ['all', ['==', ['geometry-type'], 'Point'], ['==', ['get', 'kind'], 'ocean']],
    layout: {
      'text-field': EN, 'text-font': FONT.italicBold,
      'text-size': ['interpolate', ['linear'], ['zoom'], 2, 13, 5, 17],
      'text-letter-spacing': 0.18, 'text-max-width': 7, 'text-line-height': 1.3,
    },
    paint: { 'text-color': t.label.ocean, ...halo(t.water) },
  });
  out.push({
    id: 'label-sea', type: 'symbol', source: SRC, 'source-layer': 'water', minzoom: 3,
    filter: ['all', ['==', ['geometry-type'], 'Point'], ['in', ['get', 'kind'], ['literal', ['sea', 'bay', 'strait', 'gulf']]]],
    layout: {
      'text-field': EN, 'text-font': FONT.italic,
      'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 6, 13],
      'text-letter-spacing': 0.08, 'text-max-width': 6,
    },
    paint: { 'text-color': t.label.sea, ...halo(t.water) },
  });
  out.push({
    id: 'label-country', type: 'symbol', source: SRC, 'source-layer': 'places', minzoom: 2, maxzoom: 9,
    filter: ['==', ['get', 'kind'], 'country'],
    layout: {
      'text-field': EN, 'text-font': FONT.bold, 'text-transform': 'uppercase', 'text-letter-spacing': 0.08,
      'text-size': ['interpolate', ['linear'], ['zoom'], 2, 9.5, 5, 11.5, 8, 13], 'text-max-width': 8,
      'symbol-sort-key': ['coalesce', ['get', 'min_zoom'], 20],
    },
    paint: { 'text-color': t.label.country, ...halo(t.land) },
  });
  const city = [
    'all',
    ['==', ['get', 'kind'], 'locality'],
    ['==', ['get', 'kind_detail'], 'city'],
    ['<=', ['coalesce', ['get', 'min_zoom'], 20], 5],
  ];
  out.push({
    id: 'city-dot', type: 'circle', source: SRC, 'source-layer': 'places', minzoom: 4, filter: city,
    paint: { 'circle-radius': 2.2, 'circle-color': t.label.cityDot, 'circle-stroke-color': t.land, 'circle-stroke-width': 1 },
  });
  out.push({
    id: 'label-city', type: 'symbol', source: SRC, 'source-layer': 'places', minzoom: 4, filter: city,
    layout: {
      'text-field': EN, 'text-font': FONT.medium, 'text-size': 11.5, 'text-anchor': 'left',
      'text-offset': [0.55, 0], 'text-max-width': 9,
      'symbol-sort-key': ['coalesce', ['get', 'min_zoom'], 20],
    },
    paint: { 'text-color': t.label.city, ...halo(t.land) },
  });
  return out;
}
