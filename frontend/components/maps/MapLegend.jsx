import React, { useEffect, useRef, useState } from 'react';
import { mapTheme } from './mapThemes.js';
import { DART_D, vesselLegendRows } from './vesselMarkers.js';
import styles from './MapLegend.module.css';

const SHORT_TEXT = {
  underway: 'Underway',
  stopped: 'Moored / at anchor',
  unknown: 'No heading',
};

function legendRows(themeId, { fleetNote, routes }) {
  const marks = mapTheme(themeId).marks;
  const rows = vesselLegendRows(themeId).map((row) => ({
    key: row.key,
    swatch: <span className={styles.swatch} dangerouslySetInnerHTML={{ __html: row.svg }} />,
    text: row.text,
    short: SHORT_TEXT[row.key] || row.text,
  }));
  if (fleetNote) {
    rows.push({
      key: 'fleet',
      swatch: (
        <svg className={styles.swatch} width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          {/* Same proportions as the map: 20px disc, 20px arrow box. */}
          <circle cx="10" cy="10" r="9" fill={marks.glass} stroke={marks.ink} strokeOpacity="0.4" />
          <path d={DART_D} transform="translate(10 10) scale(0.75) translate(-12 -12)" fill={marks.underway} />
        </svg>
      ),
      text: 'Our fleet: larger, on a disc, with its name',
      short: 'Our fleet',
    });
  }
  if (routes) {
    rows.push(
      {
        key: 'sailed',
        swatch: (
          <svg className={styles.swatch} width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
            <line x1="1" y1="5" x2="21" y2="5" stroke={marks.leg} strokeWidth="3" strokeLinecap="round" />
          </svg>
        ),
        text: 'Sailed',
        short: 'Sailed',
      },
      {
        key: 'to-sail',
        swatch: (
          <svg className={styles.swatch} width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
            <line x1="0" y1="5" x2="22" y2="5" stroke={marks.leg} strokeWidth="3" strokeDasharray="5 4" />
          </svg>
        ),
        text: 'Still to sail',
        short: 'To sail',
      },
      {
        key: 'ports',
        swatch: (
          <svg className={styles.swatch} width="26" height="12" viewBox="0 0 26 12" aria-hidden="true">
            <circle cx="6" cy="6" r="4.5" fill={marks.surface} stroke={marks.leg} strokeWidth="2.5" />
            <rect x="15" y="1.5" width="9" height="9" rx="1.5" fill={marks.leg} />
          </svg>
        ),
        text: 'Start port, end port',
        short: 'Start / end port',
      },
    );
  }
  return rows;
}

const KEY_ICON = (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d="M8 1.8 11.6 13 8 10.6 4.4 13Z" fill="currentColor" />
  </svg>
);

const INFO_ICON = (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <path d="M8 7.2v4.2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <circle cx="8" cy="4.9" r="1" fill="currentColor" />
  </svg>
);

/**
 * Key for the vessel glyphs and, when `routes` is set, the route line styles.
 *
 * variant:
 * - 'chip' (default): a small "Key" button at the bottom left; the key opens on hover, focus or click.
 * - 'strip': the whole key on one slim line along the bottom left.
 * - 'info': an "i" button above the zoom controls; the key opens on hover, focus or click.
 */
export default function MapLegend({ themeId = 'light', fleetNote = false, routes = false, variant = 'chip' }) {
  const rows = legendRows(themeId, { fleetNote, routes });
  const dark = themeId === 'dark' ? ` ${styles.dark}` : '';
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef(null);
  const open = hovered || pinned;

  useEffect(() => {
    if (!pinned) return undefined;
    const onPointerDown = (event) => {
      if (!rootRef.current?.contains(event.target)) setPinned(false);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setPinned(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pinned]);

  if (variant === 'strip') {
    return (
      <div className={`${styles.strip}${dark}`} role="note" aria-label="Map key">
        {rows.map((row) => (
          <span key={row.key} className={styles.stripItem} title={row.text}>
            {row.swatch}
            {row.short}
          </span>
        ))}
      </div>
    );
  }

  const panelId = `map-key-${variant}`;
  return (
    <div
      ref={rootRef}
      className={`${variant === 'info' ? styles.infoRoot : styles.chipRoot}${dark}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget)) setHovered(false);
      }}
    >
      {open ? (
        <div id={panelId} className={styles.panel} role="note" aria-label="Map key">
          {rows.map((row) => (
            <div key={row.key} className={styles.row}>
              {row.swatch}
              {row.text}
            </div>
          ))}
        </div>
      ) : null}
      <button
        type="button"
        className={variant === 'info' ? styles.infoBtn : styles.chipBtn}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={variant === 'info' ? 'Map key' : undefined}
        title={variant === 'info' ? 'Map key' : undefined}
        onClick={() => setPinned((on) => !on)}
      >
        {variant === 'info' ? INFO_ICON : (
          <>
            {KEY_ICON}
            Key
          </>
        )}
      </button>
    </div>
  );
}
