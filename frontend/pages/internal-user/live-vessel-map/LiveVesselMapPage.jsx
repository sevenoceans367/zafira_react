import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import worksheetIcon from '../../../assets/Worksheet_Icon.png';
import { CardSelect, LoadingOverlay, useAlert, useThemeMode } from '@bainbridge/shared-ui';
import {
  BUSINESS_TYPE_KEYS,
  readBusinessType,
  rememberBusinessType,
} from '../../../utils/businessTypeSession.js';
import { usePageHeaderActions, usePageHeaderHeading } from '../PageHeaderContext.jsx';
import LiveVesselMapControls from './LiveVesselMapControls.jsx';
import DailyPositionsModal from './DailyPositionsModal.jsx';
import modalStyles from './DailyPositionsModal.module.css';
import {
  fetchFleetOverlay,
  fetchFleetRoutes,
  fetchVesselLastPosition,
  fetchVesselRoute,
  routeQueryPort,
} from './liveVesselMapApi.js';
import {
  agentInitials,
  formatMoney,
  metricTone,
  rateRowLabel,
  resolveCommercial,
  workingVfHref,
} from './liveVesselCommercial.js';
import {
  AUTO_LOAD_MAX_ZOOM,
  collectFlags,
  CONTINENT_LABEL_MAX_ZOOM,
  CONTINENT_LABELS,
  DEFAULT_MAP_CENTER,
  DEFAULT_MAP_STYLE,
  DEFAULT_MAP_ZOOM,
  MAP_ATTRIBUTION,
  MAP_STYLES,
  MAX_AUTO_ROUTES,
  ROUTE_COLORS,
  SEARCH_MAP_ZOOM,
  vesselDisplayName,
  vesselField,
  vesselMatchesFilters,
  vesselVoyageLeg,
  voyageLegKey,
} from './liveVesselMap.constants.js';
import styles from './LiveVesselMapPage.module.css';
import shipIconUrl from '../../../assets/ship.png';
import {
  LIVE_VESSEL_MAP_BADGE,
  LIVE_VESSEL_MAP_HINT,
  LIVE_VESSEL_MAP_TITLE,
} from './liveVesselMap.feature.js';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const REFRESH_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 12a9 9 0 1 1-2.6-6.2" />
    <path d="M21 3v6h-6" />
  </svg>
);

const LEG_PREVIEW = { color: '#B7BEC9', weight: 2, opacity: 0.85, dashArray: '2 8' };
const LEG_ACTIVE = { color: '#f4652c', weight: 3, opacity: 1, dashArray: '2 8' };
const BUBBLE_WIDTH = 240;
const BUBBLE_EST_HEIGHT = 240;
const BUBBLE_PIN_GAP = 34;
const BUBBLE_EDGE_PAD = 18;

function clampNumber(value, min, max) {
  if (!Number.isFinite(value)) return min;
  if (min > max) return min;
  return Math.min(Math.max(value, min), max);
}

function isBubbleOffScreen(point, size) {
  return (
    point.x - BUBBLE_WIDTH / 2 < BUBBLE_EDGE_PAD
    || point.x + BUBBLE_WIDTH / 2 > size.x - BUBBLE_EDGE_PAD
    || point.y - BUBBLE_EST_HEIGHT - BUBBLE_PIN_GAP < BUBBLE_EDGE_PAD
    || point.y > size.y - BUBBLE_EDGE_PAD
  );
}

/** Gas=1, Tankers=2, Dry=3. Empty id keeps every In Ops business type. */
const BUSINESS_TYPE_OPTIONS = [
  { id: '', name: 'All' },
  { id: '1', name: 'Gas' },
  { id: '2', name: 'Tankers' },
  { id: '3', name: 'Dry' },
];

function currentLegPorts(vessel) {
  const commercial = resolveCommercial(vessel);
  // Prefer full declared labels for Seametrix cache keys; short commercial labels are aliases.
  const declared = vesselVoyageLeg(vessel);
  const destination = declared?.destination
    || commercial.legTo
    || commercial.to
    || '';
  const origin = declared?.origin
    || commercial.legFrom
    || commercial.from
    || '';
  return { origin, destination };
}

function legCacheKeys(origin, destination) {
  const keys = [];
  const push = (from, to) => {
    if (!from || !to) return;
    keys.push(voyageLegKey(from, to));
    const shortFrom = routeQueryPort(from);
    const shortTo = routeQueryPort(to);
    if (shortFrom && shortTo) keys.push(voyageLegKey(shortFrom, shortTo));
  };
  push(origin, destination);
  return [...new Set(keys.filter(Boolean))];
}

function rememberRouteInCache(cache, route, origin, destination) {
  if (!cache || !route?.waypoints?.length) return;
  const keys = legCacheKeys(origin, destination);
  if (route.legKey) keys.push(route.legKey);
  keys.forEach((key) => {
    if (key) cache.set(key, { ...route, legKey: key });
  });
}

function cachedRouteForVessel(vessel, cache) {
  if (!vessel || !cache) return null;
  const { origin, destination } = currentLegPorts(vessel);
  const declared = vesselVoyageLeg(vessel);
  const keys = [
    ...legCacheKeys(origin, destination),
    ...legCacheKeys(declared?.origin, declared?.destination),
    declared?.key,
  ];
  for (const key of keys) {
    if (key && cache.get(key)?.waypoints?.length) return cache.get(key);
  }
  return null;
}

function haversineKm(a, b) {
  const toRad = (value) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Max distance to pull an AIS pin onto the Seametrix sea corridor. */
const LEG_SNAP_MAX_KM = 180;
/** Tip of the teardrop sits on the lat/lng (label floats below, outside the hit box). */
const PIN_ICON_SIZE = [28, 36];
const PIN_ICON_ANCHOR = [14, 36];

function normalizeLng(lng) {
  let lon = lng;
  while (lon > 180) lon -= 360;
  while (lon < -180) lon += 360;
  return lon;
}

function unwrapLng(prevLng, lng) {
  let lon = lng;
  while (lon - prevLng > 180) lon -= 360;
  while (prevLng - lon > 180) lon += 360;
  return lon;
}

function closestPointOnSegment(pos, a, b) {
  const aLng = a.lng;
  const bLng = unwrapLng(aLng, b.lng);
  const pLng = unwrapLng(aLng, pos.lng);
  const dx = bLng - aLng;
  const dy = b.lat - a.lat;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) {
    return { lat: a.lat, lng: normalizeLng(a.lng), distKm: haversineKm(pos, a) };
  }
  let t = ((pLng - aLng) * dx + (pos.lat - a.lat) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const lat = a.lat + t * dy;
  const lng = normalizeLng(aLng + t * dx);
  return { lat, lng, distKm: haversineKm(pos, { lat, lng }) };
}

function closestPointOnRoute(pos, waypoints) {
  const valid = (waypoints || []).filter(
    (wp) => Number.isFinite(wp?.lat) && Number.isFinite(wp?.lng),
  );
  if (!valid.length || !pos) return null;
  if (valid.length === 1) {
    return {
      lat: valid[0].lat,
      lng: valid[0].lng,
      distKm: haversineKm(pos, valid[0]),
      segmentIndex: 0,
    };
  }
  let best = null;
  for (let i = 0; i < valid.length - 1; i += 1) {
    const hit = closestPointOnSegment(pos, valid[i], valid[i + 1]);
    if (!best || hit.distKm < best.distKm) {
      best = { ...hit, segmentIndex: i };
    }
  }
  return best;
}

function snapToSeaRoute(pos, waypoints, maxKm = LEG_SNAP_MAX_KM) {
  const hit = closestPointOnRoute(pos, waypoints);
  if (!hit || hit.distKm > maxKm) return null;
  return hit;
}

/** Place approx (no-AIS) pins on the sea path instead of sitting on the destination port. */
function pointAlongRoute(waypoints, fraction = 0.4) {
  const valid = (waypoints || []).filter(
    (wp) => Number.isFinite(wp?.lat) && Number.isFinite(wp?.lng),
  );
  if (!valid.length) return null;
  if (valid.length === 1) return { lat: valid[0].lat, lng: valid[0].lng };

  const segs = [];
  let total = 0;
  for (let i = 0; i < valid.length - 1; i += 1) {
    const dist = haversineKm(valid[i], valid[i + 1]);
    segs.push({ a: valid[i], b: valid[i + 1], dist });
    total += dist;
  }
  if (!(total > 0)) return { lat: valid[0].lat, lng: valid[0].lng };

  let remain = Math.max(0, Math.min(1, fraction)) * total;
  for (let i = 0; i < segs.length; i += 1) {
    const { a, b, dist } = segs[i];
    if (remain > dist && i < segs.length - 1) {
      remain -= dist;
      continue;
    }
    const t = dist > 0 ? remain / dist : 0;
    const aLng = a.lng;
    const bLng = unwrapLng(aLng, b.lng);
    return {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: normalizeLng(aLng + (bLng - aLng) * t),
      segmentIndex: i,
      distKm: 0,
    };
  }
  const last = valid[valid.length - 1];
  return { lat: last.lat, lng: last.lng, segmentIndex: valid.length - 2, distKm: 0 };
}

function markerPosForVessel(vessel, waypoints) {
  if (!waypoints?.length) return null;
  if (vessel?.fleetPositionApprox) {
    return pointAlongRoute(waypoints, 0.4);
  }
  const pos = {
    lat: Number(vessel?.Latitude),
    lng: Number(vessel?.Longitude),
  };
  if (!Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return null;
  return snapToSeaRoute(pos, waypoints) || null;
}

const EYE_OPEN = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EYE_CLOSED = (
  <svg viewBox="0 0 25 25" fill="none" aria-hidden="true">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M22.8325 7.58352L21.0255 6.72552L20.5965 7.62852C19.2595 10.4425 17.1855 12.4085 14.7955 13.2305L14.5945 13.2885C13.8375 13.5265 13.0535 13.6615 12.2495 13.6615C8.81748 13.6605 5.69748 11.4055 3.90348 7.62852L3.47448 6.72552L1.66748 7.58352L2.09648 8.48652C2.69748 9.75052 3.43348 10.8655 4.26948 11.8235L2.05648 14.0385L3.47048 15.4515L5.69648 13.2245C6.59548 13.9685 7.57648 14.5515 8.61448 14.9615L7.75348 17.9245L9.67448 18.4825L10.5385 15.5075C11.0985 15.6065 11.6685 15.6615 12.2485 15.6615H12.2515C12.8055 15.6615 13.3505 15.6125 13.8855 15.5225L14.7455 18.4825L16.6655 17.9245L15.8135 14.9885C16.8615 14.5835 17.8535 14.0055 18.7615 13.2615L20.9505 15.4515L22.3655 14.0385L20.1935 11.8655C21.0455 10.8985 21.7935 9.76952 22.4035 8.48652L22.8325 7.58352Z"
      fill="currentColor"
    />
  </svg>
);

const EMPTY_FILTERS = {
  navStatuses: [],
  flag: '',
  draughtMin: '',
  draughtMax: '',
  speedMin: '',
  speedMax: '',
};

function createVesselIcon(name, active, { fleet = false } = {}) {
  const classes = [styles.vesselPin];
  if (fleet) classes.push(styles.vesselPinFleet);
  if (active) classes.push(styles.vesselPinActive);
  const label = String(name || 'Vessel').slice(0, 22);

  return L.divIcon({
    className: styles.pinIconRoot,
    html: `
      <div class="${classes.join(' ')}">
        <div class="${styles.pinIcon}">
          <img class="${styles.pinIconImg}" src="${shipIconUrl}" alt="" draggable="false" />
        </div>
        <div class="${styles.pinLabel}">${escapeHtml(label)}</div>
      </div>
    `,
    iconSize: PIN_ICON_SIZE,
    iconAnchor: PIN_ICON_ANCHOR,
    popupAnchor: [0, -36],
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function vesselKey(vessel) {
  const id = vessel?.ImoNumber || vessel?.MmsiNumber || vessel?.ShipName || '';
  const kind = vessel?.isFleet ? 'fleet' : 'ais';
  if (id) return `${kind}|${id}`;
  return `${kind}|${vessel?.Latitude}|${vessel?.Longitude}`;
}

const VF_ICON = (
  <span
    className={styles.btnVfIcon}
    style={{
      WebkitMaskImage: `url(${worksheetIcon})`,
      maskImage: `url(${worksheetIcon})`,
    }}
    aria-hidden="true"
  />
);

function contractChipClass(contract) {
  if (contract === 'tc') return styles.contractChipTc;
  if (contract === 'coa') return styles.contractChipCoa;
  if (contract === 'period') return styles.contractChipPeriod;
  if (contract === 'relet') return styles.contractChipRelet;
  if (contract === 'spot') return styles.contractChipSpot;
  return '';
}

function DetailBlock({ themeClass, title, hidden, onToggle, children }) {
  return (
    <div className={`${styles.pblock} ${themeClass}${hidden ? ` ${styles.pblockHidden}` : ''}`}>
      <div className={styles.pblockLabel}>
        <span className={styles.pblockDot} aria-hidden="true" />
        <span className={styles.pblockTitle}>{title}</span>
        <span className={styles.pblockRule} aria-hidden="true" />
        <button
          type="button"
          className={styles.eyeToggle}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
          aria-pressed={hidden}
          aria-label={hidden ? `Show ${title}` : `Hide ${title}`}
          title={hidden ? 'Show section' : 'Hide section'}
        >
          {hidden ? EYE_CLOSED : EYE_OPEN}
        </button>
      </div>
      {!hidden ? <div className={styles.pblockBody}>{children}</div> : null}
    </div>
  );
}

function DetailRow({ label, value }) {
  const display = value || '—';
  return (
    <div className={styles.prow}>
      <span className={styles.pk}>{label}</span>
      <span className={styles.pv}>{display}</span>
    </div>
  );
}

function TermsRow({ value, onChange }) {
  return (
    <div className={styles.prow}>
      <span className={styles.pk}>Terms</span>
      <input
        className={styles.termsInput}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label="Terms"
      />
    </div>
  );
}

export default function LiveVesselMapPage() {
  const alert = useAlert();
  const [themeMode] = useThemeMode();
  // Until the user picks a map style, the map follows the app theme (Dark tiles in dark mode).
  const themeMapStyle = themeMode === 'dark' ? 'dark' : DEFAULT_MAP_STYLE;
  const userPickedMapStyleRef = useRef(false);
  const setHeading = usePageHeaderHeading();
  const { setActions, clearActions } = usePageHeaderActions();
  const headerOwnerIdRef = useRef(`live-vessel-map-${Math.random().toString(36).slice(2)}`);
  const mapContainerRef = useRef(null);
  const mapWrapRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const continentLabelsLayerRef = useRef(null);
  const mapStyleRef = useRef(themeMapStyle);
  const markerLayerRef = useRef(null);
  const routesLayerRef = useRef(null);
  const routeLayersRef = useRef(new Map());
  const routesCacheRef = useRef(new Map());
  const destCoordCacheRef = useRef(new Map());
  const previewLegLayerRef = useRef(null);
  const activeLegLayerRef = useRef(null);
  const previewLegTokenRef = useRef(0);
  const activeLegTokenRef = useRef(0);
  const vesselMarkersRef = useRef(new Map());
  const selectedVesselRef = useRef(null);
  const centeringPanRef = useRef(false);
  const selectedLegKeyRef = useRef(null);
  const loadFleetRef = useRef(async () => {});
  const businessTypeRef = useRef('');
  const filtersRef = useRef(EMPTY_FILTERS);
  const showAisRef = useRef(false);
  const showFleetRef = useRef(true);
  const showRoutesRef = useRef(false);
  const aisVesselsRef = useRef([]);
  const fleetVesselsRef = useRef([]);

  const [loading, setLoading] = useState(true);
  const [businessType, setBusinessType] = useState(
    () => readBusinessType(new URLSearchParams(), BUSINESS_TYPE_KEYS.liveVesselMap, ''),
  );
  const [routesLoading, setRoutesLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [selectedVessel, setSelectedVessel] = useState(null);
  const [routeInfo, setRouteInfo] = useState(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [bubblePos, setBubblePos] = useState(null);
  const [hiddenBlocks, setHiddenBlocks] = useState({
    voyage: false,
    commercial: false,
    financials: false,
    agents: false,
  });
  const [termsDraft, setTermsDraft] = useState('');
  const [mapStyle, setMapStyle] = useState(themeMapStyle);
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showRoutes, setShowRoutes] = useState(false);
  const [showAis, setShowAis] = useState(false);
  const [showFleet, setShowFleet] = useState(true);
  const [dailyPositionsOpen, setDailyPositionsOpen] = useState(false);
  const [aisVessels, setAisVessels] = useState([]);
  const [fleetVessels, setFleetVessels] = useState([]);

  filtersRef.current = filters;
  showAisRef.current = showAis;
  showFleetRef.current = showFleet;
  showRoutesRef.current = showRoutes;
  aisVesselsRef.current = aisVessels;
  fleetVesselsRef.current = fleetVessels;

  const flagOptions = useMemo(
    () => collectFlags([...aisVessels, ...fleetVessels]),
    [aisVessels, fleetVessels],
  );

  const visibleVessels = useMemo(() => {
    const ais = showAis
      ? aisVessels.filter((vessel) => vesselMatchesFilters(vessel, filters))
      : [];
    const fleet = showFleet
      ? fleetVessels.filter((vessel) => vesselMatchesFilters(vessel, filters))
      : [];
    return [...ais, ...fleet];
  }, [aisVessels, fleetVessels, filters, showAis, showFleet]);

  const updateBubblePosition = useCallback((vessel, { bringToCenter = false } = {}) => {
    const map = mapRef.current;
    const wrap = mapWrapRef.current;
    if (!map || !wrap || !vessel) {
      setBubblePos(null);
      return;
    }
    const marker = vesselMarkersRef.current.get(vesselKey(vessel));
    const ll = marker?.getLatLng();
    const lat = Number.isFinite(ll?.lat) ? ll.lat : Number(vessel.Latitude);
    const lng = Number.isFinite(ll?.lng) ? ll.lng : Number(vessel.Longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setBubblePos(null);
      return;
    }

    const size = map.getSize();
    let point = map.latLngToContainerPoint([lat, lng]);

    if (
      bringToCenter
      && !centeringPanRef.current
      && isBubbleOffScreen(point, size)
    ) {
      const desired = L.point(
        size.x / 2,
        size.y / 2 + (BUBBLE_EST_HEIGHT + BUBBLE_PIN_GAP) / 2,
      );
      const dx = point.x - desired.x;
      const dy = point.y - desired.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        centeringPanRef.current = true;
        map.panBy([dx, dy], { animate: true, duration: 0.4 });
        map.once('moveend', () => {
          centeringPanRef.current = false;
          const current = selectedVesselRef.current;
          if (current && vesselKey(current) === vesselKey(vessel)) {
            updateBubblePosition(current);
          }
        });
      }
    }

    point = map.latLngToContainerPoint([lat, lng]);
    const halfW = Math.min(BUBBLE_WIDTH, Math.max(96, size.x - BUBBLE_EDGE_PAD * 2)) / 2;
    const placeBelow = point.y - BUBBLE_EST_HEIGHT - BUBBLE_PIN_GAP < BUBBLE_EDGE_PAD;
    const left = clampNumber(
      point.x,
      BUBBLE_EDGE_PAD + halfW,
      size.x - BUBBLE_EDGE_PAD - halfW,
    );
    const top = clampNumber(
      point.y,
      placeBelow ? BUBBLE_EDGE_PAD + 10 : BUBBLE_EDGE_PAD + BUBBLE_EST_HEIGHT + BUBBLE_PIN_GAP,
      size.y - BUBBLE_EDGE_PAD,
    );
    const maxArrow = Math.max(12, halfW - 16);

    setBubblePos({
      left,
      top,
      placeBelow,
      arrowShift: clampNumber(point.x - left, -maxArrow, maxArrow),
    });
  }, []);

  const clearLegLayer = useCallback((layerRef) => {
    const map = mapRef.current;
    if (layerRef.current && map) {
      map.removeLayer(layerRef.current);
    }
    layerRef.current = null;
  }, []);

  const clearPreviewLeg = useCallback(() => {
    previewLegTokenRef.current += 1;
    clearLegLayer(previewLegLayerRef);
  }, [clearLegLayer]);

  const clearActiveLeg = useCallback(() => {
    activeLegTokenRef.current += 1;
    clearLegLayer(activeLegLayerRef);
  }, [clearLegLayer]);

  const drawLegPath = useCallback((layerRef, waypoints, mode) => {
    const map = mapRef.current;
    const points = (waypoints || []).filter(
      (wp) => Number.isFinite(wp?.lat) && Number.isFinite(wp?.lng),
    );
    if (!map || points.length < 2) return;
    clearLegLayer(layerRef);
    const style = mode === 'active' ? LEG_ACTIVE : LEG_PREVIEW;
    const dest = points[points.length - 1];
    const layer = L.layerGroup();
    L.polyline(
      points.map((wp) => [wp.lat, wp.lng]),
      {
        ...style,
        interactive: false,
        className: mode === 'active' ? styles.legLineActive : styles.legLinePreview,
      },
    ).addTo(layer);
    L.circleMarker([dest.lat, dest.lng], {
      radius: mode === 'active' ? 5 : 4,
      color: style.color,
      fillColor: style.color,
      fillOpacity: 0.95,
      weight: 1,
      interactive: false,
    }).addTo(layer);
    layer.addTo(map);
    layerRef.current = layer;
  }, [clearLegLayer]);

  const resolveLegSeaRoute = useCallback(async (origin, destination) => {
    const keys = legCacheKeys(origin, destination);
    for (const key of keys) {
      const cachedRoute = routesCacheRef.current.get(key);
      if (cachedRoute?.waypoints?.length) return cachedRoute;
    }

    const route = await fetchVesselRoute({
      origin: routeQueryPort(origin) || origin || destination,
      destination: routeQueryPort(destination) || destination,
    });
    if (route?.waypoints?.length) {
      rememberRouteInCache(routesCacheRef.current, route, origin, destination);
      const last = route.waypoints[route.waypoints.length - 1];
      if (Number.isFinite(last?.lat) && Number.isFinite(last?.lng)) {
        const destKey = String(destination || '').trim().toLowerCase();
        if (destKey) destCoordCacheRef.current.set(destKey, last);
      }
      return routesCacheRef.current.get(keys[0]) || { ...route, legKey: keys[0] || '' };
    }
    return null;
  }, []);

  const showCurrentLeg = useCallback(async (vessel, mode) => {
    const lat = Number(vessel?.Latitude);
    const lng = Number(vessel?.Longitude);
    const { origin, destination } = currentLegPorts(vessel);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !destination) {
      if (mode === 'preview') clearPreviewLeg();
      return;
    }

    const tokenRef = mode === 'active' ? activeLegTokenRef : previewLegTokenRef;
    const layerRef = mode === 'active' ? activeLegLayerRef : previewLegLayerRef;
    const token = (tokenRef.current += 1);
    const key = vesselKey(vessel);

    try {
      const route = await resolveLegSeaRoute(origin, destination);
      if (token !== tokenRef.current) return;
      if (mode === 'preview') {
        const selectedKey = selectedVesselRef.current ? vesselKey(selectedVesselRef.current) : '';
        if (selectedKey && selectedKey === key) {
          clearPreviewLeg();
          return;
        }
      } else if (selectedVesselRef.current && vesselKey(selectedVesselRef.current) !== key) {
        return;
      }
      if (!route?.waypoints?.length || route.source === 'great-circle') {
        if (mode === 'preview') clearPreviewLeg();
        return;
      }
      const snapped = markerPosForVessel(vessel, route.waypoints);
      const marker = vesselMarkersRef.current.get(key);
      if (snapped && marker) {
        vessel.Latitude = snapped.lat;
        vessel.Longitude = snapped.lng;
        if (marker.vesselData) {
          marker.vesselData.Latitude = snapped.lat;
          marker.vesselData.Longitude = snapped.lng;
        }
        marker.setLatLng([snapped.lat, snapped.lng]);
        if (mode === 'active') updateBubblePosition(vessel);
      }
      const path = route.waypoints.filter(
        (wp) => Number.isFinite(wp?.lat) && Number.isFinite(wp?.lng),
      );
      if (path.length < 2) {
        if (mode === 'preview') clearPreviewLeg();
        return;
      }
      drawLegPath(layerRef, path, mode);
    } catch {
      if (token === tokenRef.current && mode === 'preview') clearPreviewLeg();
    }
  }, [clearPreviewLeg, drawLegPath, resolveLegSeaRoute, updateBubblePosition]);

  const selectVessel = useCallback((vessel) => {
    selectedVesselRef.current = vessel;
    setSelectedVessel(vessel);
    setPanelOpen(false);
    setTermsDraft(vessel?.commercial?.terms || '');
    setHiddenBlocks({
      voyage: false,
      commercial: false,
      financials: false,
      agents: false,
    });
    updateBubblePosition(vessel, { bringToCenter: true });
    clearPreviewLeg();

    const leg = vesselVoyageLeg(vessel);
    selectedLegKeyRef.current = leg?.key || null;
    setRouteInfo(leg ? routesCacheRef.current.get(leg.key) || null : null);

    vesselMarkersRef.current.forEach((marker, key) => {
      const active = key === vesselKey(vessel);
      marker.setIcon(createVesselIcon(
        vesselDisplayName(marker.vesselData || vessel),
        active,
        { fleet: Boolean(marker.vesselData?.isFleet) },
      ));
    });

    routeLayersRef.current.forEach((entry, legKey) => {
      const active = legKey === selectedLegKeyRef.current;
      entry.polyline.setStyle({
        color: active ? '#f4652c' : entry.color,
        weight: active ? 4 : 2,
        opacity: active ? 0.95 : 0.5,
      });
    });

    showCurrentLeg(vessel, 'active');
  }, [clearPreviewLeg, showCurrentLeg, updateBubblePosition]);

  const clearAllRoutes = useCallback(() => {
    const map = mapRef.current;
    if (routesLayerRef.current && map) {
      map.removeLayer(routesLayerRef.current);
    }
    routesLayerRef.current = null;
    routeLayersRef.current.clear();
    routesCacheRef.current.clear();
    selectedLegKeyRef.current = null;
    setRouteInfo(null);
  }, []);

  const snapMarkersOntoRoutes = useCallback(() => {
    vesselMarkersRef.current.forEach((marker) => {
      const vessel = marker.vesselData;
      if (!vessel) return;
      const route = cachedRouteForVessel(vessel, routesCacheRef.current);
      if (!route?.waypoints?.length) return;
      const snapped = markerPosForVessel(vessel, route.waypoints);
      if (!snapped) return;
      // Persist so later re-renders don't drop the pin back onto raw AIS/origin.
      vessel.Latitude = snapped.lat;
      vessel.Longitude = snapped.lng;
      marker.setLatLng([snapped.lat, snapped.lng]);
    });
    const selected = selectedVesselRef.current;
    if (selected) updateBubblePosition(selected);
  }, [updateBubblePosition]);

  const cacheFleetRoutes = useCallback((routes) => {
    const fleet = fleetVesselsRef.current || [];
    (routes || []).forEach((route) => {
      if (!route?.waypoints?.length) return;
      if (route.legKey) {
        routesCacheRef.current.set(route.legKey, route);
      }
      const routeShort = String(route.legKey || '')
        .split('|')
        .map((part) => routeQueryPort(part))
        .join('|');
      // Alias full + short port keys for every vessel that shares this leg.
      fleet.forEach((vessel) => {
        const declared = vesselVoyageLeg(vessel);
        const { origin, destination } = currentLegPorts(vessel);
        const vesselKeys = [
          declared?.key,
          ...legCacheKeys(declared?.origin, declared?.destination),
          ...legCacheKeys(origin, destination),
        ].filter(Boolean);
        const matches = route.legKey && vesselKeys.includes(route.legKey)
          || (routeShort && vesselKeys.some((key) => {
            const short = String(key).split('|').map((part) => routeQueryPort(part)).join('|');
            return short === routeShort;
          }));
        if (!matches) return;
        rememberRouteInCache(
          routesCacheRef.current,
          route,
          declared?.origin || origin,
          declared?.destination || destination,
        );
      });
    });
  }, []);

  const drawFleetRoutes = useCallback((routes) => {
    const map = mapRef.current;
    if (!map || !routes?.length) return;

    clearAllRoutes();
    cacheFleetRoutes(routes);
    snapMarkersOntoRoutes();
    if (!showRoutesRef.current) return;

    const layer = L.layerGroup();
    routes.forEach((route, index) => {
      if (!route?.waypoints?.length || !route.legKey) return;

      const color = ROUTE_COLORS[index % ROUTE_COLORS.length];
      const latlngs = route.waypoints.map((wp) => [wp.lat, wp.lng]);
      const polyline = L.polyline(latlngs, {
        color,
        weight: 2,
        opacity: 0.5,
      }).addTo(layer);

      routeLayersRef.current.set(route.legKey, { polyline, color });
    });

    layer.addTo(map);
    routesLayerRef.current = layer;
  }, [cacheFleetRoutes, clearAllRoutes, snapMarkersOntoRoutes]);

  const loadFleetRoutes = useCallback(async (vessels) => {
    setRoutesLoading(true);
    try {
      const routes = await fetchFleetRoutes(vessels, { maxLegs: MAX_AUTO_ROUTES });
      drawFleetRoutes(routes);
    } catch {
      clearAllRoutes();
    } finally {
      setRoutesLoading(false);
    }
  }, [clearAllRoutes, drawFleetRoutes]);

  const clearSelection = useCallback(() => {
    selectedVesselRef.current = null;
    selectedLegKeyRef.current = null;
    setSelectedVessel(null);
    setRouteInfo(null);
    setPanelOpen(false);
    setBubblePos(null);
    clearPreviewLeg();
    clearActiveLeg();
    vesselMarkersRef.current.forEach((marker) => {
      marker.setIcon(createVesselIcon(
        vesselDisplayName(marker.vesselData),
        false,
        { fleet: Boolean(marker.vesselData?.isFleet) },
      ));
    });
    routeLayersRef.current.forEach((entry) => {
      entry.polyline.setStyle({
        color: entry.color,
        weight: 2,
        opacity: 0.5,
      });
    });
  }, [clearActiveLeg, clearPreviewLeg]);

  const clearMarkers = useCallback(() => {
    markerLayerRef.current?.clearLayers();
    vesselMarkersRef.current.clear();
  }, []);

  const renderVisibleMarkers = useCallback((vessels, { fit = false } = {}) => {
    const map = mapRef.current;
    const layer = markerLayerRef.current;
    if (!map || !layer) return;

    clearMarkers();
    const bounds = [];

    vessels.forEach((vessel) => {
      const lat = Number(vessel.Latitude);
      const lng = Number(vessel.Longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const name = vesselDisplayName(vessel);
      const marker = L.marker([lat, lng], {
        icon: createVesselIcon(name, false, { fleet: Boolean(vessel.isFleet) }),
        riseOnHover: true,
        zIndexOffset: vessel.isFleet ? 200 : 0,
      }).addTo(layer);

      marker.vesselData = vessel;
      vesselMarkersRef.current.set(vesselKey(vessel), marker);

      marker.on('click', (event) => {
        L.DomEvent.stopPropagation(event);
        selectVessel(vessel);
      });
    });

    snapMarkersOntoRoutes();
    vesselMarkersRef.current.forEach((marker) => {
      const ll = marker.getLatLng();
      if (ll) bounds.push([ll.lat, ll.lng]);
    });

    if (fit && bounds.length > 0) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: AUTO_LOAD_MAX_ZOOM });
    } else if (fit) {
      map.setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
    }

    if (selectedVesselRef.current) {
      const stillVisible = vessels.find((vessel) => vesselKey(vessel) === vesselKey(selectedVesselRef.current));
      if (stillVisible) selectVessel(stillVisible);
      else clearSelection();
    }
  }, [clearMarkers, clearSelection, selectVessel, snapMarkersOntoRoutes]);

  const applyVisibility = useCallback(({ fit = false } = {}) => {
    const ais = showAisRef.current
      ? aisVesselsRef.current.filter((vessel) => vesselMatchesFilters(vessel, filtersRef.current))
      : [];
    const fleet = showFleetRef.current
      ? fleetVesselsRef.current.filter((vessel) => vesselMatchesFilters(vessel, filtersRef.current))
      : [];
    renderVisibleMarkers([...ais, ...fleet], { fit });

    if (!showRoutesRef.current) {
      if (routesLayerRef.current && mapRef.current) {
        mapRef.current.removeLayer(routesLayerRef.current);
        routesLayerRef.current = null;
        routeLayersRef.current.clear();
      }
    } else if (!routesLayerRef.current && routesCacheRef.current.size) {
      drawFleetRoutes([...routesCacheRef.current.values()]);
    }
  }, [drawFleetRoutes, renderVisibleMarkers]);

  const loadFleet = useCallback(async () => {
    setLoading(true);
    clearSelection();

    try {
      // Spot Ops In Ops only — do not auto-load open-market AIS hub vessels.
      const fleetData = await fetchFleetOverlay({ selBType: businessTypeRef.current })
        .catch(() => ({ resultCode: 200, vessels: [] }));
      const fleet = (fleetData.vessels || []).map((vessel) => ({ ...vessel, isFleet: true }));

      setAisVessels([]);
      setFleetVessels(fleet);
      aisVesselsRef.current = [];
      fleetVesselsRef.current = fleet;

      if (!fleet.length) {
        await alert({
          title: 'Notice',
          message: 'No Spot Ops In Ops vessels found!',
          confirmLabel: 'OK',
        });
        clearMarkers();
        clearAllRoutes();
        return;
      }

      applyVisibility({ fit: true });
      loadFleetRoutes(fleet.filter((v) => v.OriginDeclared && v.DestDeclared));
    } catch (error) {
      await alert({
        title: 'Error',
        message: error.message || 'Something went wrong!',
        confirmLabel: 'OK',
      });
      clearMarkers();
      clearAllRoutes();
    } finally {
      setLoading(false);
    }
  }, [alert, applyVisibility, clearAllRoutes, clearMarkers, clearSelection, loadFleetRoutes]);

  loadFleetRef.current = loadFleet;

  useEffect(() => {
    businessTypeRef.current = businessType;
    if (!mapRef.current) return;
    loadFleetRef.current();
  }, [businessType]);

  const handleSearch = useCallback(async () => {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    try {
      const data = await fetchVesselLastPosition(q);
      const vessel = data.vessel || data.vessels?.[0];
      if (!vessel) {
        await alert({
          title: 'Notice',
          message: 'No vessel matched that search.',
          confirmLabel: 'OK',
        });
        return;
      }

      const lat = Number(vessel.Latitude);
      const lng = Number(vessel.Longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        await alert({
          title: 'Notice',
          message: 'Vessel found but position is unavailable.',
          confirmLabel: 'OK',
        });
        return;
      }

      const imo = String(vessel.ImoNumber || '').trim();
      const existingFleet = fleetVesselsRef.current.find(
        (row) => String(row.ImoNumber || '').trim() === imo,
      );
      const merged = {
        ...vessel,
        isFleet: Boolean(existingFleet || vessel.isFleet),
        fleetVoyageNo: existingFleet?.fleetVoyageNo || vessel.fleetVoyageNo,
        fleetKind: existingFleet?.fleetKind || vessel.fleetKind,
        fleetComId: existingFleet?.fleetComId || vessel.fleetComId,
        commercial: existingFleet?.commercial || vessel.commercial,
      };

      if (merged.isFleet) {
        const nextFleet = [
          merged,
          ...fleetVesselsRef.current.filter((row) => String(row.ImoNumber || '').trim() !== imo),
        ];
        setFleetVessels(nextFleet);
        fleetVesselsRef.current = nextFleet;
      } else {
        const nextAis = [
          merged,
          ...aisVesselsRef.current.filter((row) => String(row.ImoNumber || '').trim() !== imo),
        ];
        setAisVessels(nextAis);
        aisVesselsRef.current = nextAis;
      }

      applyVisibility();
      mapRef.current?.setView([lat, lng], SEARCH_MAP_ZOOM);
      selectVessel(merged);
    } catch (error) {
      await alert({
        title: 'Error',
        message: error.message || 'Search failed.',
        confirmLabel: 'OK',
      });
    } finally {
      setSearching(false);
    }
  }, [alert, applyVisibility, searchQuery, selectVessel]);

  const syncContinentLabels = useCallback((styleId = mapStyleRef.current) => {
    const map = mapRef.current;
    if (!map) return;

    const show = styleId === 'dark' && map.getZoom() <= CONTINENT_LABEL_MAX_ZOOM;
    if (!show) {
      if (continentLabelsLayerRef.current) {
        map.removeLayer(continentLabelsLayerRef.current);
        continentLabelsLayerRef.current = null;
      }
      return;
    }

    if (continentLabelsLayerRef.current) return;

    const layer = L.layerGroup();
    CONTINENT_LABELS.forEach((continent) => {
      const icon = L.divIcon({
        className: styles.continentLabelWrap,
        html: `<span class="${styles.continentLabel}">${continent.name}</span>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      L.marker([continent.lat, continent.lng], {
        icon,
        interactive: false,
        keyboard: false,
      }).addTo(layer);
    });
    layer.addTo(map);
    continentLabelsLayerRef.current = layer;
  }, []);

  const handleMapStyleChange = useCallback((styleId) => {
    setMapStyle(styleId);
    mapStyleRef.current = styleId;
    const map = mapRef.current;
    const style = MAP_STYLES[styleId];
    if (!map || !style) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    tileLayerRef.current = L.tileLayer(style.url, {
      attribution: MAP_ATTRIBUTION,
      className: style.tileClassName || '',
    }).addTo(map);
    syncContinentLabels(styleId);
  }, [syncContinentLabels]);

  const handlePickMapStyle = useCallback((styleId) => {
    userPickedMapStyleRef.current = true;
    handleMapStyleChange(styleId);
  }, [handleMapStyleChange]);

  useEffect(() => {
    if (userPickedMapStyleRef.current || mapStyleRef.current === themeMapStyle) return;
    handleMapStyleChange(themeMapStyle);
  }, [themeMapStyle, handleMapStyleChange]);

  useEffect(() => {
    applyVisibility();
  }, [filters, showAis, showFleet, applyVisibility]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!showRoutes) {
      if (routesLayerRef.current) {
        map.removeLayer(routesLayerRef.current);
        routesLayerRef.current = null;
        routeLayersRef.current.clear();
      }
      return;
    }
    if (!routesLayerRef.current && routesCacheRef.current.size) {
      drawFleetRoutes([...routesCacheRef.current.values()]);
    }
  }, [drawFleetRoutes, showRoutes]);

  useEffect(() => {
    setHeading({
      title: (
        <span className={styles.headerTitleStack}>
          <span className={styles.headerTitleRow}>
            {LIVE_VESSEL_MAP_TITLE}
            <span className={styles.liveBadge}>
              <span className={styles.liveDot} aria-hidden="true" />
              {LIVE_VESSEL_MAP_BADGE}
            </span>
          </span>
          <span className={styles.headerHint}>{LIVE_VESSEL_MAP_HINT}</span>
        </span>
      ),
    });
    return () => setHeading(null);
  }, [setHeading]);

  useEffect(() => {
    const ownerId = headerOwnerIdRef.current;
    setActions(
      <>
        <span className={styles.headerSelect}>
          <CardSelect
            options={BUSINESS_TYPE_OPTIONS}
            value={businessType}
            onChange={(value) => {
              rememberBusinessType(BUSINESS_TYPE_KEYS.liveVesselMap, value);
              setBusinessType(value);
            }}
            placeholder="All"
            ariaLabel="Business type"
            align="end"
          />
        </span>
        <button
          type="button"
          className={modalStyles.dailyPosBtn}
          onClick={() => setDailyPositionsOpen(true)}
        >
          Daily Positions
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M7 17L17 7" />
            <path d="M8 7h9v9" />
          </svg>
        </button>
        <button
          type="button"
          className={styles.refreshBtn}
          aria-label="Refresh"
          onClick={() => loadFleetRef.current()}
        >
          <span className={styles.refreshIcon} aria-hidden="true">{REFRESH_ICON}</span>
        </button>
      </>,
      ownerId,
    );
    return () => clearActions(ownerId);
  }, [setActions, clearActions, businessType]);

  const handleMapClick = useCallback(() => {
    clearSelection();
  }, [clearSelection]);

  const toggleBlock = useCallback((key) => {
    setHiddenBlocks((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return undefined;

    const map = L.map(mapContainerRef.current, {
      zoomControl: false,
    }).setView(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    map.attributionControl.setPrefix(false);
    const initialStyle = MAP_STYLES[mapStyleRef.current];
    tileLayerRef.current = L.tileLayer(initialStyle.url, {
      attribution: MAP_ATTRIBUTION,
      className: initialStyle.tileClassName || '',
    }).addTo(map);

    markerLayerRef.current = L.layerGroup().addTo(map);
    map.on('click', handleMapClick);

    const syncBubble = () => {
      if (selectedVesselRef.current) {
        updateBubblePosition(selectedVesselRef.current);
      }
    };
    const onZoomEnd = () => {
      syncBubble();
      syncContinentLabels(mapStyleRef.current);
    };
    map.on('move', syncBubble);
    map.on('zoom', syncBubble);
    map.on('moveend', syncBubble);
    map.on('zoomend', onZoomEnd);

    mapRef.current = map;
    syncContinentLabels(mapStyleRef.current);
    loadFleetRef.current();

    return () => {
      map.off('click', handleMapClick);
      map.off('move', syncBubble);
      map.off('zoom', syncBubble);
      map.off('moveend', syncBubble);
      map.off('zoomend', onZoomEnd);
      if (continentLabelsLayerRef.current) {
        map.removeLayer(continentLabelsLayerRef.current);
        continentLabelsLayerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markerLayerRef.current = null;
      routesLayerRef.current = null;
      routeLayersRef.current.clear();
      routesCacheRef.current.clear();
      destCoordCacheRef.current.clear();
      previewLegLayerRef.current = null;
      activeLegLayerRef.current = null;
    };
  }, [handleMapClick, syncContinentLabels, updateBubblePosition]);

  const commercial = useMemo(
    () => (selectedVessel ? resolveCommercial(selectedVessel) : null),
    [selectedVessel],
  );
  const vfHref = commercial ? workingVfHref(commercial) : '';
  const tceTone = metricTone(commercial?.tce);
  const pnlTone = metricTone(commercial?.pnl);
  const legFrom = commercial?.legFrom || '';
  const legTo = commercial?.legTo || '';
  const passageFrom = commercial?.from || legFrom || '';
  const passageTo = commercial?.to || legTo || '';
  const lastPos = vesselField(selectedVessel, 'PositionLastUpdated');
  const imo = vesselField(selectedVessel, 'ImoNumber');

  return (
    <div className={`zafira-page ${styles.page}`}>
      <LoadingOverlay show={loading || routesLoading || searching} label="Loading" />

      <DailyPositionsModal
        open={dailyPositionsOpen}
        onClose={() => setDailyPositionsOpen(false)}
      />

      <div
        ref={mapWrapRef}
        className={`${styles.mapWrap}${mapStyle === 'dark' ? ` ${styles.mapWrapDark}` : ''}`}
      >
        <LiveVesselMapControls
          mapStyle={mapStyle}
          onMapStyleChange={handlePickMapStyle}
        />
        <div ref={mapContainerRef} className={styles.map} aria-label="Vessel positions map" />

        {selectedVessel && commercial && bubblePos && !panelOpen ? (
          <div
            className={`${styles.bubble}${bubblePos.placeBelow ? ` ${styles.bubbleBelow}` : ''}`}
            style={{
              left: bubblePos.left,
              top: bubblePos.top,
              '--bubble-arrow-shift': `${bubblePos.arrowShift || 0}px`,
            }}
            role="dialog"
            aria-label={`${commercial.name} summary`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className={styles.bubbleTop}>
              <div className={styles.bubbleVessel}>{commercial.name}</div>
              {commercial.contractLabel ? (
                <span className={`${styles.contractChip} ${contractChipClass(commercial.contract)}`}>
                  {commercial.contractLabel}
                </span>
              ) : null}
            </div>

            {(legFrom || legTo) ? (
              <>
                <p className={styles.bubbleLegLabel}>Current Leg</p>
                <div className={styles.bubbleLeg}>
                  {legFrom ? <span className={`${styles.tag} ${styles.tagFrom}`}>{legFrom}</span> : null}
                  {legFrom && legTo ? <span className={styles.bubbleArrow}>→</span> : null}
                  {legTo ? <span className={`${styles.tag} ${styles.tagTo}`}>{legTo}</span> : null}
                </div>
              </>
            ) : null}

            {(commercial.tce != null || commercial.pnl != null) ? (
              <div className={styles.bubbleMetrics}>
                <div className={`${styles.bmetric}${tceTone === 'pos' ? ` ${styles.bmetricPos}` : ''}${tceTone === 'neg' ? ` ${styles.bmetricNeg}` : ''}`}>
                  <div className={styles.bmetricLabel}>TCE</div>
                  <div className={styles.bmetricValue}>{formatMoney(commercial.tce) || '—'}</div>
                </div>
                <div className={`${styles.bmetric}${pnlTone === 'pos' ? ` ${styles.bmetricPos}` : ''}${pnlTone === 'neg' ? ` ${styles.bmetricNeg}` : ''}`}>
                  <div className={styles.bmetricLabel}>P&L</div>
                  <div className={styles.bmetricValue}>{formatMoney(commercial.pnl) || '—'}</div>
                </div>
              </div>
            ) : (
              <div className={styles.bubbleMeta}>
                {imo ? (
                  <div className={styles.bubbleMetaRow}>
                    <span>IMO</span>
                    <span>{imo}</span>
                  </div>
                ) : null}
                {lastPos ? (
                  <div className={styles.bubbleMetaRow}>
                    <span>Last pos</span>
                    <span>{lastPos}</span>
                  </div>
                ) : null}
              </div>
            )}

            {commercial.approachingAgent ? (
              <div className={styles.bubbleAgent}>
                <div className={styles.bubbleAgentIco}>
                  {agentInitials(commercial.approachingAgent.name)}
                </div>
                <div>
                  <div className={styles.bubbleAgentName}>{commercial.approachingAgent.name}</div>
                  <div className={styles.bubbleAgentRole}>
                    {commercial.approachingAgent.role || 'Agent'}
                  </div>
                </div>
              </div>
            ) : null}

            <button
              type="button"
              className={styles.btnDetails}
              onClick={() => setPanelOpen(true)}
            >
              Full Details
            </button>
          </div>
        ) : null}
      </div>

      {panelOpen && selectedVessel && commercial ? (
        <>
          <div
            className={styles.scrim}
            onClick={() => setPanelOpen(false)}
            aria-hidden="true"
          />
          <aside className={styles.sidePanel} role="dialog" aria-label="Vessel details">
            <div className={styles.panelHead}>
              <div className={styles.panelHeadTop}>
                <div>
                  <h3 className={styles.panelVesselName}>{commercial.name}</h3>
                  <div className={styles.panelTypeRow}>
                    {commercial.vesselType ? (
                      <p className={styles.panelVesselType}>{commercial.vesselType}</p>
                    ) : commercial.voyageNo ? (
                      <p className={styles.panelVesselType}>{commercial.voyageNo}</p>
                    ) : (
                      <p className={styles.panelVesselType}>
                        {selectedVessel.isFleet ? 'Our fleet' : 'Open market'}
                        {imo ? ` · IMO ${imo}` : ''}
                      </p>
                    )}
                  </div>
                  <div className={styles.panelChips}>
                    {commercial.contractLabel ? (
                      <span className={`${styles.contractChip} ${contractChipClass(commercial.contract)}`}>
                        {commercial.contractLabel}
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.panelClose}
                  onClick={() => setPanelOpen(false)}
                  aria-label="Close details"
                >
                  ✕
                </button>
              </div>

              {(passageFrom || passageTo) ? (
                <div className={styles.panelLeg}>
                  {passageFrom ? <span className={`${styles.tag} ${styles.tagFrom}`}>{passageFrom}</span> : null}
                  {passageFrom && passageTo ? <span className={styles.bubbleArrow}>→</span> : null}
                  {passageTo ? <span className={`${styles.tag} ${styles.tagTo}`}>{passageTo}</span> : null}
                </div>
              ) : null}
            </div>

            <div className={styles.panelBody}>
              <DetailBlock
                themeClass={styles.themeNavy}
                title="Voyage"
                hidden={hiddenBlocks.voyage}
                onToggle={() => toggleBlock('voyage')}
              >
                <DetailRow label="Voyage No." value={commercial.voyageNo} />
                <DetailRow label="Cargo" value={commercial.cargo} />
                <DetailRow label="Laycan" value={commercial.laycan} />
                <DetailRow
                  label="Full Passage"
                  value={(passageFrom || passageTo)
                    ? `${passageFrom || '—'} → ${passageTo || '—'}`
                    : ''}
                />
              </DetailBlock>

              <DetailBlock
                themeClass={styles.themeOrange}
                title="Commercial Info"
                hidden={hiddenBlocks.commercial}
                onToggle={() => toggleBlock('commercial')}
              >
                <DetailRow label="Contract Type" value={commercial.contractLabel} />
                {commercial.contract ? (
                  <DetailRow
                    label={rateRowLabel(commercial.contract)}
                    value={commercial.rate}
                  />
                ) : null}
                <DetailRow label="Charterer" value={commercial.charterer} />
                <DetailRow label="Owner" value={commercial.owner} />
                <TermsRow value={termsDraft} onChange={setTermsDraft} />
              </DetailBlock>

              <DetailBlock
                themeClass={styles.themePurple}
                title="Financials"
                hidden={hiddenBlocks.financials}
                onToggle={() => toggleBlock('financials')}
              >
                <div className={styles.pfinRow}>
                  <div className={`${styles.pfinChip}${tceTone === 'pos' ? ` ${styles.pfinPos}` : ''}${tceTone === 'neg' ? ` ${styles.pfinNeg}` : ''}`}>
                    <div className={styles.pfinLabel}>TCE</div>
                    <div className={styles.pfinValue}>{formatMoney(commercial.tce) || '—'}</div>
                  </div>
                  <div className={`${styles.pfinChip}${pnlTone === 'pos' ? ` ${styles.pfinPos}` : ''}${pnlTone === 'neg' ? ` ${styles.pfinNeg}` : ''}`}>
                    <div className={styles.pfinLabel}>P&L</div>
                    <div className={styles.pfinValue}>{formatMoney(commercial.pnl) || '—'}</div>
                  </div>
                </div>
                {vfHref ? (
                  <Link className={styles.btnVf} to={vfHref}>
                    {VF_ICON}
                    Voyage Worksheet
                  </Link>
                ) : (
                  <span className={`${styles.btnVf} ${styles.btnVfDisabled}`} aria-disabled="true">
                    {VF_ICON}
                    Voyage Worksheet
                  </span>
                )}
              </DetailBlock>

              <DetailBlock
                themeClass={styles.themeBrown}
                title="Agent / Broker"
                hidden={hiddenBlocks.agents}
                onToggle={() => toggleBlock('agents')}
              >
                {commercial.contacts.length ? (
                  commercial.contacts.map((contact) => (
                    <div key={`${contact.name}-${contact.contact || contact.role}`} className={styles.agentCard}>
                      <div className={styles.agentAvatar}>{agentInitials(contact.name)}</div>
                      <div>
                        <div className={styles.agentName}>{contact.name}</div>
                        {contact.company ? <div className={styles.agentMeta}>{contact.company}</div> : null}
                        {contact.contact ? <div className={styles.agentMeta}>{contact.contact}</div> : null}
                        {contact.role ? <span className={styles.agentRole}>{contact.role}</span> : null}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className={styles.emptyHint}>No agent or broker on file for this voyage.</p>
                )}
              </DetailBlock>
            </div>
          </aside>
        </>
      ) : null}
    </div>
  );
}
