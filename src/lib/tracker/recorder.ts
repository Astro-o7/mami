import { haversine, projectOnPath } from '../geo';
import { pisteLines, resort } from '../../data/resort';
import { Kalman2D } from './kalman';
import type { RawFix, TrackPoint } from './types';

const MAX_ACC = 40; // ignore fixes worse than this (m)...
const MAX_ACC_DOPPLER = 120; // ...unless they are moving and carry a speed
/** Compass direction from one point to the next, degrees. */
function bearing(lat0: number, lng0: number, lat1: number, lng1: number) {
  const y = (lng1 - lng0) * Math.cos((lat0 * Math.PI) / 180);
  return ((Math.atan2(y, lat1 - lat0) * 180) / Math.PI + 360) % 360;
}
const MAX_SPEED = 42; // 151 km/h — anything faster is a GPS glitch
// Nobody on skis gains speed faster than this: gravity on a 45° slope is 6.9 m/s², and real
// pistes are far flatter. A Doppler reading that jumps up harder is a reflection, not a skier.
const MAX_GAIN = 7; // m/s²
const MAX_GRADE = Math.tan((42 * Math.PI) / 180);
const LIFT_RANGE = 35;

/**
 * Height of the ground (m) at a position, or null where unknown. GPS reports speed over the
 * map, flat; on a slope you travel further than the map shows. With the terrain under you
 * the real speed along the snow follows: flat speed × √(1 + grade²). On a 25° red that is 10%
 * more, which most speed apps simply miss.
 */
export type Terrain = (lat: number, lng: number) => number | null;
let terrain: Terrain | null = null;
export function setTerrain(t: Terrain | null) {
  terrain = t;
}

/** Slope of the ground along the direction of travel (rise over run), over a 30 m baseline. */
export function gradeAlong(t: Terrain, lat: number, lng: number, headingDeg: number): number {
  const h = (headingDeg * Math.PI) / 180;
  const dLat = (15 * Math.cos(h)) / 111_320;
  const dLng = (15 * Math.sin(h)) / (111_320 * Math.cos((lat * Math.PI) / 180));
  const a = t(lat - dLat, lng - dLng);
  const b = t(lat + dLat, lng + dLng);
  if (a == null || b == null) return 0;
  return Math.max(-MAX_GRADE, Math.min(MAX_GRADE, (b - a) / 30));
}
const PISTE_RANGE = 60;

/** Tags a point with the nearest lift and piste so day analysis never has to re-project. */
export function tagPoint(p: TrackPoint): TrackPoint {
  let best = LIFT_RANGE;
  for (const l of resort.lifts) {
    const pr = projectOnPath(p.lat, p.lng, l.path);
    if (pr.dist < best) {
      best = pr.dist;
      p.lf = l.id;
      p.la = pr.along;
    }
  }
  best = PISTE_RANGE;
  for (const s of resort.pistes) {
    // `pa` is progress along the main line; on a side branch it stays unset
    pisteLines(s).forEach((line, k) => {
      const pr = projectOnPath(p.lat, p.lng, line);
      if (pr.dist < best) {
        best = pr.dist;
        p.pi = s.id;
        p.pa = k === 0 ? pr.along : undefined;
      }
    });
  }
  return p;
}

/**
 * Turns noisy raw fixes into clean track points:
 * accuracy gate → teleport rejection → Kalman smoothing → Doppler speed (slope-corrected, with
 * a position-only speed alongside to check it) → height from the terrain.
 */
export class Recorder {
  private kf = new Kalman2D();
  private last?: TrackPoint;
  private lastRaw?: RawFix;
  private altEma: number | null = null;
  /** last speed over the map, before the slope correction */
  private flat: number | null = null;
  /** the last few good raw fixes, for a speed worked out from positions alone (see `vp`) */
  private ring: RawFix[] = [];

  reset() {
    this.kf.reset();
    this.last = undefined;
    this.lastRaw = undefined;
    this.altEma = null;
    this.flat = null;
    this.ring = [];
  }

  /**
   * Speed from raw positions only, over the last 3–8 seconds: independent of the Doppler speed,
   * so a record can be checked against it. Null when the fixes are too poor or too far apart.
   */
  private positionSpeed(f: RawFix): number | null {
    if (f.acc > 20) return null;
    this.ring.push(f);
    while (this.ring.length && f.t - this.ring[0].t > 8000) this.ring.shift();
    // the newest fix that is at least 3 s old: a short window, so a real peak isn't averaged away
    let a: RawFix | undefined;
    for (let i = this.ring.length - 1; i >= 0; i--) if (f.t - this.ring[i].t >= 3000) {
      a = this.ring[i];
      break;
    }
    if (!a) return null;
    return haversine(a.lat, a.lng, f.lat, f.lng) / ((f.t - a.t) / 1000);
  }

  push(f: RawFix): TrackPoint | null {
    // In a train or under trees the position gets vague (50–100 m) while the Doppler speed stays
    // good, so a moving fix with a speed is kept; the Kalman filter weighs its position by its accuracy
    const vague = f.acc > MAX_ACC && f.acc <= MAX_ACC_DOPPLER && f.speed != null && f.speed >= 1;
    if (!Number.isFinite(f.lat) || !Number.isFinite(f.lng) || (f.acc > MAX_ACC && !vague)) return null;
    const prev = this.last;
    const raw = this.lastRaw;
    if (prev && raw) {
      if (f.t <= prev.t) return null;
      // Compare raw against raw: the smoothed position overshoots in fast, sharp turns.
      const dt = (f.t - raw.t) / 1000;
      const jump = haversine(raw.lat, raw.lng, f.lat, f.lng);
      // A jump is only plausible if accuracy circles could explain it.
      if (dt < 30 && jump / dt > MAX_SPEED && jump > f.acc + raw.acc) return null;
      if ((f.t - prev.t) / 1000 > 120) this.kf.reset();
    }
    this.lastRaw = f;

    const k = this.kf.update(f.t, f.lat, f.lng, f.acc, f.speed, f.heading, f.sacc);

    // Doppler speed is the gold standard; fall back to the filter's estimate.
    let v = f.speed != null && f.speed >= 0 ? f.speed : k.speed;
    if (v > MAX_SPEED) v = this.flat ?? 0;
    // a jump up that gravity can't explain is capped at what it can (slowing down is never capped:
    // a fall or a hockey stop is real)
    if (this.flat != null && prev) {
      const dt = (f.t - prev.t) / 1000;
      if (dt > 0 && dt < 5) v = Math.min(v, this.flat + MAX_GAIN * dt);
    }
    this.flat = v;
    let vp = this.positionSpeed(f);
    if (vp != null && vp > MAX_SPEED) vp = null;
    // from speed over the map to speed along the snow
    let along = 1;
    if (terrain && v > 2) {
      const heading = f.heading != null && !Number.isNaN(f.heading) ? f.heading : prev ? bearing(prev.lat, prev.lng, k.lat, k.lng) : null;
      if (heading != null) along = Math.hypot(1, gradeAlong(terrain, k.lat, k.lng, heading));
    }
    v *= along;
    if (vp != null) vp *= along;

    // Height: GPS altitude wanders 10–20 m, so on the mountain the ground under the (filtered)
    // position is far better. A skier is on the snow, and on a chair the ground below still
    // gives the right height difference. Off the elevation grid: smoothed GPS altitude.
    if (f.alt != null) this.altEma = this.altEma == null ? f.alt : this.altEma * 0.8 + f.alt * 0.2;
    const ground = terrain ? terrain(k.lat, k.lng) : null;

    const p: TrackPoint = {
      t: f.t,
      lat: +k.lat.toFixed(6),
      lng: +k.lng.toFixed(6),
      alt: Math.round((ground ?? this.altEma ?? prev?.alt ?? 0) * 10) / 10,
      v: Math.round(v * 100) / 100,
      acc: Math.round(f.acc)
    };
    if (vp != null) p.vp = Math.round(vp * 100) / 100;
    if (f.sacc != null && f.sacc > 0) p.sa = Math.round(f.sacc * 10) / 10;
    tagPoint(p);
    this.last = p;
    return p;
  }
}
