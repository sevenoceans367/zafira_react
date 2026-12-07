/** Navigation status options — matches vessel_positions.php */
export const NAVIGATION_STATUSES = [
  'Under way using engine',
  'At anchor',
  'Not under command',
  'Restricted manoeuvrability',
  'Constrained by her draught',
  'Moored',
  'Aground',
  'Engaged in Fishing',
  'Under way sailing',
];

/** Voyager basemap (Carto) */
export const MAP_TILE_URL = 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=cb1_3pmi_1_40cb27ab8de5ac6f6c43e06c';
/** Same provider and key, dark basemap for the dark theme */
export const MAP_TILE_URL_DARK = 'https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=cb1_3pmi_1_40cb27ab8de5ac6f6c43e06c';
export const mapTileUrl = (themeMode) => (themeMode === 'dark' ? MAP_TILE_URL_DARK : MAP_TILE_URL);
export const MAP_ATTRIBUTION = 'Seven Oceans';
export const DEFAULT_MAP_CENTER = [20, 0];
export const DEFAULT_MAP_ZOOM = 3;
export const RESULT_MAP_ZOOM = 6;

export const VESSEL_DETAIL_FIELDS = [
  { key: 'ShipName', label: 'Name' },
  { key: 'OriginDeclared', label: 'Origin' },
  { key: 'DestDeclared', label: 'Destination' },
  { key: 'EtaDeclared', label: 'ETA' },
  { key: 'ImoNumber', label: 'IMO No.' },
  { key: 'MmsiNumber', label: 'MMSI No.' },
  { key: 'PositionLastUpdated', label: 'Last Position' },
  { key: 'Latitude', label: 'Latitude' },
  { key: 'Longitude', label: 'Longitude' },
  { key: 'DraughtDeclared', label: 'Draught' },
  { key: 'ShipFlag', label: 'Flag' },
];

/** @deprecated Prefer VESSEL_DETAIL_FIELDS */
export const VESSEL_POPUP_FIELDS = VESSEL_DETAIL_FIELDS;

export function vesselDisplayName(vessel) {
  return String(vessel?.ShipName || vessel?.ImoNumber || 'Vessel').trim() || 'Vessel';
}

export function vesselField(vessel, key) {
  const value = vessel?.[key];
  if (value == null || String(value).trim() === '') return '';
  return String(value).trim();
}
