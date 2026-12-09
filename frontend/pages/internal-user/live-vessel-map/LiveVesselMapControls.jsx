import React from 'react';
import { MAP_THEMES } from '../../../components/maps/mapThemes.js';
import styles from './LiveVesselMapPage.module.css';

const STYLE_ENTRIES = Object.values(MAP_THEMES);

export default function LiveVesselMapControls({
  mapStyle,
  onMapStyleChange,
}) {
  return (
    <div className={styles.mapStyleBar}>
      <span className={styles.mapStyleLabel}>Map Style</span>
      <div className={styles.segToggle} role="group" aria-label="Map style">
        {STYLE_ENTRIES.map((style) => (
          <button
            key={style.id}
            type="button"
            className={`${styles.segBtn}${mapStyle === style.id ? ` ${styles.segBtnActive}` : ''}`}
            onClick={() => onMapStyleChange(style.id)}
            aria-pressed={mapStyle === style.id}
          >
            {style.label}
          </button>
        ))}
      </div>
    </div>
  );
}
