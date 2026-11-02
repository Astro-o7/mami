import { locale } from './i18n';

const R = 6_371_008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Local equirectangular projection in metres around a reference latitude — accurate to <0.1% over a ski area. */
export function toXY(lat: number, lng: number, refLat: number): [number, number] {
  return [rad(lng) * R * Math.cos(rad(refLat)), rad(lat) * R];
}

export function fromXY(x: number, y: number, refLat: number): [number, number] {
  return [((y / R) * 180) / Math.PI, ((x / (R * Math.cos(rad(refLat)))) * 180) / Math.PI];
}

export interface Projection {
  /** distance from the point to the polyline, metres */
  dist: number;
  /** distance along the polyline to the closest point, metres */
  along: number;
  /** total polyline length, metres */
  length: number;
}

/** Closest point on a polyline of [lat, lng, ...] vertices. */
export function projectOnPath(lat: number, lng: number, path: readonly (readonly number[])[]): Projection {
  const [px, py] = toXY(lat, lng, lat);
  let best = Infinity;
  let bestAlong = 0;
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = toXY(path[i - 1][0], path[i - 1][1], lat);
    const [bx, by] = toXY(path[i][0], path[i][1], lat);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
    const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    const segLen = Math.sqrt(len2);
    if (d < best) {
      best = d;
      bestAlong = acc + t * segLen;
    }
    acc += segLen;
  }
  return { dist: best, along: bestAlong, length: acc };
}

export function pathLength(path: readonly (readonly number[])[]): number {
  let d = 0;
  for (let i = 1; i < path.length; i++) d += haversine(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]);
  return d;
}

/** Point at a given distance along a polyline (used by the demo simulator). */
export function pointAlong(path: readonly (readonly number[])[], meters: number): [number, number, number] {
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    const seg = haversine(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]);
    if (acc + seg >= meters) {
      const t = seg ? (meters - acc) / seg : 0;
      const a = path[i - 1];
      const b = path[i];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * t];
    }
    acc += seg;
  }
  const last = path[path.length - 1];
  return [last[0], last[1], last[2] ?? 0];
}

export const kmh = (ms: number) => ms * 3.6;

/** Kilometres with the local decimal sign (3,2 in Dutch), whole numbers from 10 km. */
export function fmtKm(m: number): string {
  return m >= 10_000 ? Math.round(m / 1000).toLocaleString(locale()) : (m / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

export function fmtDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${m}m ${String(s % 60).padStart(2, '0')}s`;
}

export function fmtTime(t: number): string {
  return new Date(t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

/** Race time, e.g. 1:42.3 */
export function fmtRace(ms: number): string {
  const s = ms / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}
