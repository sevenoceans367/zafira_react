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
  // The corner credit is exactly `attribution` (owner's decision, 8 Dec 2026). It is set on the
  // map's credit control directly because the MapLibre layer does not pass its own option through.
  if (attribution) map.attributionControl?.addAttribution(attribution);

  const add = (next) => {
    if (cancelled) return null;
    layer = next;
    layer.addTo(map);
    return layer;
  };

  const ready = import('./glBasemap.js')
    .then(({ createGlBasemap }) => createGlBasemap(themeId))
    .then(add)
    .catch((error) => {
      console.warn('Vector basemap unavailable, using raster tiles.', error);
      return add(L.tileLayer(FALLBACK_TILES, maxZoom ? { maxZoom } : {}));
    });

  return {
    ready,
    remove() {
      cancelled = true;
      if (layer && map.hasLayer(layer)) map.removeLayer(layer);
      layer = null;
      if (attribution) map.attributionControl?.removeAttribution(attribution);
    },
  };
}
