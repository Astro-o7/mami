import { ls } from './safeStorage';
import type { IconName } from '../components/icons';
import { useSyncExternalStore } from 'react';
import type { Backend, LiveLocation, Meetup, Member, MemberStats } from './backend/types';
import type { Activity, DaySummary, TrackPoint } from './tracker/types';

export type MapStyle = 'mami' | 'snow' | 'topo' | 'satellite';

export interface Settings {
  lang: 'nl' | 'en';
  mapStyle: MapStyle;
  shareLocation: boolean;
  autoTrack: boolean;
  autoStop: string; // "HH:MM" or ""
  keepAwake: boolean;
  notifications: boolean;
}

export interface Toast {
  id: number;
  icon: IconName;
  tone?: 'bad' | 'gold';
  title: string;
  body?: string;
}

export interface State {
  backend: Backend | null;
  authChecked: boolean;
  me: Member | null;
  tracking: boolean;
  demo?: boolean;
  /** auto mode, waiting for the first lift ride before recording */
  standby?: boolean;
  trackingSince?: number;
  live?: TrackPoint;
  gpsError?: string;
  activity: Activity;
  todayKey: string;
  todayPoints: TrackPoint[];
  days: Record<string, DaySummary>;
  locations: LiveLocation[];
  stats: MemberStats[];
  meetups: Meetup[];
  settings: Settings;
  flags: Record<string, number>;
  unlocked: Record<string, number>; // achievement id → unlocked at
  toasts: Toast[];
  /** full-screen story pages */
  overlay?: { kind: 'recap'; date: string } | { kind: 'wrapped' };
}

const SETTINGS_KEY = 'mami.settings';
function loadJSON<T>(key: string, fallback: T): T {
  try {
    const v = ls.get(key);
    return v ? { ...fallback, ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}

export const dateKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

let state: State = {
  backend: null,
  authChecked: false,
  me: null,
  tracking: false,
  activity: 'idle',
  todayKey: dateKey(),
  todayPoints: [],
  days: {},
  locations: [],
  stats: [],
  meetups: [],
  settings: loadJSON<Settings>(SETTINGS_KEY, { lang: navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'nl', mapStyle: 'mami', shareLocation: true, autoTrack: true, autoStop: '16:15', keepAwake: false, notifications: false }),
  flags: loadJSON<Record<string, number>>('mami.flags', {}),
  unlocked: loadJSON<Record<string, number>>('mami.unlocked', {}),
  toasts: []
};

const listeners = new Set<() => void>();

export const store = {
  get: () => state,
  set(patch: Partial<State> | ((s: State) => Partial<State>)) {
    const p = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...p };
    if (p.settings) ls.set(SETTINGS_KEY, JSON.stringify(state.settings));
    if (p.flags) ls.set('mami.flags', JSON.stringify(state.flags));
    if (p.unlocked) ls.set('mami.unlocked', JSON.stringify(state.unlocked));
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  }
};

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(state));
}

let toastId = 0;
export function toast(icon: IconName, title: string, body?: string, ms = 4500, tone?: Toast['tone']) {
  const t: Toast = { id: ++toastId, icon, title, body, tone };
  store.set((s) => ({ toasts: [...s.toasts, t] }));
  setTimeout(() => store.set((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })), ms);
}

export function bumpFlag(name: string) {
  store.set((s) => ({ flags: { ...s.flags, [name]: (s.flags[name] ?? 0) + 1 } }));
}
