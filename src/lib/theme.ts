import type { ThemeMode } from '../types';

/** Also read by the inline scripts in index.html and offline.html. Nothing saved means automatic. */
const THEME_STORAGE_KEY = 'colombo-ledger-theme';
const darkQuery = '(prefers-color-scheme: dark)';

let chosen: ThemeMode | undefined;

/** What was chosen on this device. */
export function readTheme(): ThemeMode {
  if (chosen) return chosen;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    chosen = saved === 'dark' || saved === 'light' ? saved : 'auto';
  } catch {
    chosen = 'auto';
  }
  return chosen;
}

export function saveTheme(mode: ThemeMode): void {
  // Kept here too, for when the browser doesn't allow storage.
  chosen = mode;
  try {
    if (mode === 'auto') window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors in private browsing.
  }
}

/** Whether the device itself is set to dark. */
export const deviceIsDark = () => window.matchMedia(darkQuery).matches;

export function onDeviceThemeChange(listener: () => void): () => void {
  const query = window.matchMedia(darkQuery);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
