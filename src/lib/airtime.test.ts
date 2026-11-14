import { describe, expect, it } from 'vitest';
import { jumpDetector, jumpHeight } from './airtime';
import { rng } from './tracker/sim';

/** Sensor readings: [m/s², how many ms] pieces after each other, at `hz` with optional noise. */
function run(pieces: [number, number][], hz = 60, noise = 0, seed = 1) {
  const detect = jumpDetector();
  const r = rng(seed);
  const jumps: number[] = [];
  let t = 3.7; // not on a sample boundary
  let end = 0;
  for (const [g, ms] of pieces) {
    end += ms;
    for (; t < end; t += 1000 / hz) {
      const j = detect(Math.max(0, g + (r() - 0.5) * 2 * noise), t);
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

  it('times the flight to within one reading at any sample rate, with a noisy pocket sensor', () => {
    for (const hz of [30, 50, 60, 100]) {
      for (const air of [220, 400, 650, 1100]) {
        for (let seed = 1; seed <= 5; seed++) {
          // in a pocket the phone swings: about 2 m/s² in the air, ±1.2 of noise
          const got = run([[9.8, 600], [16, 120], [2, air], [28, 60], [9.8, 600]], hz, 1.2, seed);
          expect(got.length, `${hz} Hz, ${air} ms, seed ${seed}`).toBe(1);
          expect(Math.abs(got[0] - air), `${hz} Hz, ${air} ms`).toBeLessThanOrEqual(1000 / hz + 2); // never worse than one reading
        }
      }
    }
  });

  it('keeps one flight when the phone knocks against you in mid-air', () => {
    const got = run([[9.8, 500], [1.5, 250], [9, 35], [1.5, 250], [26, 60], [9.8, 500]]);
    expect(got.length).toBe(1);
    expect(Math.abs(got[0] - 535)).toBeLessThan(20);
  });

  it('counts a soft landing without a hard spike', () => {
    const got = run([[9.8, 500], [1, 450], [8.5, 300], [9.8, 500]]);
    expect(got.length).toBe(1);
    expect(Math.abs(got[0] - 450)).toBeLessThan(20);
  });

  it('is not fooled by one stray zero reading', () => {
    const detect = jumpDetector();
    const jumps: number[] = [];
    for (let i = 0; i < 600; i++) {
      const j = detect(i % 37 === 0 ? 0.1 : 9.8, i * 16.7);
      if (j != null) jumps.push(j);
    }
    expect(jumps).toEqual([]);
  });

  it('does not count the weightless moment between two carved turns', () => {
    // unweighting: 4–6 m/s² for a quarter second, never real free fall
    expect(run([[14, 600], [4.8, 260], [15, 600], [5, 240], [14, 600]], 60, 0.8)).toEqual([]);
  });
});
