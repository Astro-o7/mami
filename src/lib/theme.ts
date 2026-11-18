// Daylight theme: dark text on light surfaces stays readable in sun and snow glare, where a
// dark screen turns into a mirror. 'auto' uses it during ski hours and goes dark after.
import { store, type Settings } from './store';

export type Theme = 'light' | 'dark';

export function resolveTheme(setting: Settings['theme'] = 'auto', now = new Date()): Theme {
  if (setting !== 'auto') return setting;
  const h = now.getHours();
  return h >= 8 && h < 17 ? 'light' : 'dark';
}

function apply() {
  const theme = resolveTheme(store.get().settings.theme);
  const root = document.documentElement;
  if (root.dataset.theme === theme) return;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#F3F5F8' : '#0B1324');
}

/** Applies the theme now, on every settings change and once a minute (for 'auto'). */
export function startTheme() {
  apply();
  store.subscribe(apply);
  // no need to wake up for it in a pocket: it's applied again when the app comes back
  setInterval(() => document.visibilityState === 'visible' && apply(), 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && apply());
}
