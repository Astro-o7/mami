// Jumps through the day. The phone measures one thing well: how long you were in the air
// (accelerometer, to about one reading: ~10 ms at the apps' 100 Hz). Everything else is worked out from that and
// the GPS, and shown as an estimate:
//  - height: in the air for T seconds on flat ground goes up for T/2, so about g·T²/8. On a
//    kicker with a downhill landing you fly longer for the same height, so this is an upper bound;
//  - distance: the speed at take-off (GPS) times the airtime, along the ground. GPS speed lags
//    about a second and you slow down in the air, so ±25%.
// A jump only counts with the GPS saying you were skiing: a phone dropped in the queue, or
// jolted on a chairlift, falls freely too.
import type { DaySummary, TrackPoint } from './tracker/types';
import { nearPark } from './park';

const G = 9.81;
/** below this GPS speed at take-off it wasn't a ski jump (a dropped phone, a hop in the queue) */
export const MIN_JUMP_SPEED = 2.5;

export interface DayJump {
  /** landing time, ms */
  t: number;
  /** measured airtime, ms */
  ms: number;
  lat?: number;
  lng?: number;
  /** GPS speed at take-off, m/s */
  v?: number;
  /** the piste it happened on */
  pi?: string;
  /** 'park' from the Speeltuin tracker, 'auto' found by the background detector */
  src?: 'park' | 'auto';
}

/** The estimates that follow from a measured airtime (and take-off speed). */
export function jumpEstimate(ms: number, v?: number): { height: number; distance?: number } {
  const T = ms / 1000;
  return { height: (G * T * T) / 8, ...(v ? { distance: v * T } : {}) };
}

export type Verdict = { ok: true; jump: DayJump } | { ok: false; why: 'no-gps' | 'slow' | 'lift' | 'off-park' };

/**
 * Was it a ski jump? Looks at the GPS track around the take-off: there has to be a fix within
 * a few seconds, you have to have been moving at skiing speed, and not riding a lift.
 */
export function judgeJump(j: { t: number; airMs: number }, pts: readonly TrackPoint[], day?: DaySummary): Verdict {
  const takeoff = j.t - j.airMs;
  if (day?.lifts.some((l) => takeoff >= l.start - 5000 && takeoff <= l.end + 10_000)) return { ok: false, why: 'lift' };
  // GPS speed lags by about a second: the best speed from just before to just after take-off
  let v = -1;
  let at: TrackPoint | undefined;
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    if (p.t < takeoff - 4000) break;
    if (p.t > j.t + 1500) continue;
    if (p.v > v) {
      v = p.v;
      at = p;
    }
  }
  if (!at) return { ok: false, why: 'no-gps' };
  if (v < MIN_JUMP_SPEED) return { ok: false, why: 'slow' };
  if (at.lf && !at.pi && v < 6) return { ok: false, why: 'lift' }; // on a lift line, off the pistes, lift speed
  // only the Speeltuin counts: a bump in a mogul field or a jolt off a ridge isn't a jump
  if (!nearPark(at.lat, at.lng)) return { ok: false, why: 'off-park' };
  return { ok: true, jump: { t: j.t, ms: Math.round(j.airMs), lat: at.lat, lng: at.lng, v: Math.round(v * 10) / 10, pi: at.pi, src: 'auto' } };
}

/** Best airtime, number of jumps and the day's list, newest first. */
export function jumpStats(all: Record<string, DayJump[]>) {
  const list = Object.values(all).flat();
  const best = list.reduce<DayJump | null>((b, j) => (!b || j.ms > b.ms ? j : b), null);
  return { count: list.length, best };
}
