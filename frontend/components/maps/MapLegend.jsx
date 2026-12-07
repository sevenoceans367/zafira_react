import React from 'react';
import { mapTheme } from './mapThemes.js';
import { vesselLegendRows } from './vesselMarkers.js';
import styles from './MapLegend.module.css';

/** Key for the vessel glyphs and, when `routes` is set, the route line styles. */
export default function MapLegend({ themeId = 'light', fleetNote = false, routes = false }) {
  const marks = mapTheme(themeId).marks;
  const rows = vesselLegendRows(themeId);
  return (
    <div
      className={`${styles.legend}${themeId === 'dark' ? ` ${styles.dark}` : ''}`}
      role="note"
      aria-label="Map key"
    >
      {rows.map((row) => (
        <div key={row.key} className={styles.row}>
          <span className={styles.swatch} dangerouslySetInnerHTML={{ __html: row.svg }} />
          {row.text}
        </div>
      ))}
      {fleetNote ? (
        <div className={`${styles.row} ${styles.muted}`}>Large, on a disc, with a name: our fleet</div>
      ) : null}
      {routes ? (
        <>
          <div className={styles.row}>
            <svg className={styles.swatch} width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
              <line x1="1" y1="5" x2="21" y2="5" stroke={marks.leg} strokeWidth="3" strokeLinecap="round" />
            </svg>
            Sailed
          </div>
          <div className={styles.row}>
            <svg className={styles.swatch} width="22" height="10" viewBox="0 0 22 10" aria-hidden="true">
              <line x1="0" y1="5" x2="22" y2="5" stroke={marks.leg} strokeWidth="3" strokeDasharray="5 4" />
            </svg>
            Still to sail
          </div>
          <div className={styles.row}>
            <svg className={styles.swatch} width="26" height="12" viewBox="0 0 26 12" aria-hidden="true">
              <circle cx="6" cy="6" r="4.5" fill={marks.surface} stroke={marks.leg} strokeWidth="2.5" />
              <rect x="15" y="1.5" width="9" height="9" rx="1.5" fill={marks.leg} />
            </svg>
            Start port, end port
          </div>
        </>
      ) : null}
    </div>
  );
}
