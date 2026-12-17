// Turn analysis on made-up sensor data: a skier linking turns with the phone in any position in
// a pocket, with noise and wobble; and what must not count (schussing, a chairlift, walking).
import { describe, expect, it } from 'vitest';
import { leanOf, turnDetector, turnStats, type DayTurn, type Turn, judgeTurn } from './turns';

const G = 9.81;
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
type V = [number, number, number];
/** a random rotation: the phone sits in the pocket any way round */
function rotation(r: () => number): (v: V) => V {
  const [a, b, c] = [r() * 6.283, r() * 6.283, r() * 6.283];
  const rx = (v: V): V => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)];
  const ry = (v: V): V => [v[0] * Math.cos(b) + v[2] * Math.sin(b), v[1], -v[0] * Math.sin(b) + v[2] * Math.cos(b)];
  const rz = (v: V): V => [v[0] * Math.cos(c) - v[1] * Math.sin(c), v[0] * Math.sin(c) + v[1] * Math.cos(c), v[2]];
  return (v) => rz(ry(rx(v)));
}

/**
 * A skier at speed v (m/s): `rate(t)` is the rate of turn around up (rad/s, + = left). In a
 * turn the force through you is gravity plus v·rate sideways. Readings at `hz`, with noise.
 */
function ski(o: { secs: number; v: number; rate: (t: number) => number; hz?: number; seed?: number; noise?: number; wobble?: number }) {
  const r = rng(o.seed ?? 1);
  const rot = rotation(r);
  const det = turnDetector();
  const turns: Turn[] = [];
  const hz = o.hz ?? 25;
  const noise = o.noise ?? 1.2;
  const wobble = o.wobble ?? 0.3;
  for (let t = 0; t < o.secs * 1000; t += 1000 / hz + (r() - 0.5) * 4) {
    const w = o.rate(t / 1000);
    // skier frame: x forward, y left, z up
    const f = rot([0, o.v * w, G]);
    const g = rot([0, 0, w]);
    const n = () => (r() - 0.5) * 2;
    const got = det(t, f[0] + n() * noise, f[1] + n() * noise, f[2] + n() * noise, g[0] + n() * wobble, g[1] + n() * wobble, g[2] + n() * wobble);
    if (got) turns.push(got);
  }
  return turns;
}

/** linked turns: `period` s for a left and a right, peak rate `peak`, left ones `leftHarder`× as hard */
const linked = (period: number, peak: number, leftHarder = 1) => (t: number) => {
  const s = Math.sin((2 * Math.PI * t) / period);
  return s * peak * (s > 0 ? leftHarder : 1);
};

describe('turn analysis', () => {
  it('counts linked turns, left and right, with the phone any way round', () => {
    for (let seed = 1; seed <= 20; seed++) {
      // 30 s of carving at 12 m/s, a left and a right every 2.4 s
      const turns = ski({ secs: 30, v: 12, rate: linked(2.4, 1.4), seed });
      expect(turns.length, `seed ${seed}`).toBeGreaterThanOrEqual(23);
      expect(turns.length, `seed ${seed}`).toBeLessThanOrEqual(25);
      // they alternate, starting with a left one
      expect(turns[0].dir).toBe(1);
      for (let i = 1; i < turns.length; i++) expect(turns[i].dir, `seed ${seed} turn ${i}`).toBe(-turns[i - 1].dir);
      // each half of the cycle: about 1.2 s and close to the real change of direction
      for (const x of turns) {
        expect(x.ms).toBeGreaterThan(800);
        expect(x.ms).toBeLessThan(1300);
      }
    }
  });

  it('reads the lean from the load: harder turns lean further', () => {
    const at = (peak: number) => ski({ secs: 30, v: 12, rate: linked(2.4, peak), seed: 3 });
    const soft = turnStats(at(0.8).map((x) => ({ ...x, v: 12 })) as DayTurn[])!;
    const hard = turnStats(at(1.6).map((x) => ({ ...x, v: 12 })) as DayTurn[])!;
    expect(hard.lean).toBeGreaterThan(soft.lean + 15);
    // the real peak lean of the hard one: atan(12 · 1.6 / g) ≈ 63°; the average over the turn is lower
    expect(hard.lean).toBeGreaterThan(35);
    expect(hard.lean).toBeLessThan(63);
    expect(Math.max(...at(1.6).map((x) => x.peak))).toBeGreaterThan(1.9);
  });

  it('sees that left turns are harder than right ones', () => {
    const turns = ski({ secs: 40, v: 12, rate: linked(2.4, 1.0, 1.5), seed: 5 }).map((x) => ({ ...x, v: 12 })) as DayTurn[];
    const st = turnStats(turns)!;
    expect(st.leanLeft).toBeGreaterThan(st.leanRight + 8);
    expect(st.symmetry).toBeLessThan(85);
    const even = turnStats(ski({ secs: 40, v: 12, rate: linked(2.4, 1.2), seed: 5 }).map((x) => ({ ...x, v: 12 })) as DayTurn[])!;
    expect(even.symmetry).toBeGreaterThan(90);
    expect(even.score).toBeGreaterThan(st.score);
  });

  it('works out the turn radius from speed and rate of turn', () => {
    // rate 1.0 rad/s peak at 12 m/s: about 12–19 m over a turn
    const st = turnStats(ski({ secs: 30, v: 12, rate: linked(2.4, 1.0), seed: 7 }).map((x) => ({ ...x, v: 12 })) as DayTurn[])!;
    expect(st.radius).toBeGreaterThan(9);
    expect(st.radius).toBeLessThan(25);
    expect(st.rhythm).toBeGreaterThan(80);
  });

  it('counts nothing schussing, on a swinging chairlift or walking', () => {
    for (let seed = 1; seed <= 10; seed++) {
      expect(ski({ secs: 60, v: 15, rate: () => 0, seed, noise: 3, wobble: 0.5 }), `schuss ${seed}`).toEqual([]);
      // a chair swings and the cable turns gently at a tower
      expect(ski({ secs: 60, v: 4, rate: (t) => 0.2 * Math.sin(t * 2.5) + (t > 30 && t < 34 ? 0.15 : 0), seed, noise: 1.5 }), `chair ${seed}`).toEqual([]);
      // walking: the phone rocks quickly at every step
      expect(ski({ secs: 60, v: 1.3, rate: (t) => 0.35 * Math.sin(t * 2 * Math.PI * 1.8), seed, noise: 4, wobble: 0.4 }), `walk ${seed}`).toEqual([]);
    }
  });

  it('a slow sensor (15 Hz) still counts the turns', () => {
    const turns = ski({ secs: 30, v: 10, rate: linked(3, 1.2), hz: 15, seed: 2 });
    expect(turns.length).toBeGreaterThanOrEqual(18);
    expect(turns.length).toBeLessThanOrEqual(20);
  });

  it('turns load into lean the textbook way', () => {
    expect(leanOf(1)).toBe(0);
    expect(Math.round(leanOf(Math.SQRT2))).toBe(45);
    expect(Math.round(leanOf(2))).toBe(60);
    expect(turnStats([])).toBeNull();
  });
});

describe('judgeTurn: the GPS has to back a turn', () => {
  const turn = { t: 100_000, dir: 1 as const, ms: 1000, deg: 70, lean: 35, peak: 1.2 };
  const at = (v: number, extra = {}) => [{ t: 98_500, v, ...extra }, { t: 99_500, v, ...extra }];
  it('keeps a turn at skiing speed, with that speed', () => {
    expect(judgeTurn(turn, at(9))).toEqual({ ...turn, v: 9 });
  });
  it('drops it when slow, with no GPS, on a lift line or during a lift ride', () => {
    expect(judgeTurn(turn, at(2))).toBeNull();
    expect(judgeTurn(turn, [])).toBeNull();
    expect(judgeTurn(turn, at(5, { lf: 'x' }))).toBeNull();
    expect(judgeTurn(turn, at(5, { lf: 'x', pi: 'p' }))).not.toBeNull();
    expect(judgeTurn(turn, at(9), { lifts: [{ start: 50_000, end: 98_000 }] })).toBeNull();
  });
});

describe('turnStats: the average and the hardest turn', () => {
  it('picks the turn with the most lean, and averages the rest', () => {
    const mk = (lean: number, peak: number, dir: 1 | -1): DayTurn => ({ t: lean, dir, ms: 1000, deg: 60, lean, peak, v: 10 });
    const st = turnStats([mk(30, 1.15, 1), mk(44, 1.4, -1), mk(32, 1.5, 1), mk(28, 1.1, -1)])!;
    expect(st.max.lean).toBe(44);
    expect(st.max.dir).toBe(-1);
    expect(st.maxG).toBe(1.5);
    expect(st.avg).toMatchObject({ deg: 60, ms: 1000, v: 10, lean: 33.5 });
    expect(st.max.radius).toBe(Math.round(10 / (Math.PI / 3)));
  });
});
