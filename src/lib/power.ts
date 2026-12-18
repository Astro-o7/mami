// What a phone needs to keep measuring in a pocket: location allowed (precisely), and on
// Android no battery optimisation for Mami. The checks only report what can really be known.
import type { Turn } from './turns';
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { RawFix } from './tracker/types';

export const isNative = () => Capacitor.isNativePlatform();
export const isAndroidApp = () => Capacitor.getPlatform() === 'android';
export const isIosApp = () => Capacitor.getPlatform() === 'ios';
/**
 * The phone apps have Mami's own native side (MamiPower: the GPS journal, the jump detector,
 * battery, notifications): Android in Java, iOS in Swift, the same methods on both.
 */
export const hasNativePower = () => isAndroidApp() || isIosApp();

type NativeFix = [number, number, number, number | null, number | null, number | null, number | null, (number | null)?];
const Power = registerPlugin<{
  status(): Promise<{ exempt: boolean; saver: boolean; notifications: boolean; location?: boolean; precise?: boolean; always?: boolean; level?: number; charging?: boolean }>;
  request(): Promise<void>;
  /** iOS: asks for location (While Using first, then Always); false when only Settings can change it */
  requestLocation(): Promise<{ asked: boolean }>;
  /** iOS: the phone's last known position (no GPS); a coarse one-shot when there is none */
  lastLocation(): Promise<{ lat?: number; lng?: number; t?: number }>;
  saverSettings(): Promise<void>;
  drain(): Promise<{ fixes: NativeFix[]; stopAt: number }>;
  track(o: { title: string; text: string; stop: string; since: number }): Promise<void>;
  untrack(): Promise<void>;
  requestNotifications(): Promise<{ granted: boolean }>;
  notifyUser(o: { id: string; title: string; body: string }): Promise<void>;
  addListener(event: 'stop', cb: () => void): Promise<{ remove(): Promise<void> }>;
  startJumps(): Promise<{ ok: boolean }>;
  stopJumps(): Promise<void>;
  drainJumps(o?: { flush?: boolean }): Promise<{ jumps: [number, number][]; running: boolean }>;
  startTurns(): Promise<{ ok: boolean }>;
  speak(o: { text: string; lang: string }): Promise<void>;
  stopTurns(): Promise<void>;
  drainTurns(o?: { flush?: boolean }): Promise<{ turns: number[][]; impacts?: number[][]; running: boolean }>;
  drainBattery(): Promise<{ samples: [number, number, number][] }>;
  saverNudge(o: { title: string; text: string; button: string; channel: string }): Promise<void>;
  cancelSaverNudge(): Promise<void>;
}>('MamiPower');
const BG = registerPlugin<{ openSettings(): Promise<void> }>('BackgroundGeolocation');

export type Check = 'ok' | 'todo' | 'unknown';

/** Is Mami exempt from battery optimisation, and is the phone's battery saver on? Android app only. */
export async function batteryStatus(): Promise<{ exempt: Check; saver: Check; notifications: Check }> {
  if (!hasNativePower()) return { exempt: 'unknown', saver: 'unknown', notifications: 'unknown' };
  try {
    const s = await Power.status();
    return { exempt: s.exempt ? 'ok' : 'todo', saver: s.saver ? 'todo' : 'ok', notifications: s.notifications ? 'ok' : 'todo' };
  } catch {
    return { exempt: 'unknown', saver: 'unknown', notifications: 'unknown' };
  }
}

/** Opens Android's own question "let Mami run in the background". */
export const askBatteryExemption = () => Power.request().catch(() => {});
/** iOS app: ask for location in the app itself; false when iOS won't ask (again) and only Settings can. */
export const askLocationIos = () => Power.requestLocation().then((r) => r.asked).catch(() => false);
/** iOS app: where the phone roughly is, without switching the GPS on (null: no idea). */
export const lastLocationIos = () =>
  Power.lastLocation()
    .then((r) => (r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng, t: r.t ?? Date.now() } : null))
    .catch(() => null);
/** Phone app: is location allowed at all (while using is enough for a rough position)? */
export const nativeLocationAllowed = () => Power.status().then((s) => !!s.location).catch(() => false);
export const openBatterySaver = () => Power.saverSettings().catch(() => {});
/** A notification whose tap opens the battery saver switch (Android app only). */
export const saverNudge = (o: { title: string; text: string; button: string; channel: string }) => (hasNativePower() ? Power.saverNudge(o).catch(() => {}) : Promise.resolve());
export const cancelSaverNudge = () => (hasNativePower() ? Power.cancelSaverNudge().catch(() => {}) : Promise.resolve());
/** The app's page in the phone settings (location: always, precise). */
export const openAppSettings = () => BG.openSettings().catch(() => {});

/** What is still missing for location in a pocket ('always' or 'precise'), when Android says so. */
export type LocationGap = 'none' | 'always' | 'precise' | 'both';

/**
 * Location permission. In the Android app the WebView's own permission query knows nothing about
 * the app's Android permission (it says "prompt" forever), so ask Android: allowed all the time,
 * and precise. Elsewhere, as far as the browser will say.
 */
export async function locationStatus(): Promise<{ state: Check; gap?: LocationGap }> {
  if (hasNativePower()) {
    try {
      const s = await Power.status();
      if (s.always !== undefined) {
        const gap: LocationGap = !s.always && !s.precise ? 'both' : !s.always ? 'always' : !s.precise ? 'precise' : 'none';
        return { state: gap === 'none' ? 'ok' : 'todo', gap };
      }
    } catch {
      /* an older app without the check: fall through */
    }
  }
  try {
    const p = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (!p) return { state: 'unknown' };
    return { state: p.state === 'granted' ? 'ok' : p.state === 'denied' ? 'todo' : 'unknown' };
  } catch {
    return { state: 'unknown' };
  }
}

// ---- the recording journal and notification (Android app) ----

/**
 * Every fix the phone's GPS gave since the last call, from the journal the native side keeps
 * even while the web view sleeps with the screen off, and when Stop was pressed in the
 * notification (0 = not).
 */
export async function drainFixes(): Promise<{ fixes: RawFix[]; stopAt: number }> {
  if (!hasNativePower()) return { fixes: [], stopAt: 0 };
  try {
    const r = await Power.drain();
    const fixes = (r.fixes ?? []).map(([t, lat, lng, acc, alt, speed, heading, sacc]) => ({ t, lat, lng, acc: acc ?? 50, alt, speed, heading, sacc }));
    return { fixes, stopAt: r.stopAt ?? 0 };
  } catch {
    return { fixes: [], stopAt: 0 };
  }
}

/** The ongoing notification: a running clock, a line of text and a Stop button. */
export const showOngoing = (o: { title: string; text: string; stop: string; since: number }) => (hasNativePower() ? Power.track(o).catch(() => {}) : Promise.resolve());
export const hideOngoing = () => (hasNativePower() ? Power.untrack().catch(() => {}) : Promise.resolve());
/** Android 13+ asks before an app may show notifications. */
/**
 * A notification while Mami isn't on screen: the phone's own in the apps (a web page inside an
 * app has no Notification API), the browser's on the web (only when allowed there).
 */
export async function showNotification(o: { id: string; title: string; body: string }): Promise<'app' | 'worker' | 'page' | 'blocked' | 'none'> {
  if (hasNativePower()) {
    try {
      await Power.notifyUser(o);
      return 'app';
    } catch {
      return 'none';
    }
  }
  if (!('Notification' in window)) return 'none';
  if (Notification.permission !== 'granted') return 'blocked';
  const opts = { body: o.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: o.id };
  // phones only show notifications through the service worker (new Notification() throws there)
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification(o.title, opts);
      return 'worker';
    }
  } catch {
    /* try the page's own below */
  }
  try {
    new Notification(o.title, opts);
    return 'page';
  } catch {
    return 'none';
  }
}

export const askNotifications = () => (hasNativePower() ? Power.requestNotifications().then((r) => r.granted).catch(() => false) : Promise.resolve(false));
export function onStopTap(cb: () => void) {
  if (hasNativePower()) void Power.addListener('stop', cb).catch(() => {});
}

// ---- all-day jumps (Android app): the accelerometer in the background, see JumpSensor.java ----

/** Starts the background jump detector; false where there is none (browser, iPhone, no sensor). */
export const startJumps = () => (hasNativePower() ? Power.startJumps().then((r) => r.ok).catch(() => false) : Promise.resolve(false));
export const stopJumps = () => (hasNativePower() ? Power.stopJumps().catch(() => {}) : Promise.resolve());
/** Jumps the background detector found since the last call: landing time and airtime. */
export async function drainJumps(o?: { flush?: boolean }): Promise<{ t: number; airMs: number }[]> {
  if (!hasNativePower()) return [];
  try {
    return ((await Power.drainJumps(o)).jumps ?? []).map(([t, airMs]) => ({ t, airMs }));
  } catch {
    return [];
  }
}

// ---- turns (phone apps): gyroscope + accelerometer while skiing, see TurnSensor.java / TurnDetector.swift ----

export const startTurns = () => (hasNativePower() ? Power.startTurns().then((r) => r.ok).catch(() => false) : Promise.resolve(false));
export const stopTurns = () => (hasNativePower() ? Power.stopTurns().catch(() => {}) : Promise.resolve());
/** Turns the detector found since the last call ([end, dir, ms, deg, lean, peak]), and hard knocks for the fall detector. */
export async function drainTurns(o?: { flush?: boolean }): Promise<{ turns: Turn[]; impacts: { t: number; g: number }[] }> {
  if (!hasNativePower()) return { turns: [], impacts: [] };
  try {
    const r = await Power.drainTurns(o);
    return {
      turns: (r.turns ?? []).map(([t, dir, ms, deg, lean, peak]) => ({ t, dir: dir < 0 ? -1 : 1, ms, deg, lean, peak })),
      impacts: (r.impacts ?? []).map(([t, g]) => ({ t, g }))
    };
  } catch {
    return { turns: [], impacts: [] };
  }
}

// ---- the voice coach ----

/** Says it out loud: the phone's own voice in the apps (also with the screen off), the browser's on the website. */
export async function speak(text: string, lang: 'nl' | 'en') {
  if (hasNativePower()) return Power.speak({ text, lang }).catch(() => {});
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === 'nl' ? 'nl-NL' : 'en-GB';
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {
    // no speech here
  }
}

// ---- battery level ----

/** The battery right now: percent and whether it is charging, or null when the phone won't say. */
export async function batteryNow(): Promise<{ level: number; charging: boolean } | null> {
  if (hasNativePower()) {
    try {
      const s = await Power.status();
      if (typeof s.level === 'number') return { level: s.level, charging: !!s.charging };
    } catch {
      /* fall through to the browser */
    }
  }
  try {
    const nav = navigator as unknown as { getBattery?: () => Promise<{ level: number; charging: boolean }> };
    const b = await nav.getBattery?.();
    return b ? { level: Math.round(b.level * 100), charging: b.charging } : null;
  } catch {
    return null;
  }
}

/** Battery levels the Android app wrote while measuring with the screen off. */
export async function drainBattery(): Promise<[number, number, number][]> {
  if (!hasNativePower()) return [];
  try {
    return (await Power.drainBattery()).samples ?? [];
  } catch {
    return [];
  }
}

/** Battery changes in the browser while measuring (the Android app writes its own). */
export function watchBattery(cb: (b: { level: number; charging: boolean }) => void): () => void {
  const nav = navigator as unknown as { getBattery?: () => Promise<EventTarget & { level: number; charging: boolean }> };
  let off = () => {};
  let stopped = false;
  void nav
    .getBattery?.()
    .then((b) => {
      if (stopped) return;
      const on = () => cb({ level: Math.round(b.level * 100), charging: b.charging });
      b.addEventListener('levelchange', on);
      b.addEventListener('chargingchange', on);
      off = () => {
        b.removeEventListener('levelchange', on);
        b.removeEventListener('chargingchange', on);
      };
    })
    .catch(() => {});
  return () => {
    stopped = true;
    off();
  };
}
