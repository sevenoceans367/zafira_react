import React, { useLayoutEffect, useRef, useState } from 'react';
import { countHiddenColumns } from './tableScrollCueCount.js';
import styles from './TableScrollCue.module.css';

/**
 * Horizontal-scroll wrapper for wide tables. While columns are cut off on the
 * right it shades the right edge and says how many columns are off screen, so
 * row actions in the last columns are not lost.
 */
export default function TableScrollCue({ className = '', children }) {
  const scrollerRef = useRef(null);
  const [hidden, setHidden] = useState(0);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    const update = () => {
      const box = scroller.getBoundingClientRect();
      const rights = [...scroller.querySelectorAll('thead th')].map((th) => th.getBoundingClientRect().right);
      setHidden(countHiddenColumns(rights, box.right));
    };
    update();
    scroller.addEventListener('scroll', update, { passive: true });
    if (typeof ResizeObserver === 'undefined') {
      return () => scroller.removeEventListener('scroll', update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    const table = scroller.querySelector('table');
    if (table) observer.observe(table);
    return () => {
      scroller.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, []);

  return (
    <div className={styles.root}>
      <div className={styles.frame}>
        <div ref={scrollerRef} className={[styles.scroller, className].filter(Boolean).join(' ')}>
          {children}
        </div>
        {hidden > 0 ? <div className={styles.shade} aria-hidden="true" /> : null}
      </div>
      {hidden > 0 ? (
        <div className={styles.hint}>
          Scroll right for {hidden} more column{hidden === 1 ? '' : 's'} →
        </div>
      ) : null}
    </div>
  );
}
