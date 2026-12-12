// Loaded on demand by basemap.js, so MapLibre (about 250 KB gzipped) is only downloaded on pages
// that draw a map.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { basemapLayers } from './mapThemes.js';

// Vite moves the worker module, so MapLibre is told where it ended up.
maplibregl.setWorkerUrl(workerUrl);

// CARTO's own style document supplies the versioned vector tile source and the glyph endpoint.
const CARTO_STYLE_URL = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json';
let cartoStylePromise = null;

function loadCartoStyle() {
  if (!cartoStylePromise) {
    cartoStylePromise = fetch(CARTO_STYLE_URL)
      .then((response) => {
        if (!response.ok) throw new Error(`Basemap style returned ${response.status}`);
        return response.json();
      })
      .catch((error) => {
        cartoStylePromise = null;
        throw error;
      });
  }
  return cartoStylePromise;
}

/** Leaflet layer that draws the chosen basemap look with MapLibre GL. */
export async function createGlBasemap(themeId) {
  const carto = await loadCartoStyle();
  const cartoSource = carto?.sources?.protomaps;
  if (!cartoSource || !carto.glyphs) throw new Error('Basemap style has no vector source');
  // The map corner carries only the credit basemap.js sets (owner's decision, 8 Dec 2026), so the
  // vector source's own credit line is dropped.
  const source = { ...cartoSource };
  delete source.attribution;
  return maplibreGL({
    style: {
      version: 8,
      glyphs: carto.glyphs,
      sources: { carto: source },
      layers: basemapLayers(themeId),
    },
  });
}
