// The fun park tracker. A phone can't see where you land (GPS is off by metres), but it can
// time the flight very well. With the shape of the kicker that is enough: there is only one
// arc that leaves the lip at its angle and touches the landing after exactly that time.
import { PARK_LINE } from '../data/resort';
import { FREE_FALL, jumpDetector, motionTime, requestMotion } from './airtime';
import { projectOnPath } from './geo';
import { store } from './store';
import type { KickerSize } from './backend/types';

const G = 9.81;
const rad = (d: number) => (d * Math.PI) / 180;

export interface Kicker {
  size: KickerSize;
  label: [string, string];
  /** lip height above the table, m */
  lip: number;
  /** lip angle, degrees */
  angle: number;
  /** flat table from lip to knuckle, m */
  table: number;
  /** landing slope, degrees */
  landing: number;
  landingLen: number;
}

/** Typical park sizes; most parks sign theirs S, M or L. */
export const KICKERS: Record<KickerSize, Kicker> = {
  S: { size: 'S', label: ['Small', 'Klein'], lip: 0.9, angle: 24, table: 3, landing: 24, landingLen: 9 },
  M: { size: 'M', label: ['Medium', 'Middel'], lip: 1.5, angle: 28, table: 6, landing: 30, landingLen: 13 },
  L: { size: 'L', label: ['Large', 'Groot'], lip: 2.2, angle: 32, table: 10, landing: 33, landingLen: 17 }
};

/** Height of the snow at x metres from the lip (x < 0 is the ramp, the table is at 0). */
export function groundY(k: Kicker, x: number): number {
  const ramp = (2 * k.lip) / Math.tan(rad(k.angle)); // a curve that ends at the lip angle
  if (x < -ramp) return -k.lip + (-ramp - x) * Math.tan(rad(10)); // inrun, coming down to the ramp
  if (x < 0) return k.lip * ((x + ramp) / ramp) ** 2 - k.lip; // ramp, relative to the table
  if (x <= k.table) return 0;
  const d = x - k.table;
  if (d <= k.landingLen) return -d * Math.tan(rad(k.landing));
  const end = -k.landingLen * Math.tan(rad(k.landing));
  return end - (d - k.landingLen) * Math.tan(rad(8)); // runout
}

/** The kicker's profile as points, for drawing. */
export function kickerProfile(k: Kicker): [number, number][] {
  const ramp = (2 * k.lip) / Math.tan(rad(k.angle));
  const out: [number, number][] = [];
  for (let x = -ramp - 14; x < 0; x += 0.25) out.push([x, groundY(k, x)]);
  out.push([0, 0]); // lip sits on the table edge; the table is the top of the jump
  for (let x = 0.25; x <= k.table + k.landingLen + 12; x += 0.25) out.push([x, groundY(k, x)]);
  return out;
}

export interface Flight {
  /** take-off speed that fits the airtime, m/s */
  v: number;
  /** most air between you and the snow below, m */
  height: number;
  /** from the lip to the landing, m */
  distance: number;
  points: [number, number][];
}

/**
 * The arc for a jump: leave the lip at its angle and land after `airMs`. The airtime is the
 * reliable measurement, so the take-off speed is solved from it (bisection: a faster take-off
 * lands later, always).
 */
export function flight(k: Kicker, airMs: number): Flight {
  const T = airMs / 1000;
  const a = rad(k.angle);
  const pos = (v: number, t: number): [number, number] => [v * Math.cos(a) * t, v * Math.sin(a) * t - (G * t * t) / 2];
  let lo = 0.5;
  let hi = 30;
  for (let i = 0; i < 50; i++) {
    const v = (lo + hi) / 2;
    const [x, y] = pos(v, T);
    if (y > groundY(k, x)) hi = v; // still in the air after T: too fast
    else lo = v;
  }
  const v = (lo + hi) / 2;
  const points: [number, number][] = [];
  for (let i = 0; i <= 40; i++) points.push(pos(v, (T * i) / 40));
  const height = Math.max(...points.map(([x, y]) => y - groundY(k, x)));
  return { v, height, distance: points[points.length - 1][0], points };
}

/** 0, 180, 360… once a turn is clearly meant; small wobbles stay 0. */
export const spin = (deg: number) => (deg < 140 ? 0 : Math.round(deg / 180) * 180);

/** Close to the park line and not on a lift: the place to offer the tracker. */
export function nearPark(lat: number, lng: number) {
  return projectOnPath(lat, lng, PARK_LINE).dist < 45;
}

export interface Jump {
  airMs: number;
  deg: number;
  /** GPS speed just before take-off, m/s (0 when unknown) */
  v: number;
}

/**
 * Listens to the motion sensors while the park tracker is on. Keeps the screen awake: phones
 * pause the sensors when the screen goes off.
 */
export async function startParkTracker(onJump: (j: Jump) => void, onAir?: (inAir: boolean) => void): Promise<(() => void) | null> {
  if (typeof DeviceMotionEvent === 'undefined' || !(await requestMotion())) return null;
  const detect = jumpDetector();
  const spins: [number, number][] = []; // [t, deg/s]
  const speeds: [number, number][] = []; // [t, m/s]
  let lastFix = 0;
  let airborne = false;

  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    const now = motionTime(e);
    const g = Math.hypot(a.x, a.y, a.z);
    const r = e.rotationRate;
    spins.push([now, r ? Math.hypot(r.alpha ?? 0, r.beta ?? 0, r.gamma ?? 0) : 0]);
    while (spins.length && now - spins[0][0] > 4000) spins.shift();
    const live = store.get().live;
    if (live && live.t !== lastFix) {
      lastFix = live.t;
      speeds.push([now, live.v]);
      while (speeds.length && now - speeds[0][0] > 8000) speeds.shift();
    }
    if ((g < FREE_FALL) !== airborne) {
      airborne = g < FREE_FALL;
      onAir?.(airborne);
    }
    const ms = detect(g, now);
    if (ms == null) return;
    const to = detect.landedAt;
    const from = to - ms;
    let deg = 0;
    // the gyroscope only over the flight itself, not the landing shake after it
    for (let i = 1; i < spins.length; i++) if (spins[i][0] > from && spins[i][0] <= to) deg += (spins[i][1] * (spins[i][0] - spins[i - 1][0])) / 1000;
    // GPS lags about a second: the best speed from the few seconds before take-off
    const v = Math.max(0, ...speeds.filter(([t]) => t > from - 4000 && t <= from + 500).map(([, s]) => s));
    onJump({ airMs: ms, deg: Math.round(deg), v });
  };

  let lock: { release(): Promise<void> } | null = null;
  const nav = navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
  const relock = async () => {
    if (document.visibilityState === 'visible') lock = (await nav.wakeLock?.request('screen').catch(() => null)) ?? null;
  };
  await relock();
  document.addEventListener('visibilitychange', relock);
  window.addEventListener('devicemotion', onMotion);
  return () => {
    window.removeEventListener('devicemotion', onMotion);
    document.removeEventListener('visibilitychange', relock);
    void lock?.release().catch(() => {});
  };
}
