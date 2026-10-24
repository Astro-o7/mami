import { haversine, projectOnPath } from '../geo';
import { pisteLines, resort } from '../../data/resort';
import { Kalman2D } from './kalman';
import type { RawFix, TrackPoint } from './types';

const MAX_ACC = 40; // ignore fixes worse than this (m)
const MAX_SPEED = 42; // 151 km/h — anything faster is a GPS glitch
const LIFT_RANGE = 35;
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
 * accuracy gate → teleport rejection → Kalman smoothing → Doppler speed → altitude smoothing.
 */
export class Recorder {
  private kf = new Kalman2D();
  private last?: TrackPoint;
  private lastRaw?: RawFix;
  private altEma: number | null = null;

  reset() {
    this.kf.reset();
    this.last = undefined;
    this.lastRaw = undefined;
    this.altEma = null;
  }

  push(f: RawFix): TrackPoint | null {
    if (!Number.isFinite(f.lat) || !Number.isFinite(f.lng) || f.acc > MAX_ACC) return null;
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

    const k = this.kf.update(f.t, f.lat, f.lng, f.acc, f.speed, f.heading);

    // Doppler speed is the gold standard; fall back to the filter's estimate.
    let v = f.speed != null && f.speed >= 0 ? f.speed : k.speed;
    if (v > MAX_SPEED) v = prev ? prev.v : 0;

    if (f.alt != null) this.altEma = this.altEma == null ? f.alt : this.altEma * 0.8 + f.alt * 0.2;

    const p: TrackPoint = {
      t: f.t,
      lat: +k.lat.toFixed(6),
      lng: +k.lng.toFixed(6),
      alt: Math.round((this.altEma ?? prev?.alt ?? 0) * 10) / 10,
      v: Math.round(v * 100) / 100,
      acc: Math.round(f.acc)
    };
    tagPoint(p);
    this.last = p;
    return p;
  }
}
