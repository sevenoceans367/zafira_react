import React from 'react';
import { useThemeMode } from '../../theme/themeMode.js';
import styles from './ThemeToggle.module.css';

// Five-point star centred on (cx, cy) with outer radius r, as SVG polygon points.
function starPoints(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 === 0 ? r : r * 0.45;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

const STAR_A = starPoints(10, 8, 2.6);
const STAR_B = starPoints(17.5, 18.5, 2);

export default function ThemeToggle({ className = '' }) {
  const [mode, setMode] = useThemeMode();
  const dark = mode === 'dark';
  return (
    <button
      type="button"
      role="switch"
      data-theme-toggle
      aria-checked={dark}
      aria-label="Dark mode"
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={[styles.toggle, dark ? styles.dark : '', className].filter(Boolean).join(' ')}
      onClick={() => setMode(dark ? 'light' : 'dark')}
    >
      <svg className={styles.sky} viewBox="0 0 50 28" aria-hidden="true">
        <g className={styles.day}>
          <circle cx="40.5" cy="9" r="3.2" />
          <circle cx="34" cy="14.5" r="1.3" />
        </g>
        <g className={styles.night}>
          <polygon points={STAR_A} />
          <polygon points={STAR_B} />
          <circle cx="6.5" cy="18" r="0.9" />
          <circle cx="15.5" cy="10.5" r="0.75" />
          <circle cx="21.5" cy="7" r="0.7" />
        </g>
      </svg>
      <span className={styles.knob} aria-hidden="true" />
    </button>
  );
}
