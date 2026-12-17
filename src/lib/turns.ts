// Turn analysis from the motion sensors, the way a phone in a pocket can measure it.
//  - Which way and how far you turn: the gyroscope's rotation around "up". Up is the average
//    of the accelerometer over a few seconds (left and right turns pull it to each side in turn,
//    so it settles on the slope's normal). How the phone sits in the pocket doesn't matter.
//  - How hard you turn: the strength of the acceleration. In a turn you feel more than your
//    weight; that load says how far you lean: load = 1/cos(lean), so 1.4 g ≈ 45°, 2 g = 60°.
//    That is the lean of the force through you, not of your knees or hips: a phone can't see
//    whether you angulate or incline, nobody's phone can.
// The same detector runs in Java (Android) and Swift (iPhone), line for line; the iPhone
// self-test feeds both the same readings and compares.

const G = 9.81;
const GRAVITY_TAU = 3000; // ms: "up" is the accelerometer averaged over this
const SMOOTH_TAU = 250; // ms: the rotation and the load, smoothed over this
const ON = 0.5; // rad/s (≈ 29°/s): turning from here
const OFF = 0.25; // rad/s: the turn is over below this (or when it turns the other way)
const MIN_MS = 350;
const MAX_MS = 4000;
const MIN_DEG = 20;
const MAX_DEG = 300;

export interface Turn {
  /** end of the turn, sensor clock (ms) */
  t: number;
  /** 1 = left, -1 = right */
  dir: 1 | -1;
  ms: number;
  /** how far the direction changed, degrees */
  deg: number;
  /** lean of the force through you, degrees (from the average load in the turn) */
  lean: number;
  /** the highest load in the turn, g */
  peak: number;
}

/** load (g) → lean of the force, degrees */
export const leanOf = (load: number) => (Math.atan(Math.sqrt(Math.max(0, load * load - 1))) * 180) / Math.PI;

/**
 * Feed it each reading: time (ms), acceleration including gravity (m/s², the way Android
 * reports it: +9.81 upwards at rest) and rotation rate (rad/s). Returns a turn when one ends.
 */
export function turnDetector() {
  let last = -1; // time of the previous reading
  let gx = 0;
  let gy = 0;
  let gz = 0; // "up", from the accelerometer
  let w = 0; // smoothed rotation around up, rad/s (+ = left)
  let load = 1; // smoothed load, g
  // the turn in progress
  let dir = 0;
  let t0 = 0;
  let heading = 0; // rad
  let sumLoad = 0;
  let n = 0;
  let peak = 0;

  const end = (now: number): Turn | null => {
    const ms = now - t0;
    const deg = (Math.abs(heading) * 180) / Math.PI;
    const d = dir;
    const mean = n > 0 ? sumLoad / n : 1;
    const top = peak;
    dir = 0;
    if (ms < MIN_MS || ms > MAX_MS || deg < MIN_DEG || deg > MAX_DEG) return null;
    return { t: now, dir: d > 0 ? 1 : -1, ms: Math.round(ms), deg: Math.round(deg), lean: Math.round(leanOf(mean) * 10) / 10, peak: Math.round(top * 100) / 100 };
  };

  return (t: number, ax: number, ay: number, az: number, wx: number, wy: number, wz: number): Turn | null => {
    if (last < 0) {
      last = t;
      gx = ax;
      gy = ay;
      gz = az;
      return null;
    }
    const dt = Math.min(200, Math.max(0, t - last));
    last = t;
    if (dt === 0) return null;
    const kg = dt / (GRAVITY_TAU + dt);
    gx += (ax - gx) * kg;
    gy += (ay - gy) * kg;
    gz += (az - gz) * kg;
    const gn = Math.sqrt(gx * gx + gy * gy + gz * gz);
    if (gn < 1) return null; // falling, or no sensor yet
    const ks = dt / (SMOOTH_TAU + dt);
    w += ((wx * gx + wy * gy + wz * gz) / gn - w) * ks;
    load += (Math.sqrt(ax * ax + ay * ay + az * az) / G - load) * ks;

    let out: Turn | null = null;
    if (dir !== 0 && (Math.abs(w) < OFF || Math.sign(w) !== dir)) out = end(t);
    if (dir === 0 && Math.abs(w) >= ON) {
      dir = Math.sign(w);
      t0 = t;
      heading = 0;
      sumLoad = 0;
      n = 0;
      peak = 0;
    }
    if (dir !== 0) {
      heading += (w * dt) / 1000;
      sumLoad += load;
      n++;
      if (load > peak) peak = load;
      if (t - t0 > MAX_MS + 1000) dir = 0; // circling on a chair, a phone on a turntable: not a turn
    }
    return out;
  };
}

export interface DayTurn {
  /** end of the turn, ms (wall clock) */
  t: number;
  dir: 1 | -1;
  ms: number;
  deg: number;
  lean: number;
  peak: number;
  /** GPS speed during the turn, m/s */
  v: number;
}

export interface TurnStats {
  count: number;
  left: number;
  right: number;
  /** average lean, degrees */
  lean: number;
  leanLeft: number;
  leanRight: number;
  /** 100 = left and right turns lean just as far */
  symmetry: number;
  /** 100 = every turn as long as the next */
  rhythm: number;
  /** average turn radius, m (speed / rate of turn) */
  radius: number;
  /** 0–100: lean, rhythm and symmetry together */
  score: number;
  /** the average turn: how far round, how long, how fast, its radius (m) */
  avg: { deg: number; ms: number; v: number; radius: number; lean: number; peak: number };
  /** the hardest turn (most lean), with its radius */
  max: DayTurn & { radius: number };
  /** the most g-force in any turn */
  maxG: number;
}

/** A turn's radius from its speed and rate of turn, m. */
export const radiusOf = (x: { v: number; ms: number; deg: number }) => (x.v * x.ms) / 1000 / ((Math.max(1, x.deg) * Math.PI) / 180);

/** below this GPS speed it wasn't a ski turn (walking, a queue, a slow traverse) */
export const MIN_TURN_SPEED = 4;

/**
 * Was it a ski turn? Like a jump, the GPS track has to back it: a fix during the turn at
 * skiing speed, and not on a lift. The turn keeps that speed (for its radius).
 */
export function judgeTurn(x: Turn, pts: readonly { t: number; v: number; lf?: string; pi?: string }[], day?: { lifts: { start: number; end: number }[] }): DayTurn | null {
  const start = x.t - x.ms;
  if (day?.lifts.some((l) => x.t >= l.start - 5000 && start <= l.end + 5000)) return null;
  let sum = 0;
  let n = 0;
  let lift = false;
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    if (p.t < start - 2000) break;
    if (p.t > x.t + 2000) continue;
    sum += p.v;
    n++;
    if (p.lf && !p.pi) lift = true;
  }
  if (!n) return null;
  const v = sum / n;
  if (v < MIN_TURN_SPEED || (lift && v < 6)) return null;
  return { t: x.t, dir: x.dir, ms: x.ms, deg: x.deg, lean: x.lean, peak: x.peak, v: Math.round(v * 10) / 10 };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** The turns of a run (or a day) summed up; null with too few turns to say anything. */
export function turnStats(turns: readonly DayTurn[]): TurnStats | null {
  if (turns.length < 4) return null;
  const L = turns.filter((x) => x.dir === 1);
  const R = turns.filter((x) => x.dir === -1);
  const lean = mean(turns.map((x) => x.lean));
  const leanLeft = mean(L.map((x) => x.lean));
  const leanRight = mean(R.map((x) => x.lean));
  const symmetry = L.length && R.length ? Math.max(0, 100 - (Math.abs(leanLeft - leanRight) / Math.max(leanLeft, leanRight, 1)) * 100) : 0;
  const ds = turns.map((x) => x.ms);
  const m = mean(ds);
  const cv = Math.sqrt(mean(ds.map((d) => (d - m) ** 2))) / m;
  const rhythm = Math.max(0, Math.min(100, 100 - cv * 150));
  const radius = mean(turns.map(radiusOf));
  const leanScore = Math.max(0, Math.min(100, ((lean - 10) / 45) * 100)); // 10° nothing, 55° all
  const score = Math.round(0.5 * leanScore + 0.25 * rhythm + 0.25 * symmetry);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const max = turns.reduce((b, x) => (x.lean > b.lean || (x.lean === b.lean && x.peak > b.peak) ? x : b));
  const avg = { deg: Math.round(mean(turns.map((x) => x.deg))), ms: Math.round(m), v: r1(mean(turns.map((x) => x.v))), radius: Math.round(radius), lean: r1(lean), peak: Math.round(mean(turns.map((x) => x.peak)) * 100) / 100 };
  const maxG = Math.max(...turns.map((x) => x.peak));
  return { count: turns.length, left: L.length, right: R.length, lean: r1(lean), leanLeft: r1(leanLeft), leanRight: r1(leanRight), symmetry: Math.round(symmetry), rhythm: Math.round(rhythm), radius: Math.round(radius), score, avg, max: { ...max, radius: Math.round(radiusOf(max)) }, maxG };
}
