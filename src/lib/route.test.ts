import { describe, expect, it } from 'vitest';
import type { Lift, Piste } from '../data/resort';
import { resort } from '../data/resort';
import { buildGraph, routeTo } from './route';

// a tiny mountain: a lift up, two pistes down that split; the valley to the south
const lift: Lift = { id: 'up', name: 'Up', kind: 'chair4', path: [[47.0, 13.0, 1000], [47.01, 13.0, 1500]] };
const red: Piste = { id: 'r', number: 1, name: 'Red', difficulty: 'red', path: [[47.0101, 13.0, 1500], [47.005, 13.002, 1250], [47.0001, 13.0, 1000]] };
const blue: Piste = { id: 'b', number: 2, name: 'Blue', difficulty: 'blue', path: [[47.0101, 13.0, 1500], [47.006, 12.995, 1200], [47.0003, 12.9996, 1000]] };
const g = buildGraph([red, blue], [lift]);

describe('the way over pistes and lifts', () => {
  it('goes up by lift and down by piste, never up a piste', () => {
    const up = routeTo({ lat: 47.0, lng: 13.0005, alt: 1000 }, { lat: 47.0101, lng: 13.0 }, g)!;
    expect(up.steps.map((s) => s.kind + ':' + s.id)).toEqual(['lift:up']);
    expect(up.seconds).toBeGreaterThan(90); // boarding plus a ride of over a kilometre
    const down = routeTo({ lat: 47.0101, lng: 13.0, alt: 1500 }, { lat: 47.006, lng: 12.995 }, g)!;
    expect(down.steps.map((s) => s.kind + ':' + s.id)).toEqual(['ski:b']);
    // from halfway down the blue to halfway down the red: down, back up, then the red
    const across = routeTo({ lat: 47.006, lng: 12.995, alt: 1200 }, { lat: 47.005, lng: 13.002 }, g);
    expect(across?.steps.map((s) => s.id)).toEqual(['b', 'up', 'r']);
  });
  it('nothing when the goal is off the mountain, and a straight line when it is next to you', () => {
    expect(routeTo({ lat: 47.0, lng: 13.0, alt: 1000 }, { lat: 46.9, lng: 13.0 }, g)).toBeNull();
    const close = routeTo({ lat: 47.005, lng: 13.002, alt: 1250 }, { lat: 47.0055, lng: 13.002 }, g)!;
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
