import type { TrackPoint } from './tracker/types';

export interface Signal {
  /** recorded fixes */
  n: number;
  /** the usual time between fixes, s */
  every: number;
  /** holes in the recording: stretches of more than 10 s without a fix while you were moving */
  gaps: number;
  /** the longest hole, s */
  longest: number;
  /** share of the moving time that has fixes, 0..1 */
  coverage: number;
}

/**
 * How continuous a recording is. Standing still is allowed to have long gaps (the phone sleeps
 * in still mode), so only gaps next to moving fixes count as holes.
 */
export function signalOf(pts: readonly TrackPoint[]): Signal {
  const diffs: number[] = [];
  let gaps = 0;
  let longest = 0;
  let moving = 0;
  let covered = 0;
  for (let i = 1; i < pts.length; i++) {
    const dt = (pts[i].t - pts[i - 1].t) / 1000;
    if (dt <= 0) continue;
    diffs.push(dt);
    const moves = pts[i].v >= 2 && pts[i - 1].v >= 2; // a stop closes with a standing point; a hole in a ride has moving points on both sides
    if (!moves) continue;
    if (dt > 10) {
      gaps++;
      longest = Math.max(longest, dt);
      moving += dt;
    } else {
      moving += dt;
      covered += dt;
    }
  }
  const sorted = diffs.sort((a, b) => a - b);
  return { n: pts.length, every: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0, gaps, longest: Math.round(longest), coverage: moving ? covered / moving : 1 };
}
