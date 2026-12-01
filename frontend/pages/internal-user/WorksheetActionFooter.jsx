import React, { useLayoutEffect, useRef, useState } from 'react';
import styles from './WorksheetActionFooter.module.css';

export default function WorksheetActionFooter({ children, className = '', compactWhileScrolling = true }) {
  const dockRef = useRef(null);
  const [atBottom, setAtBottom] = useState(false);

  useLayoutEffect(() => {
    if (!compactWhileScrolling) return undefined;
    const dock = dockRef.current;
    const scroller = dock.closest('main');
    if (!scroller) return undefined;

    const update = () => {
      setAtBottom(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1);
    };

    update();
    scroller.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    observer.observe(dock.parentElement);
    return () => {
      scroller.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [compactWhileScrolling]);

  const compact = compactWhileScrolling && !atBottom;
  return (
    <div ref={dockRef} className={`${styles.dock} ${styles.worksheetDock} ${compact ? styles.compact : ''} ${className}`}>
      <div className={styles.bar}>
        <div className={`${styles.actions} ${styles.worksheetActions}`}>{children}</div>
      </div>
    </div>
  );
}
