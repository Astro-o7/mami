// Fall detection. The phone feels a hard knock (≥ 3 g, from the apps' motion sensor); it was a
// fall when you were skiing just before and then stayed down: no movement for 40 s. A jump
// landing or a bump at speed is a knock too, but you ski on after it.
import type { TrackPoint } from './tracker/types';

/** how long you have to stay down before Mami asks */
export const STILL_MS = 40_000;
/** how long Mami counts down before it alerts the crew */
export const COUNTDOWN_MS = 60_000;

export interface Impact {
  t: number;
  g: number;
}

export type FallVerdict = 'fall' | 'no' | 'wait';

export function judgeFall(x: Impact, pts: readonly Pick<TrackPoint, 't' | 'lat' | 'lng' | 'v'>[], lifts: readonly { start: number; end: number }[], now: number): FallVerdict {
  if (lifts.some((l) => x.t >= l.start - 10_000 && x.t <= l.end + 10_000)) return 'no'; // getting on or off a chair
  // skiing just before: a fix in the 8 s before the knock at skiing speed
  const before = pts.filter((p) => p.t >= x.t - 8000 && p.t <= x.t + 1000);
  if (!before.some((p) => p.v >= 4)) return before.length || now >= x.t + STILL_MS ? 'no' : 'wait';
  // after (from 4 s on: sliding to a stop is part of it): did you get up and go?
  const after = pts.filter((p) => p.t > x.t + 4000 && p.t <= x.t + STILL_MS);
  const first = after[0];
  for (const p of after) {
    if (p.v >= 1.5) return 'no';
    if (first && Math.hypot((p.lat - first.lat) * 111_320, (p.lng - first.lng) * 76_000) > 25) return 'no';
  }
  // the GPS sends little while you stand still: no fixes at all is "still" too, once the time is up
  return now >= x.t + STILL_MS ? 'fall' : 'wait';
}
