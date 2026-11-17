// Achievements can be started over: from that moment on they only look at what happened after
// it. Your days, records and stats themselves stay as they are; only the badges' view is cut.
import { ls } from './safeStorage';
import type { DayJump } from './jumps';
import type { DaySummary } from './tracker/types';

const KEY = 'mami.achFrom';

/** When achievements were last started over (epoch ms), 0 if never. */
export function achievementsFrom(): number {
  const v = Number(ls.get(KEY));
  return Number.isFinite(v) && v > 0 ? v : 0;
}
export const setAchievementsFrom = (t: number) => ls.set(KEY, String(t));
export const clearAchievementsFrom = () => ls.remove(KEY);

/**
 * The part of a day that happened at or after `from`: runs, lift rides and hut stops that started
 * then, with the day's totals worked out again from those. Null when nothing of the day is left.
 */
export function dayFrom(d: DaySummary, from: number): DaySummary | null {
  // a simulated day is dated in the past but made now: it counts if it was made after the reset
  if (!from || d.start >= from || (d.simulated && (d.simAt ?? 0) >= from)) return d;
  if (d.end < from) return null;
  const runs = d.runs.filter((r) => r.start >= from);
  const lifts = d.lifts.filter((l) => l.start >= from);
  if (!runs.length && !lifts.length) return null;
  const pisteCounts: Record<string, number> = {};
  const bestByPiste: DaySummary['bestByPiste'] = {};
  const bestTimeByPiste: DaySummary['bestTimeByPiste'] = {};
  for (const r of runs) {
    for (const p of r.pistes) pisteCounts[p] = (pisteCounts[p] ?? 0) + 1;
    for (const [p, v] of Object.entries(r.bestByPiste)) if (v > (bestByPiste[p]?.speed ?? 0)) bestByPiste[p] = { speed: v, t: r.end };
    for (const [p, ms] of Object.entries(r.timeByPiste ?? {})) if (ms < (bestTimeByPiste[p]?.ms ?? Infinity)) bestTimeByPiste[p] = { ms, t: r.end };
  }
  const liftCounts: Record<string, number> = {};
  for (const l of lifts) if (l.liftId !== 'unknown') liftCounts[l.liftId] = (liftCounts[l.liftId] ?? 0) + 1;
  const top = runs.reduce<DaySummary['runs'][number] | null>((b, r) => (!b || r.maxSpeed > b.maxSpeed ? r : b), null);
  const skiTime = runs.reduce((s, r) => s + (r.end - r.start), 0);
  const skiDistance = runs.reduce((s, r) => s + r.distance, 0);
  const keepTop = !!top && !!d.maxAt && d.maxAt.t >= from && top.maxSpeed >= d.maxSpeed - 0.01;
  return {
    ...d,
    start: Math.min(...runs.map((r) => r.start), ...lifts.map((l) => l.start)),
    skiDistance,
    liftDistance: lifts.reduce((s, l) => s + l.distance, 0),
    vertical: runs.reduce((s, r) => s + r.drop, 0),
    maxSpeed: top?.maxSpeed ?? 0,
    maxAt: top?.maxAt,
    // the proof belongs to the day's top speed: it only carries over when that moment is kept
    maxVerified: keepTop ? d.maxVerified : false,
    maxEvidence: keepTop ? d.maxEvidence : undefined,
    hold50: undefined,
    avgSpeed: skiTime ? skiDistance / (skiTime / 1000) : 0,
    skiTime,
    liftTime: lifts.reduce((s, l) => s + (l.end - l.start), 0),
    runs,
    lifts,
    pisteCounts,
    liftCounts,
    bestByPiste,
    bestTimeByPiste,
    firstLift: lifts[0]?.start,
    lastRun: runs.length ? runs[runs.length - 1].end : undefined,
    huts: (d.huts ?? []).filter((h) => h.start >= from)
  };
}

/** Every day cut to what happened from `from` on. */
export function daysFrom(days: Record<string, DaySummary>, from: number): Record<string, DaySummary> {
  if (!from) return days;
  const out: Record<string, DaySummary> = {};
  for (const [k, d] of Object.entries(days)) {
    const c = dayFrom(d, from);
    if (c) out[k] = c;
  }
  return out;
}

/** Jumps from `from` on, per day (all of a simulated day made after the reset). */
export function airFrom(air: Record<string, DayJump[]>, from: number, days: Record<string, DaySummary> = {}): Record<string, DayJump[]> {
  if (!from) return air;
  const out: Record<string, DayJump[]> = {};
  for (const [k, js] of Object.entries(air)) {
    const sim = days[k]?.simulated && (days[k].simAt ?? 0) >= from;
    const keep = sim ? js : js.filter((j) => j.t >= from);
    if (keep.length) out[k] = keep;
  }
  return out;
}
