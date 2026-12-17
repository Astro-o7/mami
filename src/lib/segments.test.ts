// Sprints: the steepest 300 m of each piste, found from its heights, timed where you cross the lines.
import { describe, expect, it } from 'vitest';
import { pisteById } from '../data/resort';
import { pathLength, pointAlong } from './geo';
import { SPRINT_M, sprintFor, sprints, steepest } from './segments';
import { raceTimes } from './tracker/analyze';
import type { TrackPoint } from './tracker/types';

/** Skiing a piste top to bottom at a speed (m/s) given per metre along it, one fix a second. */
function descent(id: string, speed: (m: number) => number, t0 = 1_000_000): TrackPoint[] {
  const path = pisteById.get(id)!.path;
  const len = pathLength(path);
  const pts: TrackPoint[] = [];
  let m = 0;
  let t = t0;
  while (m <= len) {
    const [lat, lng, alt] = pointAlong(path, m);
    const v = speed(m);
    pts.push({ t, lat, lng, alt, v, acc: 5 });
    m += v;
    t += 1000;
  }
  return pts;
}

describe('sprints', () => {
  it('every real piste long enough has one, on its steepest stretch', () => {
    const all = sprints();
    expect(all.length).toBeGreaterThanOrEqual(8);
    expect(all.some((s) => s.piste === 'faschingalm')).toBe(true);
    expect(all.some((s) => s.piste === 'babypiste' || s.piste === 'skiroute')).toBe(false);
    for (const s of all) {
      expect(s.to - s.from).toBe(SPRINT_M);
      expect(s.drop).toBeGreaterThanOrEqual(25);
    }
  });

  it('picks the steepest stretch of a made-up piste', () => {
    // 1 km going north: flat, then 100 m down over 300 m, then flat again
    const path = Array.from({ length: 101 }, (_, k) => [47 + (k * 10) / 111_320, 12.8, k < 40 ? 2000 : k < 70 ? 2000 - (k - 40) * (100 / 30) : 1900] as [number, number, number]);
    const s = steepest({ id: 'x', path })!;
    expect(s.from).toBeGreaterThanOrEqual(390);
    expect(s.from).toBeLessThanOrEqual(410);
    expect(s.drop).toBeGreaterThan(95);
  });

  it('times the sprint at the line crossings, not at the fixes', () => {
    const sp = sprintFor('faschingalm')!;
    const d1 = descent('faschingalm', () => 10);
    const times = raceTimes(d1, 0, d1.length - 1);
    expect(times[sp.id]).toBeGreaterThan(29_000);
    expect(times[sp.id]).toBeLessThan(31_000);
    // twice as fast in the sprint: half the time
    const d2 = descent('faschingalm', (m) => (m >= sp.from - 20 && m <= sp.to + 20 ? 20 : 10));
    const fast = raceTimes(d2, 0, d2.length - 1);
    expect(fast[sp.id]).toBeGreaterThan(14_500);
    expect(fast[sp.id]).toBeLessThan(15_500);
  });

  it('no sprint time when you leave the piste half-way or start below the line', () => {
    const sp = sprintFor('faschingalm')!;
    const pts = descent('faschingalm', () => 10);
    // joined from the side halfway into the sprint
    const late = pts.filter((_, i) => i * 10 > sp.from + 100);
    expect(raceTimes(late, 0, late.length - 1)[sp.id]).toBeUndefined();
  });
});
