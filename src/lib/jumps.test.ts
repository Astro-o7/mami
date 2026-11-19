import { describe, expect, it } from 'vitest';
import { judgeJump, jumpEstimate } from './jumps';
import type { DaySummary, TrackPoint } from './tracker/types';

// on the Speeltuin (blue 7 between the Fasching and the Bidner lift), where jumps count
const PARK = { lat: 46.86512, lng: 12.79605 };
const pt = (t: number, v: number, extra: Partial<TrackPoint> = {}): TrackPoint => ({ t, ...PARK, alt: 1850, v, acc: 5, pi: 'familienabfahrt', ...extra });
const day = (lifts: { start: number; end: number }[] = []) => ({ lifts: lifts.map((l) => ({ liftId: 'x', distance: 0, gain: 0, i0: 0, i1: 0, ...l })) }) as unknown as DaySummary;

describe('jump judgement', () => {
  it('estimates height and distance from the measured airtime and take-off speed', () => {
    const e = jumpEstimate(800, 10);
    expect(e.height).toBeCloseTo(0.785, 2); // g·T²/8
    expect(e.distance).toBeCloseTo(8, 5);
    expect(jumpEstimate(500).distance).toBeUndefined(); // no speed, no distance
  });

  it('keeps a jump at skiing speed and takes the speed from the fixes around take-off', () => {
    const pts = [pt(1000, 11), pt(2000, 12.5), pt(3000, 12), pt(4000, 10)];
    const v = judgeJump({ t: 3600, airMs: 700 }, pts, day());
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.jump.v).toBe(12.5);
      expect(v.jump.pi).toBe('familienabfahrt');
    }
  });

  it('turns down a "jump" with no GPS around it, while standing, or on a lift', () => {
    expect(judgeJump({ t: 60_000, airMs: 500 }, [pt(1000, 12)], day())).toEqual({ ok: false, why: 'no-gps' });
    expect(judgeJump({ t: 3000, airMs: 400 }, [pt(2000, 0.3), pt(3000, 0.2)], day())).toEqual({ ok: false, why: 'slow' });
    expect(judgeJump({ t: 30_000, airMs: 400 }, [pt(29_000, 4.5)], day([{ start: 10_000, end: 100_000 }]))).toEqual({ ok: false, why: 'lift' });
    // a chair not yet recognised as a ride: on the lift line, off the pistes, at lift speed
    expect(judgeJump({ t: 3000, airMs: 400 }, [pt(2500, 4.6, { lf: 'steinermandl', pi: undefined })], day()).ok).toBe(false);
  });

  it('only counts jumps on the Speeltuin: a bump elsewhere on the mountain is not a jump', () => {
    const elsewhere = { lat: 46.875, lng: 12.785 };
    expect(judgeJump({ t: 3600, airMs: 700 }, [pt(2000, 12.5, elsewhere), pt(3000, 12, elsewhere)], day())).toEqual({ ok: false, why: 'off-park' });
    // the edge of the park still counts (GPS is off by some metres)
    const edge = { lat: 46.86512, lng: 12.79605 + 30 / (111_320 * Math.cos((46.865 * Math.PI) / 180)) };
    expect(judgeJump({ t: 3600, airMs: 700 }, [pt(2000, 12.5, edge), pt(3000, 12, edge)], day()).ok).toBe(true);
  });
});
