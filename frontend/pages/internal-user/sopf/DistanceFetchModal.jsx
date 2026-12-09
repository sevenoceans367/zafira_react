import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Button, CardSelect, useAlert } from '@bainbridge/shared-ui';
import { fetchPortDistance } from '../../../services/estimateDetail.js';
import { formatDistance } from './estimateCalculations.js';
import {
  NAVIGATION_METHOD_OPTIONS,
  PASSAGE_AREA_OPTIONS,
  PIRACY_ZONE_OPTIONS,
  defaultAllowedPassages,
  groupPassagesByRegion,
} from './distanceFetch.constants.js';
import styles from './DistanceFetchModal.module.css';
import { attachBasemap } from '../../../components/maps/basemap.js';
import { useAppMapTheme } from '../../../components/maps/useAppMapTheme.js';
import { routeLayer } from '../../../components/maps/routeLines.js';

/** The route popup has no map style switch: it uses the light look ("Ocean first"). */

function rangeOptions(max, suffix = '') {
  const opts = [];
  for (let i = 0; i <= max; i += 1) {
    opts.push({ id: String(i), name: `${i}${suffix}` });
  }
  return opts;
}

function splitPortDisplay(name, fallbackId) {
  const raw = String(name || '').trim();
  if (!raw) {
    return { primary: fallbackId || '—', secondary: '' };
  }
  const [primary, ...rest] = raw.split(' / ');
  return {
    primary: primary.trim() || raw,
    secondary: rest.join(' / ').trim(),
  };
}

const INTERVAL_OPTIONS = rangeOptions(500, ' n.m.');
const PERCENT_OPTIONS = rangeOptions(100, '%');
const NAV_METHOD_OPTIONS = NAVIGATION_METHOD_OPTIONS.map((o) => ({
  id: o.value,
  name: o.label,
}));
const PIRACY_OPTIONS = PIRACY_ZONE_OPTIONS.map((o) => ({
  id: o.value,
  name: o.label,
}));

export default function DistanceFetchModal({
  open,
  leg,
  onClose,
  onConfirm,
}) {
  const alert = useAlert();
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const basemapRef = useRef(null);
  // The map look follows the app theme.
  const mapThemeId = useAppMapTheme();
  const mapThemeRef = useRef(mapThemeId);
  mapThemeRef.current = mapThemeId;
  const basemapThemeRef = useRef(null);
  const layerRef = useRef(null);

  const [navMethod, setNavMethod] = useState('1');
  const [greatCircleInterval, setGreatCircleInterval] = useState('0');
  const [secaAvoidance, setSecaAvoidance] = useState('0');
  const [aslCompliance, setAslCompliance] = useState('0');
  const [piracyZone, setPiracyZone] = useState('');
  const [allowedPassages, setAllowedPassages] = useState(defaultAllowedPassages);
  const [passageQuery, setPassageQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!open || !leg) return;
    setNavMethod('1');
    setGreatCircleInterval('0');
    setSecaAvoidance('0');
    setAslCompliance('0');
    setPiracyZone('');
    setAllowedPassages(defaultAllowedPassages());
    setPassageQuery('');
    setLoading(false);
    setError('');
    setResult(null);
  }, [open, leg?.id]);

  // Auto-fetch on open (matches PHP getShowModel → getdistancemap)
  useEffect(() => {
    if (!open || !leg?.fromPortId || !leg?.toPortId) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const data = await fetchPortDistance({
          startPortId: leg.fromPortId,
          endPortId: leg.toPortId,
          greatCircleInterval: 0,
          secaAvoidance: 0,
          aslCompliance: 0,
          allowedAreas: defaultAllowedPassages(),
        });
        if (cancelled) return;
        if (Number(data.resultCode) !== 1) {
          throw new Error(data.resultText || 'Distance lookup failed.');
        }
        if (!data.waypoints?.length) {
          throw new Error(data.resultText || 'No route waypoints returned.');
        }
        setResult(data);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to fetch distance.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, leg?.id, leg?.fromPortId, leg?.toPortId]);

  const [mapReady, setMapReady] = useState(false);
  const fromPortLabel = splitPortDisplay(leg?.fromPortName, leg?.fromPortId).primary;
  const toPortLabel = splitPortDisplay(leg?.toPortName, leg?.toPortId).primary;

  useEffect(() => {
    const removeMap = () => {
      basemapRef.current?.remove();
      basemapRef.current = null;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        layerRef.current = null;
      }
      setMapReady(false);
    };
    if (!open) {
      removeMap();
      return undefined;
    }

    const timer = setTimeout(() => {
      if (!mapRef.current || mapInstanceRef.current) return;
      // minZoom 1: MapLibre's basemap loses sync with Leaflet at zoom 0.
      const map = L.map(mapRef.current, { zoomSnap: 0.25, minZoom: 1, maxZoom: 10 }).setView([20, 0], 2);
      // Show only "Seven Oceans" — hide default "Leaflet |" prefix.
      map.attributionControl.setPrefix(false);
      basemapRef.current = attachBasemap(map, mapThemeRef.current, { attribution: 'Seven Oceans', maxZoom: 10 });
      basemapThemeRef.current = mapThemeRef.current;
      mapInstanceRef.current = map;
      map.invalidateSize();
      setMapReady(true);
    }, 50);

    return () => {
      clearTimeout(timer);
      removeMap();
    };
  }, [open]);

  // Theme switched while the map is open: swap the basemap in place.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || basemapThemeRef.current === mapThemeId) return;
    basemapRef.current?.remove();
    basemapRef.current = attachBasemap(map, mapThemeId, { attribution: 'Seven Oceans', maxZoom: 10 });
    basemapThemeRef.current = mapThemeId;
  }, [mapThemeId]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady || !result?.waypoints?.length) return;

    if (layerRef.current) {
      map.removeLayer(layerRef.current);
      layerRef.current = null;
    }

    // An estimate route has no vessel on it, so it is one solid line with a ring at the start
    // port and a square at the end port. No information card is drawn on the line.
    const layer = routeLayer({
      waypoints: result.waypoints,
      themeId: mapThemeId,
      colorKey: 'route',
      fromName: fromPortLabel,
      toName: toPortLabel,
    });
    if (!layer) return;
    layer.addTo(map);
    layerRef.current = layer;
    const bounds = L.featureGroup(
      layer.getLayers().filter((item) => item instanceof L.Polyline),
    ).getBounds();
    map.invalidateSize();
    // Wider side padding leaves room for the port names drawn beside each end.
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [90, 40] });
  }, [result, mapReady, fromPortLabel, toPortLabel, mapThemeId]);

  const filteredPassages = useMemo(() => {
    const q = passageQuery.trim().toLowerCase();
    if (!q) return PASSAGE_AREA_OPTIONS;
    return PASSAGE_AREA_OPTIONS.filter((p) => p.label.toLowerCase().includes(q));
  }, [passageQuery]);

  const passageGroups = useMemo(
    () => groupPassagesByRegion(filteredPassages),
    [filteredPassages],
  );

  const fromPort = splitPortDisplay(leg?.fromPortName, leg?.fromPortId);
  const toPort = splitPortDisplay(leg?.toPortName, leg?.toPortId);

  const togglePassage = (id) => {
    setAllowedPassages((current) => (
      current.includes(id)
        ? current.filter((x) => x !== id)
        : [...current, id]
    ));
  };

  const clearAllPassages = () => {
    setAllowedPassages([]);
  };

  const handleGetDistance = async () => {
    if (!leg?.fromPortId || !leg?.toPortId) {
      await alert({
        title: 'Missing Information',
        message: 'Please select From Port and To Port',
        confirmLabel: 'OK',
      });
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const allowedAreas = [...allowedPassages];
      if (piracyZone) allowedAreas.push(Number(piracyZone));
      const data = await fetchPortDistance({
        startPortId: leg.fromPortId,
        endPortId: leg.toPortId,
        greatCircleInterval: navMethod === '1' ? greatCircleInterval : 0,
        secaAvoidance,
        aslCompliance,
        allowedAreas,
      });
      if (Number(data.resultCode) !== 1) {
        throw new Error(data.resultText || 'Distance lookup failed.');
      }
      if (!data.waypoints?.length) {
        throw new Error(data.resultText || 'No route waypoints returned.');
      }
      setResult(data);
    } catch (err) {
      setError(err.message || 'Failed to fetch distance.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = () => {
    if (!result || !leg) return;
    onConfirm?.(leg.id, {
      distance: formatDistance(result.totalDistance) || '0.000',
      secaDistance: formatDistance(result.secaDistance) || '0.000',
      navMethod: navMethod || undefined,
      canals: result.canals || { turkish: false, suez: false, panama: false },
    });
    onClose?.();
  };

  if (!open || !leg) return null;

  return createPortal(
    <div className={styles.backdrop} role="presentation" onClick={onClose}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="distance-fetch-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h4 id="distance-fetch-title" className={styles.title}>
            Route
          </h4>
          <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.section}>
            <p className={styles.sectionLabel}>Route</p>
            <div className={`${styles.formGrid} ${styles.routeRow}${navMethod === '1' ? ` ${styles.routeRowWithInterval}` : ''}`}>
              <div>
                <div className={styles.fieldLabel}>From Port</div>
                <div className={styles.portBox}>
                  <div className={styles.portPrimary}>{fromPort.primary}</div>
                  {fromPort.secondary ? (
                    <div className={styles.portSecondary}>{fromPort.secondary}</div>
                  ) : null}
                </div>
              </div>
              <div>
                <div className={styles.fieldLabel}>To Port</div>
                <div className={styles.portBox}>
                  <div className={styles.portPrimary}>{toPort.primary}</div>
                  {toPort.secondary ? (
                    <div className={styles.portSecondary}>{toPort.secondary}</div>
                  ) : null}
                </div>
              </div>
              <div>
                <div className={styles.fieldLabel}>Navigation Method</div>
                <div className={styles.cardSelect}>
                  <CardSelect
                    options={NAV_METHOD_OPTIONS}
                    value={navMethod}
                    onChange={setNavMethod}
                    placeholder="Navigation Method"
                    ariaLabel="Navigation Method"
                    align="start"
                  />
                </div>
              </div>
              {navMethod === '1' ? (
                <div>
                  <div className={styles.fieldLabel}>Great Circle Interval (n.m.)</div>
                  <div className={styles.cardSelect}>
                    <CardSelect
                      options={INTERVAL_OPTIONS}
                      value={greatCircleInterval}
                      onChange={setGreatCircleInterval}
                      placeholder="Interval"
                      ariaLabel="Great Circle Interval"
                      align="start"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className={styles.section}>
            <p className={styles.sectionLabel}>Avoidance Settings</p>
            <div className={styles.formGrid}>
              <div>
                <div className={styles.fieldLabel}>SECA Area Avoidance (%)</div>
                <div className={styles.cardSelect}>
                  <CardSelect
                    options={PERCENT_OPTIONS}
                    value={secaAvoidance}
                    onChange={setSecaAvoidance}
                    placeholder="SECA Avoidance"
                    ariaLabel="SECA Area Avoidance"
                    align="start"
                  />
                </div>
              </div>
              <div>
                <div className={styles.fieldLabel}>ASL Compliance (%)</div>
                <div className={styles.cardSelect}>
                  <CardSelect
                    options={PERCENT_OPTIONS}
                    value={aslCompliance}
                    onChange={setAslCompliance}
                    placeholder="ASL Compliance"
                    ariaLabel="ASL Compliance"
                    align="start"
                  />
                </div>
              </div>
              <div>
                <div className={styles.fieldLabel}>Piracy Avoidance Settings</div>
                <div className={styles.cardSelect}>
                  <CardSelect
                    options={PIRACY_OPTIONS}
                    value={piracyZone}
                    onChange={setPiracyZone}
                    placeholder="Piracy Avoidance"
                    ariaLabel="Piracy Avoidance Settings"
                    align="start"
                  />
                </div>
              </div>
            </div>
          </div>

          <div className={styles.workRow}>
            <div className={styles.mapCard}>
              {loading ? (
                <div className={styles.mapLoading}>Fetching route…</div>
              ) : null}
              <div ref={mapRef} className={styles.map} />
            </div>

            <div className={styles.passageCard}>
              <div className={styles.passageHead}>
                <div className={styles.passageHeadRow}>
                  <span className={styles.passageTitle}>Passage Names</span>
                  <button
                    type="button"
                    className={styles.clearAll}
                    onClick={clearAllPassages}
                  >
                    Clear all
                  </button>
                </div>
                <div className={styles.passageSearch}>
                  <input
                    className={styles.passageSearchInput}
                    type="search"
                    placeholder="Search passages"
                    value={passageQuery}
                    onChange={(e) => setPassageQuery(e.target.value)}
                    aria-label="Search passages"
                  />
                </div>
              </div>
              <ul className={styles.passageList}>
                {passageGroups.length === 0 ? (
                  <li className={styles.passageEmpty}>No passages match</li>
                ) : (
                  passageGroups.map(([region, passages]) => (
                    <React.Fragment key={region}>
                      <li className={styles.passageGroup}>{region}</li>
                      {passages.map((p) => (
                        <li key={p.id}>
                          <label className={styles.passageItem}>
                            <input
                              type="checkbox"
                              checked={allowedPassages.includes(p.id)}
                              onChange={() => togglePassage(p.id)}
                            />
                            <span>{p.label}</span>
                          </label>
                        </li>
                      ))}
                    </React.Fragment>
                  ))
                )}
              </ul>
            </div>
          </div>

          {error ? <div className={styles.error}>{error}</div> : null}
        </div>

        <div className={styles.resultsRow}>
          <div className={`${styles.statCard} ${styles.statCardPrimary}`}>
            <div className={styles.statLabel}>Total Distance</div>
            <div className={styles.statValue}>
              {result ? formatDistance(result.totalDistance) || '0.000' : '0.000'}
            </div>
          </div>
          <div className={`${styles.statCard} ${styles.statCardSecondary}`}>
            <div className={styles.statLabel}>Total SECA Distance</div>
            <div className={styles.statValue}>
              {result ? formatDistance(result.secaDistance) || '0.000' : '0.000'}
            </div>
          </div>
        </div>

        <div className={styles.footer}>
          <div className={styles.footerActions}>
            <Button
              type="button"
              variant="back"
              className={styles.calcBtn}
              label={loading ? 'Calculating…' : 'Calculate'}
              onClick={handleGetDistance}
              disabled={loading}
            />
            <Button
              type="button"
              variant="primary"
              label="Confirm Route"
              onClick={handleConfirm}
              disabled={!result || loading}
            />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
