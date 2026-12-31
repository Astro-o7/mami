import { describe, expect, it } from 'vitest';
import type { Lift, Piste } from '../data/resort';
import type { DaySummary } from './tracker/types';
import { crewPace, learnPace } from './pace';
import { buildGraph, routeTo } from './route';

const run = (primary: string, distance: number, secs: number, extra: object = {}) => ({ start: 0, end: secs * 1000, distance, primary, pistes: [primary], timeByPiste: {}, ...extra });
const ride = (liftId: string, secs: number, wait?: number) => ({ liftId, start: 0, end: secs * 1000, ...(wait != null ? { wait: wait * 1000 } : {}) });
const day = (runs: object[], lifts: object[]) => ({ runs, lifts }) as unknown as DaySummary;

describe('route times learned from the days', () => {
  it('medians per piste and lift, odd samples left out', () => {
    const p = learnPace([
      day([run('x', 1000, 200), run('x', 1000, 100), run('x', 1000, 125), run('x', 1000, 2000 /* 0.5 m/s: a lunch stop */)], [ride('up', 300, 60), ride('up', 320, 240), ride('up', 10 /* glitch */), ride('unknown', 300)])
    ]);
    expect(p.piste.x).toEqual({ v: 8, n: 3 });
    expect(p.lift.up).toEqual({ s: 310, w: 150, n: 2 });
    expect(p.lift.unknown).toBeUndefined();
  });

  it('the crew: one vote per person, not per run', () => {
    const c = crewPace([{ piste: { x: { v: 10, n: 20 } }, lift: {} }, { piste: { x: { v: 6, n: 1 } }, lift: {} }, { piste: { x: { v: 7, n: 1 } }, lift: { up: { s: 400, n: 1 } } }, undefined]);
    expect(c.piste.x).toEqual({ v: 7, n: 22 });
    expect(c.lift.up).toEqual({ s: 400, n: 1 });
  });

  it('the route planner uses the measured times', () => {
    const lift: Lift = { id: 'up', name: 'Up', kind: 'chair4', path: [[47.0, 13.0, 1000], [47.01, 13.0, 1500]] };
    const red: Piste = { id: 'r', number: 1, name: 'Red', difficulty: 'red', path: [[47.0101, 13.0, 1500], [47.005, 13.002, 1250], [47.0001, 13.0, 1000]] };
    const from = { lat: 47.0, lng: 13.0005, alt: 1000 };
    const to = { lat: 47.0101, lng: 13.0 };
    const guess = routeTo(from, to, {}, buildGraph([red], [lift]))!;
    const slow = routeTo(from, to, {}, buildGraph([red], [lift], { piste: {}, lift: { up: { s: 600, w: 300, n: 5 } } }))!;
    expect(slow.seconds).toBeGreaterThan(guess.seconds + 500);
    const down = (v: number) => routeTo({ lat: 47.0101, lng: 13.0, alt: 1500 }, { lat: 47.0001, lng: 13.0 }, {}, buildGraph([red], [lift], { piste: { r: { v, n: 3 } }, lift: {} }))!.seconds;
    expect(down(3)).toBeGreaterThan(down(12) * 3);
  });
});
