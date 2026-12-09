import React from 'react';
import { Toggle } from '@bainbridge/shared-ui';
import styles from './OpsVcLaytimePage.module.css';

export default function LaytimeCountToggle({ counting, disabled, onToggle }) {
  return (
    <div className={styles.ltToggleWrap}>
      <span className={counting ? styles.ltToggleActiveLabel : styles.ltToggleLbl} aria-hidden>C</span>
      <Toggle
        checked={counting}
        onChange={(event) => onToggle(event.target.checked)}
        disabled={disabled}
        aria-label="Count toward laytime"
        className={styles.ltCountSwitch}
      />
      <span className={counting ? styles.ltToggleLbl : styles.ltToggleActiveLabel} aria-hidden>NC</span>
    </div>
  );
}
