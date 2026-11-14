// How hard are the achievements? Runs a simulated week through the real tracker and looks at
// what a good skier earns, and checks the list itself (unique ids, sensible targets).
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENTS, achievementsFor, progressFor } from './achievements';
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
    for (const g of ['Explorer', 'Speed', 'Endurance', 'Social']) expect(ACHIEVEMENTS.some((a) => a.group === g)).toBe(true);
    expect(ids).toEqual(expect.arrayContaining(['speed-70', 'speed-80', 'speed-90', 'speed-100']));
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
      const p = progressFor(stats(ds), ds, {});
      return { p, n: ACHIEVEMENTS.filter((a) => p[a.id] >= 1).map((a) => a.id) };
    };
    const one = done(days.slice(0, 1));
    const week = done(days);
    expect(one.n.length).toBeLessThanOrEqual(6);
    expect(week.n.length).toBeLessThan(ACHIEVEMENTS.length - 5); // a week doesn't clear the board
    expect(week.n.length).toBeGreaterThan(3); // but it's not hopeless either
  }, 120_000);
});
