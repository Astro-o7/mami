import { ls } from './safeStorage';
import type { IconName } from '../components/icons';
import { useSyncExternalStore } from 'react';
import type { Backend, LiftStatus, LiveLocation, Meetup, Member, MemberStats, Photo, Vote, SnowReport } from './backend/types';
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
  /** jump detection with the motion sensors (just for fun) */
  airtime: boolean;
  /** km/h, top speeds and race times; unset = decided by age (off above 25) */
  showSpeed?: boolean;
  /** 'auto' = daylight theme on the slopes (08:00–17:00), dark otherwise */
  theme: 'auto' | 'light' | 'dark';
  /** lifts you get a ping about (closed, stopped, long queue); unset = the four chairlifts */
  liftAlerts?: string[];
  /** last ride per lift ("HH:MM"); unset = 16:00, the area's closing time */
  lastRides?: Record<string, string>;
  /** minutes before the last ride to warn; 0 = off */
  lastRideWarn?: number;
  /** the hardest piste the route planner may use; unset = all of them */
  routeMax?: RouteMax;
  /** crew members you keep an eye on: first in the list, and the map can show only them */
  favs?: string[];
  /** jumps measured all day by the background detector (Android app); unset = on */
  jumps?: boolean;
  /** turn analysis (phone apps); unset = on */
  turns?: boolean;
  /** remind me at the Speeltuin to measure the real kicker (default off) */
  kickerReminder?: boolean;
  /** after each run, on the lift: a few spoken words about it */
  voiceCoach?: boolean;
  /** the less used features, each with its own switch in Settings → Extra (off unless switched on) */
  extra?: Partial<Record<Extra, boolean>>;
  /** the old single switch for all of them: still honoured until a feature gets its own answer */
  extras?: boolean;
  /** crew members to keep an eye on (far away, phone quiet) */
  watch?: string[];
  /** a hard knock while skiing, then staying down: ask, then SOS (phone apps); unset = on */
  fallDetection?: boolean;
  /** ask about battery saver at the start and end of the ski day (default on) */
  saverReminder?: boolean;
  /** 3D map detail: eco (battery), balanced, high (riding chairs, snowy trees) */
  graphics?: 'eco' | 'balanced' | 'high';
}

export type { DayJump as Jump } from './jumps';
import type { RouteMax } from './route';
import type { DayJump } from './jumps';
import type { DayTurn } from './turns';
import type { VoiceMsg } from './backend/types';


export interface Toast {
  id: number;
  icon: IconName;
  tone?: 'bad' | 'gold';
  title: string;
  body?: string;
  /** one button in the toast, e.g. undo */
  action?: { label: string; run: () => void };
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
  /** standing still for a while: the GPS only wakes up after you move (saves the battery) */
  gpsStill?: boolean;
  /** the background jump detector is running */
  jumpsLive?: boolean;
  /** a fall was detected: the countdown to the SOS runs until `until` */
  fall?: { t: number; until: number };
  /** on the Speeltuin right now (jump detection on) */
  onPark?: boolean;
  /** pocket mode (web): screen black and kept on, sharing your position */
  pocket?: boolean;
  /** test mode: the location test at home (no ski day recorded) */
  locTest?: import('./testmode').LocTest;
  /** pocket mode for the location test */
  pocketTest?: boolean;
  /** asks the app to switch to a tab (from a page that isn't the tab bar) */
  goTab?: 'ski' | 'map' | 'ranks' | 'crew' | 'me';
  /** a meetup to open on the map (from its card in Crew) */
  mapMeet?: string;
  /** achievements just unlocked, to celebrate one by one */
  celebrate?: string[];
  /** asking to switch battery saver off (day start) or back on (day end) */
  saverAsk?: 'off' | 'on';
  activity: Activity;
  todayKey: string;
  todayPoints: TrackPoint[];
  days: Record<string, DaySummary>;
  locations: LiveLocation[];
  stats: MemberStats[];
  meetups: Meetup[];
  liftStatus: LiftStatus[];
  /** how the pistes are today, from the crew */
  snow: SnowReport[];
  /** an admin looking at the app the way parents see it (this session only) */
  previewParent?: boolean;
  settings: Settings;
  flags: Record<string, number>;
  unlocked: Record<string, number>; // achievement id → unlocked at
  toasts: Toast[];
  votes: Vote[];
  photos: Photo[];
  /** jumps per day */
  air: Record<string, DayJump[]>;
  /** walkie-talkie messages of the last hours, newest first */
  voice?: VoiceMsg[];
  /** ski turns per day (phone apps) */
  turns: Record<string, DayTurn[]>;
  /** full-screen story pages */
  /** bumped when your duels change here (they live in localStorage) */
  duelTick?: number;
  overlay?: { kind: 'recap'; date: string } | { kind: 'wrapped' } | { kind: 'replay'; date: string } | { kind: 'settings' } | { kind: 'park' } | { kind: 'evening'; date: string } | { kind: 'jumps' } | { kind: 'compare'; uid: string } | { kind: 'test' };
  /** photo open in the full-screen viewer (on top of any page) */
  viewPhoto?: string;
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
  liftStatus: [],
  snow: [],
  stats: [],
  meetups: [],
  settings: loadJSON<Settings>(SETTINGS_KEY, { lang: navigator.language?.toLowerCase().startsWith('en') ? 'en' : 'nl', mapStyle: 'mami', shareLocation: true, autoTrack: true, autoStop: '16:15', keepAwake: false, notifications: false, airtime: false, theme: 'auto' }),
  flags: loadJSON<Record<string, number>>('mami.flags', {}),
  unlocked: loadJSON<Record<string, number>>('mami.unlocked', {}),
  toasts: [],
  votes: [],
  photos: [],
  air: loadJSON<Record<string, DayJump[]>>('mami.air', {}),
  turns: {} // from IndexedDB at boot: a day can hold thousands, too many for localStorage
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
    if (p.air) ls.set('mami.air', JSON.stringify(state.air));
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  }
};

export const SPEED_AGE = 25;

/** Speed features are off by default for anyone over 25; the setting overrides either way. */
/**
 * The sporty bits (speed, race times, jumps) as this person has them set: off by default above
 * 25. This is what gets published.
 */
export type Extra = 'photos' | 'snow' | 'vote' | 'watch' | 'buddies';

/** Is this less used feature switched on? (Its own switch, or else the old one-for-all switch.) */
export function extraOn(s: State, k: Extra): boolean {
  return s.settings.extra?.[k] ?? !!s.settings.extras;
}

export function ownSpeedOn(s: State = state): boolean {
  if (s.settings.showSpeed != null) return s.settings.showSpeed;
  const y = s.me?.birthYear;
  return !(y && new Date().getFullYear() - y > SPEED_AGE);
}

/** What the screens show: the same, except while an admin previews the parent view. */
export function speedOn(s: State = state): boolean {
  return !s.previewParent && ownSpeedOn(s);
}

/** Admins (a flag on the member document; everyone in the demo) can preview the parent view. */
export const isAdmin = (s: State = state) => !!s.me?.admin || s.backend?.mode === 'demo';

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(state));
}

let toastId = 0;
export function toast(icon: IconName, title: string, body?: string, ms = 4500, tone?: Toast['tone']) {
  const t: Toast = { id: ++toastId, icon, title, body, tone };
  store.set((s) => ({ toasts: [...s.toasts, t] }));
  setTimeout(() => store.set((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })), ms);
}

/**
 * Undo instead of "are you sure": the change shows at once, the toast offers to take it back,
 * and only when the toast runs out (or the app goes away) is it made for real.
 */
export function undoable(o: { icon: IconName; title: string; body?: string; undoLabel: string; failBody: string; apply: () => void; revert: () => void; commit: () => void | Promise<unknown>; ms?: number }) {
  const ms = o.ms ?? 6000;
  let settled = false;
  const id = ++toastId;
  const commit = () => {
    if (settled) return;
    settled = true;
    globalThis.removeEventListener?.('pagehide', commit);
    void Promise.resolve(o.commit()).catch(() => {
      o.revert();
      toast('alert', o.title, o.failBody, 4500, 'bad');
    });
  };
  const undo = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    globalThis.removeEventListener?.('pagehide', commit);
    o.revert();
    dismissToast(id);
  };
  o.apply();
  globalThis.addEventListener?.('pagehide', commit);
  const timer = setTimeout(commit, ms);
  store.set((s) => ({ toasts: [...s.toasts, { id, icon: o.icon, title: o.title, body: o.body, action: { label: o.undoLabel, run: undo } }] }));
  setTimeout(() => store.set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), ms);
  return undo;
}

export function dismissToast(id: number) {
  store.set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }));
}

export function bumpFlag(name: string) {
  store.set((s) => ({ flags: { ...s.flags, [name]: (s.flags[name] ?? 0) + 1 } }));
}
