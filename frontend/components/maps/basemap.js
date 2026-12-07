import L from 'leaflet';
import { CARTO_MAP_KEY } from '../../pages/internal-user/live-vessel-map/liveVesselMap.constants.js';

// Used only if the vector basemap cannot load (no WebGL, or CARTO's style document is unreachable).
const FALLBACK_TILES = `https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${CARTO_MAP_KEY}`;

/**
 * Adds the chosen basemap look ('light' = Ocean first, 'dark' = Night ops) under a Leaflet map's
 * markers and lines. Returns a handle; call `remove()` before switching looks or removing the map.
 */
export function attachBasemap(map, themeId, { attribution = '', maxZoom } = {}) {
  let layer = null;
  let cancelled = false;

  const add = (next) => {
    if (cancelled) return null;
    layer = next;
    layer.addTo(map);
    return layer;
  };

  const ready = import('./glBasemap.js')
    .then(({ createGlBasemap }) => createGlBasemap(themeId, { attribution }))
    .then(add)
    .catch((error) => {
      console.warn('Vector basemap unavailable, using raster tiles.', error);
      return add(L.tileLayer(FALLBACK_TILES, { attribution, ...(maxZoom ? { maxZoom } : {}) }));
    });

  return {
    ready,
    remove() {
      cancelled = true;
      if (layer && map.hasLayer(layer)) map.removeLayer(layer);
      layer = null;
    },
  };
}
