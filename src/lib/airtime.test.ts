import { describe, expect, it } from 'vitest';
import { jumpDetector, jumpHeight } from './airtime';

/** Sensor readings at 60 Hz: [m/s², how many ms] pieces after each other. */
function run(pieces: [number, number][]) {
  const detect = jumpDetector();
  const jumps: number[] = [];
  let t = 0;
  for (const [g, ms] of pieces) {
    for (const end = t + ms; t < end; t += 1000 / 60) {
      const j = detect(g, t);
      if (j != null) jumps.push(j);
    }
  }
  return jumps;
}

describe('jump meter', () => {
  it('measures a jump from take-off to landing', () => {
    const [ms] = run([[9.8, 1000], [0.6, 500], [25, 50], [9.8, 500]]);
    expect(ms).toBeGreaterThan(480);
    expect(ms).toBeLessThan(520);
    expect(jumpHeight(ms)).toBeCloseTo(0.31, 1);
  });

  it('ignores bumps, turns and a short dip', () => {
    const bumpy: [number, number][] = [];
    for (let i = 0; i < 100; i++) bumpy.push([i % 2 ? 4 : 18, 40]); // rough snow: 4–18 m/s²
    expect(run([...bumpy, [9.8, 200], [1, 100], [20, 50], [9.8, 500]])).toEqual([]);
  });

  it('counts two jumps that are apart, not a bounce right after landing', () => {
    expect(run([[1, 400], [30, 50], [1, 300], [20, 50], [9.8, 2000], [1, 300], [20, 50], [9.8, 100]]).length).toBe(2);
  });
});
