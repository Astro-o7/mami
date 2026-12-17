// Test mode: try Mami at home, far from the mountain. A location test with its own GPS feed that
// shares your position over the same live connection as on the slopes (but records no ski day),
// a battery test, and what the crew-check needs to know about this phone.
import { snapPoint } from './snap';
import { haversine } from './geo';
import { batteryNow, drainFixes, hasNativePower, isAndroidApp, isIosApp } from './power';
import { ls } from './safeStorage';
import { store } from './store';
import { startFixSource, type FixSource } from './tracker/source';
import { Recorder } from './tracker/recorder';
import { sustainedSpeed } from './tracker/analyze';
import type { RawFix, TrackPoint } from './tracker/types';

// the same rhythm as a real ski day (services.ts), so the test shows what the mountain will
export const SHARE_MIN_MS = 20_000;
export const SHARE_MAX_MS = 120_000;
export const SHARE_MOVE_M = 40;
/** the rules allow up to 60 m/s; a car on the motorway stays well below */
const MAX_SPEED = 60;
const KEEP_POINTS = 4000;

export interface TestFix {
  t: number;
  lat: number;
  lng: number;
  acc: number;
  /** m/s, through the same filter as a ski day (what Mami would show) */
  v: number;
  /** the ski day's filter threw this fix out (too vague, or a jump no one can make): not drawn or shared */
  bad?: boolean;
}

export interface LocTest {
  since: number;
  fixes: TestFix[];
  /** times a position went to the crew */
  sent: number[];
  /** the longest time without a fix, ms */
  maxGap: number;
  /** top speed the way a ski day counts it: held over two good fixes the positions agree with */
  topSpeed: number;
  /** the highest raw reading, filter or not: shows what the filter keeps out */
  rawTop: number;
  error?: string;
}

let source: FixSource | null = null;
// the ski day's own filter (spikes, reflections, impossible acceleration)
let rec = new Recorder();
let pts: TrackPoint[] = [];
/**
 * Set by services (which can't be imported here): ending auto mode's wait for the first lift
 * before a test (it would hold the GPS), and starting it again after.
 */
const hooks: { stopStandby?: () => Promise<void>; after?: () => void } = {};
export const setLocTestHooks = (h: typeof hooks) => void Object.assign(hooks, h);
let lastSent: { t: number; lat: number; lng: number } | null = null;

/** Starts the location test; refuses while a ski day is being recorded (they'd share one GPS). */
export async function startLocTest(): Promise<string | null> {
  const s = store.get();
  if (s.locTest) return null;
  if (s.tracking && !s.standby) return 'tracking';
  // at home auto mode is waiting for a lift that won't come: the test takes over the GPS
  if (s.tracking && s.standby) await hooks.stopStandby?.();
  if (store.get().tracking) return 'tracking';
  lastSent = null;
  rec = new Recorder();
  pts = [];
  store.set({ locTest: { since: Date.now(), fixes: [], sent: [], maxGap: 0, topSpeed: 0, rawTop: 0 } });
  source = await startFixSource(onFix, (msg) => patch({ error: msg }));
  // a native journal from before belongs to nobody now
  if (hasNativePower()) void drainFixes();
  return null;
}

export async function stopLocTest() {
  source?.stop();
  source = null;
  const { me, backend, tracking, locTest } = store.get();
  if (!locTest) return;
  store.set({ locTest: undefined, pocketTest: false });
  hooks.after?.();
  // take the test dot off the crew's map (unless a real recording took over)
  if (me && backend && !tracking) await backend.publishLocation(null).catch(() => {});
}

/** The apps keep a journal of fixes while the page sleeps: take them in when it wakes. */
export async function catchUpLocTest() {
  if (!store.get().locTest || !hasNativePower()) return;
  const { fixes } = await drainFixes();
  for (const f of fixes) onFix(f);
}

function patch(p: Partial<LocTest>) {
  const cur = store.get().locTest;
  if (cur) store.set({ locTest: { ...cur, ...p } });
}

export function onFix(f: RawFix) {
  const cur = store.get().locTest;
  if (!cur) return;
  const prev = cur.fixes[cur.fixes.length - 1];
  if (prev && f.t <= prev.t) return;
  // the raw reading: the phone's own speed, or from the distance to the last fix
  let raw = f.speed != null && f.speed >= 0 ? f.speed : 0;
  if (f.speed == null && prev) {
    const dt = (f.t - prev.t) / 1000;
    if (dt > 0) raw = haversine(prev.lat, prev.lng, f.lat, f.lng) / dt;
  }
  // what Mami makes of it on a ski day; a fix the filter throws out keeps the last speed
  const p = rec.push(f);
  let topSpeed = cur.topSpeed;
  if (p) {
    pts = [...pts.slice(-20), p];
    topSpeed = Math.max(topSpeed, sustainedSpeed(pts, pts.length - 1));
  }
  const v = Math.min(MAX_SPEED, p ? p.v : (prev?.v ?? 0));
  // drawn and shared: where the filter puts you (smoothed, pulled onto a piste or lift on the mountain)
  const at = p ? snapPoint(p, v > 1 ? 'ski' : 'idle') : f;
  const fix: TestFix = { t: f.t, lat: at.lat, lng: at.lng, acc: Math.round(f.acc), v, ...(p ? {} : { bad: true }) };
  const gap = prev ? f.t - prev.t : f.t - cur.since;
  const fixes = [...cur.fixes, fix].slice(-KEEP_POINTS);
  const rawTop = Math.max(cur.rawTop ?? 0, Math.min(raw, 200));
  const sent = !fix.bad && share(fix) ? [...cur.sent, fix.t].slice(-500) : cur.sent;
  store.set({ locTest: { ...cur, fixes, maxGap: Math.max(cur.maxGap, gap), topSpeed, rawTop, sent, error: undefined } });
}

/** Shares a fix with the crew the way a ski day does; true when it went out. */
function share(f: TestFix): boolean {
  const { me, backend, settings } = store.get();
  if (!me || !backend || !settings.shareLocation) return false;
  const moved = lastSent ? haversine(lastSent.lat, lastSent.lng, f.lat, f.lng) : Infinity;
  const since = lastSent ? f.t - lastSent.t : Infinity;
  if (!((since > SHARE_MIN_MS && moved > SHARE_MOVE_M) || since > SHARE_MAX_MS)) return false;
  lastSent = { t: f.t, lat: f.lat, lng: f.lng };
  void backend
    .publishLocation({ uid: me.uid, name: me.name, color: me.color, lat: f.lat, lng: f.lng, speed: f.v, activity: f.v > 1 ? 'ski' : 'idle', t: Date.now() })
    .catch(() => {});
  return true;
}

/** The longest wait between two positions to the crew (and from the last one until now). */
export function longestSendGap(lt: LocTest, now = Date.now()): number {
  let max = 0;
  let prev = lt.since;
  for (const t of lt.sent) {
    max = Math.max(max, t - prev);
    prev = t;
  }
  return Math.max(max, now - prev);
}

// ---------- battery test ----------

export interface BatteryTest {
  start: number;
  startPct: number;
  end?: number;
  endPct?: number;
  /** what the phone did meanwhile */
  what: string;
  /** read from the phone itself (Android), not typed in */
  auto?: boolean;
}

const BT_KEY = 'mami.batteryTests';

export function batteryTests(): BatteryTest[] {
  try {
    return JSON.parse(ls.get(BT_KEY) ?? '[]') as BatteryTest[];
  } catch {
    return [];
  }
}

const saveTests = (list: BatteryTest[]) => ls.set(BT_KEY, JSON.stringify(list.slice(-20)));

/** The level from the phone where it tells (Android app, Chrome on Android); null on an iPhone. */
export async function phoneBattery(): Promise<number | null> {
  const b = await batteryNow();
  return b ? Math.round(b.level) : null;
}

export function startBatteryTest(pct: number, what: string, auto = false) {
  const list = batteryTests().filter((b) => b.end != null);
  saveTests([...list, { start: Date.now(), startPct: pct, what, auto }]);
}

export function endBatteryTest(pct: number) {
  const list = batteryTests();
  const open = list[list.length - 1];
  if (!open || open.end != null) return;
  open.end = Date.now();
  open.endPct = pct;
  saveTests(list);
}

export function cancelBatteryTest() {
  saveTests(batteryTests().filter((b) => b.end != null));
}

export const removeBatteryTest = (start: number) => saveTests(batteryTests().filter((b) => b.start !== start));

/** Percent per hour, or null when the test is too short to say. */
export function drainPerHour(b: BatteryTest): number | null {
  if (b.end == null || b.endPct == null) return null;
  const h = (b.end - b.start) / 3_600_000;
  if (h < 0.25) return null;
  return Math.max(0, (b.startPct - b.endPct) / h);
}

// ---------- this phone, for the crew-check ----------

export type Device = 'android-app' | 'ios-app' | 'iphone-home' | 'iphone-safari' | 'android-web' | 'web';

export function thisDevice(): Device {
  if (isAndroidApp()) return 'android-app';
  if (isIosApp()) return 'ios-app';
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent;
  const iOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (iOS) {
    const standalone = (navigator as unknown as { standalone?: boolean }).standalone || matchMedia?.('(display-mode: standalone)').matches;
    return standalone ? 'iphone-home' : 'iphone-safari';
  }
  if (/Android/.test(ua)) return 'android-web';
  return 'web';
}
