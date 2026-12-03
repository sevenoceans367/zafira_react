import { mountChrome } from './shared/mapScene.js';
import { drawLeaflet } from './leafletScene.js';

// Option A: today's provider and library, with the required credit and CARTO's own labelled dark style.
// The key comes from the app at build time (see vite.config.js); production should read it from configuration.
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';
const URLS = {
  light: `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${__CARTO_KEY__}`,
  dark: `https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=${__CARTO_KEY__}`,
};

const { style, view } = mountChrome({
  option: 'A',
  title: 'CARTO raster tiles',
  detail: 'Leaflet 1.9 (as today). Voyager for light, Dark Matter for dark, with place names kept.',
  styles: ['light', 'dark'],
});
drawLeaflet({ style, view, layers: [{ url: URLS[style], attribution: ATTRIBUTION, opts: { subdomains: 'abcd', maxZoom: 19 } }] });
