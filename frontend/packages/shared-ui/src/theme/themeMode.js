import { useSyncExternalStore } from 'react';

// Light or dark, saved per browser. public/theme-init.js applies the saved mode
// before the first paint; this module keeps <html> and React in step after that.
export const THEME_STORAGE_KEY = 'zafira-theme';

const listeners = new Set();

function readStored() {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function applyToDocument(mode) {
  const root = document.documentElement;
  if (mode === 'dark') {
    root.setAttribute('data-theme', 'dark');
    root.setAttribute('data-bs-theme', 'dark');
  } else {
    root.removeAttribute('data-theme');
    root.removeAttribute('data-bs-theme');
  }
}

let current = typeof document === 'undefined' ? 'light' : readStored();

function commit(mode) {
  current = mode;
  const root = document.documentElement;
  // Switch every colour at once instead of letting hover transitions fade some of them.
  root.classList.add('theme-switching');
  applyToDocument(mode);
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  listeners.forEach((listener) => listener());
}

if (typeof window !== 'undefined') {
  applyToDocument(current);
  // Another tab changed the theme.
  window.addEventListener('storage', (event) => {
    if (event.key === THEME_STORAGE_KEY) commit(readStored());
  });
}

export function getThemeMode() {
  return current;
}

export function setThemeMode(mode) {
  const next = mode === 'dark' ? 'dark' : 'light';
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Private mode: the switch still applies to this page.
  }
  if (next !== current) commit(next);
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useThemeMode() {
  const mode = useSyncExternalStore(subscribe, getThemeMode, () => 'light');
  return [mode, setThemeMode];
}
