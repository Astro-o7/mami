import { describe, expect, it } from 'vitest';
import { airFrom, dayFrom, daysFrom } from './achieveFrom';
import type { DaySummary, LiftRide, Run } from './tracker/types';

const H = 3_600_000;
const T0 = Date.UTC(2027, 0, 12, 8);
const run = (h: number, km: number, drop: number, v: number, pistes: string[]): Run => ({
  start: T0 + h * H, end: T0 + h * H + 600_000, distance: km * 1000, drop, maxSpeed: v, maxAt: { t: T0 + h * H + 300_000, lat: 0, lng: 0 },
  avgSpeed: 10, pistes, bestByPiste: Object.fromEntries(pistes.map((p) => [p, v])), timeByPiste: {}, i0: 0, i1: 0
});
const lift = (h: number, id: string): LiftRide => ({ liftId: id, start: T0 + h * H - 900_000, end: T0 + h * H - 60_000, distance: 1500, gain: 400, i0: 0, i1: 0 });
const day = (runs: Run[], lifts: LiftRide[], extra: Partial<DaySummary> = {}): DaySummary => ({
  date: '2027-01-12', start: Math.min(...lifts.map((l) => l.start)), end: Math.max(...runs.map((r) => r.end)),
  skiDistance: runs.reduce((s, r) => s + r.distance, 0), liftDistance: lifts.length * 1500, vertical: runs.reduce((s, r) => s + r.drop, 0),
  maxSpeed: Math.max(...runs.map((r) => r.maxSpeed)), maxAt: runs.reduce((b, r) => (r.maxSpeed > b.maxSpeed ? r : b)).maxAt, maxVerified: true,
  avgSpeed: 10, skiTime: runs.length * 600_000, liftTime: 0, runs, lifts, segments: [],
  pisteCounts: {}, liftCounts: {}, bestByPiste: {}, bestTimeByPiste: {}, huts: [{ id: 'hut', start: T0 + 3.5 * H, end: T0 + 4 * H }], ...extra
});

describe('achievements counted from a reset', () => {
  const d = day([run(1, 3, 400, 20, ['1']), run(2, 4, 500, 25, ['2']), run(5, 2, 300, 15, ['3'])], [lift(1, 'peppo'), lift(2, 'peppo'), lift(5, 'bidner')]);

  it('without a reset the day is untouched', () => {
    expect(dayFrom(d, 0)).toBe(d);
  });

  it('keeps only what started after the reset and recounts the totals', () => {
    const c = dayFrom(d, T0 + 4.5 * H)!;
    expect(c.runs.length).toBe(1);
    expect(c.skiDistance).toBe(2000);
    expect(c.vertical).toBe(300);
    expect(c.maxSpeed).toBe(15);
    expect(c.maxVerified).toBe(false); // the verified top speed was before the reset
    expect(c.pisteCounts).toEqual({ '3': 1 });
    expect(c.liftCounts).toEqual({ bidner: 1 });
    expect(c.huts).toEqual([]);
  });

  it('a day wholly before the reset is gone; wholly after it stays', () => {
    expect(dayFrom(d, T0 + 10 * H)).toBeNull();
    expect(dayFrom(d, T0 - H)).toBe(d);
    expect(Object.keys(daysFrom({ a: d }, T0 + 10 * H))).toEqual([]);
  });

  it('a simulated day made after the reset counts, even though it is dated earlier', () => {
    expect(dayFrom({ ...d, simulated: true, simAt: T0 + 11 * H }, T0 + 10 * H)).not.toBeNull();
    expect(dayFrom({ ...d, simulated: true, simAt: T0 + 9 * H }, T0 + 10 * H)).toBeNull();
  });

  it('jumps before the reset no longer count', () => {
    const air = { '2027-01-12': [{ t: T0 + H, ms: 700 }, { t: T0 + 6 * H, ms: 400 }] };
    expect(airFrom(air, T0 + 5 * H)).toEqual({ '2027-01-12': [{ t: T0 + 6 * H, ms: 400 }] });
    expect(airFrom(air, T0 + 7 * H)).toEqual({});
    // a simulated day made after the reset keeps its jumps
    expect(airFrom(air, T0 + 7 * H, { '2027-01-12': { ...d, simulated: true, simAt: T0 + 8 * H } })['2027-01-12'].length).toBe(2);
  });
});
