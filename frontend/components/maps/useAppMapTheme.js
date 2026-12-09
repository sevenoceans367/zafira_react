import { useThemeMode } from '@bainbridge/shared-ui';
import { MAP_THEME_IDS } from './mapThemes.js';

/** The map look that matches the app theme: Night ops in dark mode, Ocean first in light mode. */
export function useAppMapTheme() {
  const [mode] = useThemeMode();
  return mode === 'dark' ? MAP_THEME_IDS.dark : MAP_THEME_IDS.light;
}
