import { mountChrome } from './shared/mapScene.js';
import { drawLeaflet } from './leafletScene.js';

// Option C: Esri World Ocean Base + Reference (bathymetry, sea names, land muted).
// The prototype uses Esri's keyless legacy endpoint. Production needs an ArcGIS Location Platform token
// (free tier 2M basemap tiles/month). Esri has no dark ocean style, so Dark is not offered.
const ATTRIBUTION = 'Esri, Garmin, GEBCO, NOAA NGDC, and other contributors';
const BASE = 'https://services.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}';
const REF = 'https://services.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Reference/MapServer/tile/{z}/{y}/{x}';

const { view } = mountChrome({
  option: 'C',
  title: 'Esri World Ocean',
  detail: 'Leaflet 1.9. Sea-floor depth shading with sea and port names; land is muted. No dark style.',
  styles: ['light'],
});
drawLeaflet({
  style: 'light',
  view,
  layers: [
    { url: BASE, attribution: ATTRIBUTION, opts: { maxZoom: 13 } },
    { url: REF, attribution: '', opts: { maxZoom: 13 } },
  ],
});
