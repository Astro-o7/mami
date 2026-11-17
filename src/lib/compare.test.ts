import { describe, expect, it } from 'vitest';
import { compareRows, headToHeadTimes, score, sharedRides } from './compare';
import type { MemberStats } from './backend/types';

const base = (uid: string, o: Partial<MemberStats>): MemberStats => ({ uid, name: uid, color: '#7CC4FF', days: 2, skiDistance: 0, liftDistance: 0, vertical: 0, maxSpeed: 0, runs: 0, skiTime: 0, pisteCounts: {}, liftCounts: {}, bestByPiste: {}, achievements: [], updatedAt: 0, ...o });

describe('head to head', () => {
  it('counts wins per category and finds shared race times and lift rides', () => {
    const a = base('a', { skiDistance: 30000, vertical: 6000, runs: 20, maxSpeed: 20, bestTimeByPiste: { mittelhang: { ms: 90_000, t: 0 }, osthang: { ms: 40_000, t: 0 } }, rides: [{ l: 'steinermandl', s: 1000 }, { l: 'steinermandl', s: 900_000 }] });
    const b = base('b', { skiDistance: 25000, vertical: 7000, runs: 20, maxSpeed: 22, bestTimeByPiste: { mittelhang: { ms: 95_500, t: 0 } }, rides: [{ l: 'steinermandl', s: 9000 }, { l: 'faschingalm', s: 900_000 }] });
    const rows = compareRows(a, b);
    expect(score(rows)).toEqual({ a: 1, b: 2 }); // km for a; vertical and speed for b; the rest tie
    expect(headToHeadTimes(a, b)).toEqual([{ id: 'mittelhang', a: 90_000, b: 95_500, gap: -5500 }]);
    expect(sharedRides(a, b)).toBe(1);
  });

  it('a category one side has no number for scores nothing', () => {
    expect(score([{ id: 'run', title: ['', ''], a: 3500, b: 0 }, { id: 'km', title: ['', ''], a: 2, b: 5 }] as never)).toEqual({ a: 0, b: 1 });
  });
});
