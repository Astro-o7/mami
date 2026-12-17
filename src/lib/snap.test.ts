import { describe, expect, it } from 'vitest';
import { liftById, pisteById } from '../data/resort';
import { haversine, pointAlong, projectOnPath } from './geo';
import { snapPoint } from './snap';
import { tagPoint } from './tracker/recorder';
import type { TrackPoint } from './tracker/types';

/** a point `side` metres east of a spot `along` metres down a line */
function beside(path: readonly (readonly number[])[], along: number, side: number, acc: number): TrackPoint {
  const [lat, lng] = pointAlong(path, along);
  return tagPoint({ t: 0, lat, lng: lng + side / (111_320 * Math.cos((lat * Math.PI) / 180)), alt: 2000, v: 8, acc });
}

describe('map matching', () => {
  const fasching = pisteById.get('faschingalm')!.path;
  const lift = [...liftById.values()][0];
  it('on a lift the dot rides the line', () => {
    const p = beside(lift.path, 300, 25, 30);
    expect(p.lf).toBe(lift.id);
    const s = snapPoint(p, 'lift');
    expect(projectOnPath(s.lat, s.lng, lift.path).dist).toBeLessThan(2);
  });
  it('on a piste a vague fix is pulled to the middle, a sharp one stays', () => {
    const vague = beside(fasching, 900, 30, 40);
    const s = snapPoint(vague, 'ski');
    expect(projectOnPath(s.lat, s.lng, fasching).dist).toBeLessThan(8);
    const sharp = beside(fasching, 900, 15, 5);
    expect(haversine(sharp.lat, sharp.lng, snapPoint(sharp, 'ski').lat, snapPoint(sharp, 'ski').lng)).toBeLessThan(0.01);
  });
  it('off the pistes and on the lift line while skiing nothing is moved', () => {
    const far = beside(fasching, 900, 52, 40);
    const s = snapPoint(far, 'ski');
    expect(haversine(far.lat, far.lng, s.lat, s.lng)).toBeLessThan(0.01);
    const away = { lat: 52.15, lng: 5.37, acc: 300 };
    expect(snapPoint(away, 'ski')).toEqual({ lat: 52.15, lng: 5.37 });
  });
});
