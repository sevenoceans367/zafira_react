import React from 'react';
import styles from './MapFrame.module.css';

export const mapFrameStyles = styles;

/** Class names for a map page root: fills the page and stays visible in full screen. */
export const MAP_PAGE_CLASS = `${styles.page} zafira-map-page`;

/** Class for the map's own box (the element holding the map, toolbar, key and card). */
export const MAP_FRAME_CLASS = styles.frame;

const ENTER_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
);

const EXIT_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
  </svg>
);

/**
 * Top-right map toolbar with the full screen button last. `children` are extra controls; pages pass
 * their page-title controls here while in full screen, because the title row is hidden then.
 */
export function MapToolbar({ fullscreen, onToggleFullscreen, children = null }) {
  return (
    <div className={`${styles.toolbar}${children ? ` ${styles.toolbarWide}` : ''}`}>
      {children}
      <button
        type="button"
        className={`${styles.fullscreenBtn}${fullscreen ? ` ${styles.fullscreenBtnOn}` : ''}`}
        onClick={onToggleFullscreen}
        aria-pressed={fullscreen}
        title={fullscreen ? 'Exit full screen (Esc)' : 'Full screen'}
      >
        {fullscreen ? EXIT_ICON : ENTER_ICON}
        <span className={styles.fullscreenLabel}>{fullscreen ? 'Exit full screen' : 'Full screen'}</span>
      </button>
    </div>
  );
}

/** Vessel card docked at the top right of the map (phones: along the bottom). */
export function VesselCard({ title, badge = null, subtitle = '', onClose, children }) {
  return (
    <section
      className={styles.card}
      aria-label={`${title} summary`}
      onClick={(event) => event.stopPropagation()}
    >
      <div className={styles.cardHead}>
        <div className={styles.cardTitleBlock}>
          <div className={styles.cardTitleRow}>
            <h3 className={styles.cardTitle}>{title}</h3>
            {badge}
          </div>
          {subtitle ? <p className={styles.cardSubtitle}>{subtitle}</p> : null}
        </div>
        <button type="button" className={styles.cardClose} onClick={onClose} aria-label="Close vessel card">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {children}
    </section>
  );
}

/** "Current leg" block: ring for the start port, square for the end port, as on the map. */
export function CardLeg({ from, to, label = 'Current leg' }) {
  if (!from && !to) return null;
  return (
    <div className={styles.cardSection}>
      <p className={styles.cardLabel}>{label}</p>
      <ul className={styles.legRows}>
        {from ? (
          <li className={styles.legRow}>
            <span className={`${styles.legMark} ${styles.legMarkStart}`} aria-hidden="true" />
            <span className={styles.legKey}>From</span>
            <span className={styles.legPort}>{from}</span>
          </li>
        ) : null}
        {to ? (
          <li className={styles.legRow}>
            <span className={`${styles.legMark} ${styles.legMarkEnd}`} aria-hidden="true" />
            <span className={styles.legKey}>To</span>
            <span className={styles.legPort}>{to}</span>
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/** Label / value rows. `rows` is [[label, value], ...]; empty values are skipped. */
export function CardFacts({ rows }) {
  const shown = (rows || []).filter(([, value]) => value != null && value !== '');
  if (!shown.length) return null;
  return (
    <dl className={`${styles.facts} ${styles.cardSection}`}>
      {shown.map(([label, value]) => (
        <div key={label} className={styles.fact}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CardAction({ children, onClick }) {
  return (
    <button type="button" className={styles.cardAction} onClick={onClick}>
      {children}
    </button>
  );
}
