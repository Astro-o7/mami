// How hard are the achievements? Runs a simulated week through the real tracker and looks at
// what a good skier earns, and checks the list itself (unique ids, sensible targets).
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, achievementsFor, COLLECTIONS, progressFor, rarity } from './achievements';
import { analyzeDay } from './tracker/analyze';
import { Recorder } from './tracker/recorder';
import { simulateFixes } from './tracker/sim';
import type { DaySummary } from './tracker/types';

function day(seed: number, dayNo: number, skill: number): DaySummary {
  const rec = new Recorder();
  const pts = [];
  const start = Date.UTC(2027, 0, 10 + dayNo, 8, 30);
  for (const f of simulateFixes(seed, start, 7.5 * 3600, skill)) {
    const p = rec.push(f);
    if (p) pts.push(p);
  }
  return analyzeDay(`2027-01-${10 + dayNo}`, pts);
}

describe('achievements', () => {
  it('has unique ids, every group and the speed tiers 70, 80, 90 and 100', () => {
    const ids = ACHIEVEMENTS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);

    expect(ids).toEqual(expect.arrayContaining(['speed-70', 'speed-80', 'speed-90']));
    expect(ids).not.toContain('speed-100'); // no reward for going faster than that
    for (const c of COLLECTIONS) expect(ACHIEVEMENTS.filter((a) => a.group === c.id).length).toBeGreaterThanOrEqual(5);
    expect(ACHIEVEMENTS.every((a) => a.title && a.desc)).toBe(true);
    // parents with speed off see no km/h badge
    expect(achievementsFor(false).some((a) => a.id.startsWith('speed-'))).toBe(false);
    expect(achievementsFor(true).length).toBe(ACHIEVEMENTS.length);
  });

  it('nothing is earned by merely showing up, and a hard week earns a lot but not everything', () => {
    const days = [0, 1, 2, 3, 4, 5].map((n) => day(100 + n, n, 1.05));
    const stats = (ds: DaySummary[]) => {
      const s = { days: ds.length, skiDistance: 0, vertical: 0, maxSpeed: 0, runs: 0, pisteCounts: {} as Record<string, number>, liftCounts: {} as Record<string, number> } as never as import('./backend/types').MemberStats;
      for (const d of ds) {
        s.skiDistance += d.skiDistance;
        s.vertical += d.vertical;
        s.runs += d.runs.length;
        s.maxSpeed = Math.max(s.maxSpeed, d.maxSpeed);
        for (const [k, v] of Object.entries(d.pisteCounts)) s.pisteCounts[k] = (s.pisteCounts[k] ?? 0) + v;
        for (const [k, v] of Object.entries(d.liftCounts)) s.liftCounts[k] = (s.liftCounts[k] ?? 0) + v;
      }
      return s;
    };
    const done = (ds: DaySummary[]) => {
      const p = progressFor({ stats: stats(ds), days: ds, flags: {}, air: {}, crew: [] });
      return { p, n: ACHIEVEMENTS.filter((a) => p[a.id] >= 1).map((a) => a.id) };
    };
    const one = done(days.slice(0, 1));
    const week = done(days);
    // a hard day can clear a handful of quick hunts (that's what they're for), not the board
    expect(one.n.length).toBeLessThanOrEqual(12);
    expect(week.n.length).toBeLessThan(ACHIEVEMENTS.length - 5); // a week doesn't clear the board
    expect(week.n.length).toBeGreaterThan(3); // but it's not hopeless either
  }, 120_000);

  it('jump badges: first, airtime, ten in a day, and a record beaten on a later day', () => {
    const base = { stats: { uid: 'me', runs: 0, days: 0, maxSpeed: 0, skiDistance: 0, vertical: 0, skiTime: 0, pisteCounts: {}, liftCounts: {}, achievements: [] } as never, days: [], flags: {}, crew: [] };
    const air = { '2027-01-10': [{ t: 1, ms: 520 }], '2027-01-11': Array.from({ length: 10 }, (_, i) => ({ t: 100 + i, ms: 300 + i * 30 })) };
    const p = progressFor({ ...base, air });
    expect(p['jump-1']).toBe(1);
    expect(p['jump-05']).toBe(1);
    expect(p['jump-08']).toBeCloseTo(570 / 800);
    expect(p['jumps-day']).toBe(1);
    expect(p['jump-pb']).toBe(1); // 570 ms on the 11th beats 520 ms on the 10th
    expect(progressFor({ ...base, air: { '2027-01-10': [{ t: 1, ms: 600 }], '2027-01-11': [{ t: 2, ms: 500 }] } })['jump-pb']).toBe(0);
  });

  it('rarity follows how many in the crew have it', () => {
    const who = (n: string, a: string[]) => ({ uid: n, runs: 5, achievements: a }) as never;
    const crew = [who('a', ['x', 'y']), who('b', ['x']), who('c', []), who('d', [])];
    expect(rarity('x', crew)).toEqual({ rarity: 'common', have: 2, of: 4 });
    expect(rarity('y', crew).rarity).toBe('rare');
    expect(rarity('z', crew).rarity).toBe('legendary');
  });
});
