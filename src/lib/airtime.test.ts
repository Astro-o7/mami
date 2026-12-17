import { describe, expect, it } from 'vitest';
import { jumpDetector, jumpHeight } from './airtime';
import { rng } from './tracker/sim';

/** Sensor readings: [m/s², how many ms] pieces after each other, at `hz` with optional noise. */
function run(pieces: [number, number][], hz = 60, noise = 0, seed = 1, jitter = 0) {
  const detect = jumpDetector();
  const r = rng(seed);
  const jumps: number[] = [];
  let t = 3.7; // not on a sample boundary
  let end = 0;
  for (const [g, ms] of pieces) {
    end += ms;
    for (; t < end; t += (1000 / hz) * (1 + (r() - 0.5) * 2 * jitter)) {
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

  it('measures real-world jumps with uneven sensor timing, 25–200 Hz, in a swinging pocket', () => {
    let worst = 0;
    let n = 0;
    for (const hz of [25, 30, 50, 60, 100, 200]) {
      for (const air of [180, 250, 320, 450, 700, 1000, 1600]) {
        for (let seed = 1; seed <= 8; seed++) {
          // push-off, free fall (0.3–3 m/s² in a pocket), a landing of any hardness, then carrying on
          const impact = [11, 14, 22, 35][seed % 4];
          const got = run([[9.8, 700], [13 + (seed % 3) * 4, 90], [0.3 + (seed % 5) * 0.7, air], [impact, 45], [9.8, 70], [12, 60], [9.8, 600]], hz, 1.0, seed, 0.35);
          expect(got.length, `${hz} Hz, ${air} ms, seed ${seed}`).toBe(1);
          const err = Math.abs(got[0] - air);
          worst = Math.max(worst, err / (1000 / hz));
          n++;
          expect(err, `${hz} Hz, ${air} ms, seed ${seed}`).toBeLessThanOrEqual(Math.max(30, 2.2 * (1000 / hz)));
        }
      }
    }
    console.log(`jump timing: ${n} jumps, worst error ${worst.toFixed(2)} readings`);
  });

  it('at 100 Hz (the apps on the Speeltuin) times a jump about twice as finely as at 50 Hz', () => {
    const worst = (hz: number) => {
      let w = 0;
      for (let seed = 1; seed <= 40; seed++)
        for (const air of [250, 450, 700, 1000]) {
          const got = run([[9.8, 600], [16, 90], [1.2, air], [30, 50], [9.8, 600]], hz, 0.8, seed, 0.3);
          expect(got.length, `${hz} Hz, ${air} ms, seed ${seed}`).toBe(1);
          w = Math.max(w, Math.abs(got[0] - air));
        }
      return w;
    };
    const at50 = worst(50);
    const at100 = worst(100);
    expect(at100).toBeLessThanOrEqual(12); // about one hundredth of a second
    expect(at100).toBeLessThan(at50);
  });

  it('times a phone dropped on a bed and a standing hop', () => {
    const drop = run([[9.8, 600], [0.2, 319], [30, 40], [11, 60], [9.8, 600]], 60, 0.4, 3)[0];
    expect(Math.abs(drop - 319)).toBeLessThan(25);
    const hop = run([[9.8, 600], [16, 80], [1.5, 400], [28, 50], [9.8, 600]], 60, 0.8, 4)[0];
    expect(Math.abs(hop - 400)).toBeLessThan(25);
  });

  it('is not fooled by walking, running, a bumpy bus, a phone picked up or put in a pocket', () => {
    const r = rng(9);
    const cycle = (lo: number, hi: number, ms: number, dip: number) => {
      const out: [number, number][] = [];
      for (let t = 0; t < 20_000; t += ms) out.push([hi, ms * 0.6], [lo, dip]);
      return out;
    };
    // 60 Hz (a web page) and 100 Hz (the apps on the Speeltuin)
    for (const hz of [60, 100]) {
      expect(run(cycle(7, 15, 520, 90), hz, 1.2, 1), `walking ${hz} Hz`).toEqual([]);
      expect(run(cycle(3.0, 28, 330, 110), hz, 1.5, 2), `running ${hz} Hz`).toEqual([]); // flight phases are ~110 ms
      expect(run(cycle(4.2, 17, 260, 150), hz, 1.2, 3), `bus ${hz} Hz`).toEqual([]); // a bad road
      const sensor: [number, number][] = [[9.8, 1000], [14, 150], [6, 120], [11, 200], [9.8, 400]]; // picked up
      expect(run(sensor, hz, 0.6, 4), `picked up ${hz} Hz`).toEqual([]);
      // phone put down on a table: it brakes softly, never weightless
      expect(run([[9.8, 500], [7.5, 200], [11, 80], [9.8, 800]], hz, 0.3, 5), `put down ${hz} Hz`).toEqual([]);
    }
    expect(r()).toBeGreaterThan(0);
  });

  it('never calls skiing a jump: 300 s of carving, bumps and unweighting', () => {
    const r = rng(77);
    for (let trial = 0; trial < 30; trial++) {
      const pieces: [number, number][] = [];
      for (let t = 0; t < 10_000; ) {
        // loaded in the turn, then unweighted at the change of edge: dips towards 4.8–6.5, not free fall
        const load = 11 + r() * 8;
        const ms1 = 250 + r() * 400;
        const dip = 4.8 + r() * 1.7;
        const ms2 = 100 + r() * 250;
        pieces.push([load, ms1], [dip, ms2]);
        if (r() < 0.3) pieces.push([22 + r() * 18, 30 + r() * 40]); // a bump
        t += ms1 + ms2;
      }
      const hz = [30, 50, 60, 100][trial % 4];
      expect(run(pieces, hz, 1.5, trial + 1, 0.3), `trial ${trial}, ${hz} Hz`).toEqual([]);
    }
  });
});
