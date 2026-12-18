import { toXY, fromXY } from '../geo';

/**
 * Constant-velocity Kalman filter, one independent 2-state filter per axis in local metres.
 * Position noise comes from the reported accuracy; Doppler velocity (speed + heading) is fused
 * when available, which is what makes phone GPS speed trustworthy at 80+ km/h.
 */
class Axis {
  x = 0;
  v = 0;
  // covariance
  p00 = 1e4;
  p01 = 0;
  p11 = 1e2;

  predict(dt: number, q: number) {
    this.x += this.v * dt;
    const dt2 = dt * dt;
    const p00 = this.p00 + dt * (2 * this.p01 + dt * this.p11) + (q * dt2 * dt2) / 4;
    const p01 = this.p01 + dt * this.p11 + (q * dt2 * dt) / 2;
    const p11 = this.p11 + q * dt2;
    this.p00 = p00;
    this.p01 = p01;
    this.p11 = p11;
  }

  updatePos(z: number, r: number) {
    const s = this.p00 + r;
    const k0 = this.p00 / s;
    const k1 = this.p01 / s;
    const y = z - this.x;
    this.x += k0 * y;
    this.v += k1 * y;
    const p00 = (1 - k0) * this.p00;
    const p01 = (1 - k0) * this.p01;
    const p11 = this.p11 - k1 * this.p01;
    this.p00 = p00;
    this.p01 = p01;
    this.p11 = p11;
  }

  updateVel(z: number, r: number) {
    const s = this.p11 + r;
    const k0 = this.p01 / s;
    const k1 = this.p11 / s;
    const y = z - this.v;
    this.x += k0 * y;
    this.v += k1 * y;
    const p00 = this.p00 - k0 * this.p01;
    const p01 = (1 - k1) * this.p01;
    const p11 = (1 - k1) * this.p11;
    this.p00 = p00;
    this.p01 = p01;
    this.p11 = p11;
  }
}

export class Kalman2D {
  private ex = new Axis();
  private ny = new Axis();
  private t = 0;
  private refLat = 0;
  /** process noise: expected acceleration variance (m/s²)² — skiers turn hard */
  constructor(private q = 9) {}

  reset() {
    this.t = 0;
  }

  update(t: number, lat: number, lng: number, acc: number, speed: number | null, heading: number | null, sacc?: number | null) {
    if (!this.t) this.refLat = lat;
    const [x, y] = toXY(lat, lng, this.refLat);
    const r = Math.max(acc, 2) ** 2;
    if (!this.t || t - this.t > 30_000) {
      this.ex = new Axis();
      this.ny = new Axis();
      this.ex.x = x;
      this.ny.x = y;
      this.ex.p00 = this.ny.p00 = r;
    } else {
      const dt = (t - this.t) / 1000;
      this.ex.predict(dt, this.q);
      this.ny.predict(dt, this.q);
      this.ex.updatePos(x, r);
      this.ny.updatePos(y, r);
    }
    if (speed != null && heading != null && !Number.isNaN(heading) && speed >= 0) {
      const h = (heading * Math.PI) / 180;
      // Doppler is good to about half a metre a second under open sky, worse when the fix is poor;
      // when the phone says how good this one is, believe it
      const rv = (sacc != null && sacc > 0 ? Math.max(0.3, sacc) : Math.max(0.5, acc / 20)) ** 2;
      this.ex.updateVel(speed * Math.sin(h), rv);
      this.ny.updateVel(speed * Math.cos(h), rv);
    }
    this.t = t;
    const [flat, flng] = fromXY(this.ex.x, this.ny.x, this.refLat);
    return { lat: flat, lng: flng, speed: Math.hypot(this.ex.v, this.ny.v) };
  }
}
