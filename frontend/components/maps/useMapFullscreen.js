import { useCallback, useEffect, useState } from 'react';

/** Body class that hides the page title row, so the map grows up to the top bar. */
export const MAP_FULLSCREEN_CLASS = 'zafira-map-fullscreen';

/**
 * Full screen for a map page, inside the app: the map grows over the page title row up to the top
 * bar, while the top bar and the sidebar stay usable. It is not the browser's full screen.
 * Esc leaves it unless a dialog is open (Esc then belongs to the dialog). Leaving the page ends it.
 */
export function useMapFullscreen(mapRef) {
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle(MAP_FULLSCREEN_CLASS, fullscreen);
    // The map box changes size with the page title row; Leaflet must re-measure it.
    const frame = requestAnimationFrame(() => mapRef.current?.invalidateSize());
    if (!fullscreen) return () => cancelAnimationFrame(frame);

    const onKeyDown = (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      setFullscreen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      document.body.classList.remove(MAP_FULLSCREEN_CLASS);
    };
  }, [fullscreen, mapRef]);

  const toggleFullscreen = useCallback(() => setFullscreen((on) => !on), []);
  return { fullscreen, toggleFullscreen };
}

/**
 * Re-measures a Leaflet map whenever its box changes size (sidebar opened or closed, full screen,
 * window resize). Leaflet alone only notices window resizes. Returns a function that stops it.
 */
export function observeMapSize(map) {
  const container = map?.getContainer?.();
  if (!container || typeof ResizeObserver === 'undefined') return () => {};
  let frame = 0;
  const observer = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => map.invalidateSize({ pan: false }));
  });
  observer.observe(container);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
  };
}
