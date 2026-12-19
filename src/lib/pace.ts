// Route times learned on the mountain. Every run and lift ride Mami measures says how long a piste
// or a lift really takes: per piste the pace top to bottom (stops included), per lift the ride and
// the queue at the bottom. Each phone shares its medians with the crew; the route planner takes the
// crew's median and falls back to its rough defaults where nobody has measured anything yet.
import type { DaySummary } from './tracker/types';
import { pisteLength } from './tracker/analyze';
import { isSprint } from './segments';

/** per piste: pace in m/s; per lift: ride and queue in seconds; n = how many samples */
export interface Pace {
  piste: Record<string, { v: number; n: number }>;
  lift: Record<string, { s: number; w?: number; n: number }>;
}

/** believable bounds, so one odd sample (a fall, a stop at the hut, a lift that stood still) can't skew a route */
const V_MIN = 1.5;
const V_MAX = 22;
const RIDE_MIN = 45;
const RIDE_MAX = 30 * 60;
const WAIT_MAX = 30 * 60;

export const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Your own medians from your days (simulated days are left out by the caller when they shouldn't count). */
export function learnPace(days: DaySummary[]): Pace {
  const vs: Record<string, number[]> = {};
  const rides: Record<string, number[]> = {};
  const waits: Record<string, number[]> = {};
  for (const d of days) {
    for (const r of d.runs) {
      // a full piste top to bottom is the best measure; a run that stayed on one piste is the next best
      const full = Object.entries(r.timeByPiste ?? {}).filter(([k, ms]) => !isSprint(k) && ms > 0);
      for (const [k, ms] of full) {
        const len = pisteLength(k);
        if (len > 0) (vs[k] ??= []).push(len / (ms / 1000));
      }
      if (!full.length && r.primary && r.pistes.length <= 1 && r.end > r.start) (vs[r.primary] ??= []).push(r.distance / ((r.end - r.start) / 1000));
    }
    for (const l of d.lifts) {
      if (l.liftId === 'unknown' || l.end <= l.start) continue;
      (rides[l.liftId] ??= []).push((l.end - l.start) / 1000);
      if (l.wait != null) (waits[l.liftId] ??= []).push(l.wait / 1000);
    }
  }
  const out: Pace = { piste: {}, lift: {} };
  for (const [k, xs] of Object.entries(vs)) {
    const ok = xs.filter((v) => v >= V_MIN && v <= V_MAX);
    if (ok.length) out.piste[k] = { v: round1(median(ok)), n: ok.length };
  }
  for (const [k, xs] of Object.entries(rides)) {
    const ok = xs.filter((s) => s >= RIDE_MIN && s <= RIDE_MAX);
    if (!ok.length) continue;
    const w = (waits[k] ?? []).filter((s) => s >= 0 && s <= WAIT_MAX);
    out.lift[k] = { s: Math.round(median(ok)), ...(w.length ? { w: Math.round(median(w)) } : {}), n: ok.length };
  }
  return out;
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * The crew's pace: per piste and lift the median over everyone who measured it (each person's own
 * median counts once, so one person skiing a piste twenty times doesn't decide it alone).
 */
export function crewPace(all: (Pace | undefined)[]): Pace {
  const vs: Record<string, number[]> = {};
  const rides: Record<string, number[]> = {};
  const waits: Record<string, number[]> = {};
  const n: Record<string, number> = {};
  for (const p of all) {
    if (!p) continue;
    for (const [k, x] of Object.entries(p.piste ?? {})) if (x.v >= V_MIN && x.v <= V_MAX) ((vs[k] ??= []).push(x.v), (n['p' + k] = (n['p' + k] ?? 0) + x.n));
    for (const [k, x] of Object.entries(p.lift ?? {})) {
      if (!(x.s >= RIDE_MIN && x.s <= RIDE_MAX)) continue;
      (rides[k] ??= []).push(x.s);
      n['l' + k] = (n['l' + k] ?? 0) + x.n;
      if (x.w != null && x.w >= 0 && x.w <= WAIT_MAX) (waits[k] ??= []).push(x.w);
    }
  }
  const out: Pace = { piste: {}, lift: {} };
  for (const [k, xs] of Object.entries(vs)) out.piste[k] = { v: round1(median(xs)), n: n['p' + k] };
  for (const [k, xs] of Object.entries(rides)) out.lift[k] = { s: Math.round(median(xs)), ...(waits[k]?.length ? { w: Math.round(median(waits[k])) } : {}), n: n['l' + k] };
  return out;
}

/** How many runs and rides the route times are built on (for "measured by the crew: …"). */
export const paceSamples = (p: Pace) => ({
  runs: Object.values(p.piste).reduce((a, x) => a + x.n, 0),
  rides: Object.values(p.lift).reduce((a, x) => a + x.n, 0),
  pistes: Object.keys(p.piste).length,
  lifts: Object.keys(p.lift).length
});
