import { describe, expect, it } from 'vitest';
import { signalOf } from './signal';
import type { TrackPoint } from './tracker/types';

const pt = (t: number, v: number): TrackPoint => ({ t: t * 1000, lat: 46.87, lng: 12.79, alt: 2000, v, acc: 5 });

describe('signal quality', () => {
  it('a clean recording has no holes', () => {
    const s = signalOf(Array.from({ length: 300 }, (_, i) => pt(i, 12)));
    expect(s).toMatchObject({ n: 300, every: 1, gaps: 0, longest: 0 });
    expect(s.coverage).toBe(1);
  });
  it('counts a hole while moving, but not a long stop', () => {
    const run = [...Array.from({ length: 60 }, (_, i) => pt(i, 15)), ...Array.from({ length: 60 }, (_, i) => pt(120 + i, 15))]; // 60 s missing
    const stop = [pt(0, 0), pt(1, 0), pt(1200, 0), pt(1201, 0)]; // lunch in still mode
    const s = signalOf(run);
    expect(s.gaps).toBe(1);
    expect(s.longest).toBe(61);
    expect(s.coverage).toBeCloseTo(118 / 179, 2);
    expect(signalOf(stop).gaps).toBe(0);
  });
});
