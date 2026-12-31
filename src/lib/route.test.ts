import { describe, expect, it } from 'vitest';
import type { Lift, Piste } from '../data/resort';
import { resort } from '../data/resort';
import { buildGraph, FRESH_MS, routeTo } from './route';
import type { LiftStatus } from './backend/types';

// a tiny mountain: a lift up, two pistes down that split; the valley to the south
const lift: Lift = { id: 'up', name: 'Up', kind: 'chair4', path: [[47.0, 13.0, 1000], [47.01, 13.0, 1500]] };
const red: Piste = { id: 'r', number: 1, name: 'Red', difficulty: 'red', path: [[47.0101, 13.0, 1500], [47.005, 13.002, 1250], [47.0001, 13.0, 1000]] };
const blue: Piste = { id: 'b', number: 2, name: 'Blue', difficulty: 'blue', path: [[47.0101, 13.0, 1500], [47.006, 12.995, 1200], [47.0003, 12.9996, 1000]] };
const g = buildGraph([red, blue], [lift]);

describe('the way over pistes and lifts', () => {
  it('goes up by lift and down by piste, never up a piste', () => {
    const up = routeTo({ lat: 47.0, lng: 13.0005, alt: 1000 }, { lat: 47.0101, lng: 13.0 }, {}, g)!;
    expect(up.steps.map((s) => s.kind + ':' + s.id)).toEqual(['lift:up']);
    expect(up.seconds).toBeGreaterThan(90); // boarding plus a ride of over a kilometre
    const down = routeTo({ lat: 47.0101, lng: 13.0, alt: 1500 }, { lat: 47.006, lng: 12.995 }, {}, g)!;
    expect(down.steps.map((s) => s.kind + ':' + s.id)).toEqual(['ski:b']);
    // from halfway down the blue to halfway down the red: down, back up, then the red
    const across = routeTo({ lat: 47.006, lng: 12.995, alt: 1200 }, { lat: 47.005, lng: 13.002 }, {}, g);
    expect(across?.steps.map((s) => s.id)).toEqual(['b', 'up', 'r']);
  });
  it('nothing when the goal is off the mountain, and a straight line when it is next to you', () => {
    expect(routeTo({ lat: 47.0, lng: 13.0, alt: 1000 }, { lat: 46.9, lng: 13.0 }, {}, g)).toBeNull();
    const close = routeTo({ lat: 47.005, lng: 13.002, alt: 1250 }, { lat: 47.0055, lng: 13.002 }, {}, g)!;
    expect(close.steps).toEqual([]);
    expect(close.seconds).toBeLessThan(60);
  });
  it('on Zettersfeld: from the gondola station in the valley to the Peppo lift’s top takes both lifts', () => {
    const z = resort.lifts.find((l) => l.id === 'zettersfeldbahn')!;
    const p = resort.lifts.find((l) => l.id === 'steinermandl')!;
    const r = routeTo({ lat: z.path[0][0], lng: z.path[0][1], alt: z.path[0][2] }, { lat: p.path[p.path.length - 1][0], lng: p.path[p.path.length - 1][1] })!;
    expect(r.steps.filter((s) => s.kind === 'lift').map((s) => s.id)).toEqual(['zettersfeldbahn', 'steinermandl']);
    expect(r.seconds / 60).toBeGreaterThan(10);
    expect(r.seconds / 60).toBeLessThan(40);
  });
});

describe('what the crew reported and the pistes you want', () => {
  const now = 1_800_000_000_000;
  // a second, slower lift next to the first, and a black that is the shortest way down
  const slow: Lift = { id: 'slow', name: 'Slow', kind: 'button', path: [[47.0, 13.0008, 1000], [47.01, 13.0008, 1500]] };
  const black: Piste = { id: 'z', number: 3, name: 'Black', difficulty: 'black', path: [[47.0101, 13.0, 1500], [47.0001, 13.0, 1000]] };
  const g2 = buildGraph([black, blue], [lift, slow]);
  const bottom = { lat: 47.0, lng: 13.0004, alt: 1000 };
  const top = { lat: 47.0101, lng: 13.0004, alt: 1500 };
  const report = (lift: string, x: Partial<LiftStatus>) => new Map<string, LiftStatus>([[lift, { lift, date: 'd', state: 'open', by: 'a', byName: 'A', how: 'report', t: now, ...x }]]);
  const ids = (r: ReturnType<typeof routeTo>) => r!.steps.map((s) => s.id);

  it('goes around a closed lift, and says so when there is no way around', () => {
    expect(ids(routeTo(bottom, top, { now }, g2))).toEqual(['up']);
    expect(ids(routeTo(bottom, top, { now, lifts: report('up', { state: 'closed' }) }, g2))).toEqual(['slow']);
    const only = routeTo(bottom, top, { now, lifts: report('up', { state: 'closed' }) }, g)!;
    expect(only.steps[0]).toMatchObject({ id: 'up', closed: true });
    expect(only.seconds).toBeLessThan(3600); // the penalty never shows up as time
  });
  it('takes the other lift for a long queue, until that report is old', () => {
    const lifts = report('up', { queue: { s: 20 * 60, t: now } });
    expect(ids(routeTo(bottom, top, { now, lifts }, g2))).toEqual(['slow']);
    expect(ids(routeTo(bottom, top, { now: now + FRESH_MS, lifts }, g2))).toEqual(['up']);
    const only = routeTo(bottom, top, { now, lifts }, g)!;
    expect(only.steps[0].queue).toBe(1200);
    // the usual wait is replaced, not added to
    expect(only.seconds - routeTo(bottom, top, { now }, g)!.seconds).toBeCloseTo(1200 + 20 - 90, 3);
  });
  it('a stopped lift costs time for a while', () => {
    expect(ids(routeTo(bottom, top, { now, lifts: report('up', { state: 'stopped' }) }, g2))).toEqual(['slow']);
    expect(ids(routeTo(bottom, top, { now: now + FRESH_MS, lifts: report('up', { state: 'stopped' }) }, g2))).toEqual(['up']);
  });
  it('leaves out black when asked, and marks it when there is no other way', () => {
    expect(ids(routeTo(top, { lat: 47.0001, lng: 13.0 }, { now }, g2))).toEqual(['z']);
    expect(ids(routeTo(top, { lat: 47.0001, lng: 13.0 }, { now, max: 'red' }, g2))).toEqual(['b']);
    const mid = routeTo(top, { lat: 47.005, lng: 13.0 }, { now, max: 'red' }, g2)!;
    expect(mid.steps).toMatchObject([{ id: 'z', hard: true }]);
  });
  it('on Zettersfeld: between any two pistes, a level never costs you the route and never picks a harder one unmarked', () => {
    const mids = resort.pistes.map((p) => p.path[Math.floor(p.path.length / 2)]);
    let avoided = 0;
    for (const a of mids)
      for (const b of mids) {
        const from = { lat: a[0], lng: a[1], alt: a[2] };
        const to = { lat: b[0], lng: b[1] };
        const free = routeTo(from, to, { now });
        for (const max of ['red', 'blue'] as const) {
          const r = routeTo(from, to, { now, max });
          expect(!!r).toBe(!!free);
          if (!r || !free) continue;
          const over = (x: typeof r) => x.steps.filter((s) => s.kind === 'ski' && ['black', 'route', ...(max === 'blue' ? ['red'] : [])].includes(resort.pistes.find((p) => p.id === s.id)!.difficulty));
          expect(over(r).every((s) => s.hard)).toBe(true);
          if (over(free).length && !over(r).length) avoided++;
          // nothing too hard on the way or at the goal: the level changes nothing
          const goalPiste = resort.pistes[mids.indexOf(b)].difficulty;
          if (max === 'red' && !over(free).length && !['black', 'route'].includes(goalPiste)) expect(r.seconds).toBeLessThan(free.seconds + 60);
        }
      }
    expect(avoided).toBeGreaterThan(0);
  });
});
