// Auto mode only wakes up near the mountain: at home, at work or on the way the GPS stays off.
// Where you are is asked coarsely (the phone's last known position, cell towers or wifi), never
// with the GPS itself.
import { haversine } from './geo';
import { resort } from '../data/resort';
import { isAndroidApp, isIosApp, lastLocationIos, nativeLocationAllowed } from './power';

/** Auto mode starts within this distance of the resort. */
export const NEAR_KM = 30;
/** A standby that finds itself further than this stops (a little more, so the edge doesn't flap). */
export const FAR_KM = 35;
/** How often to look again while away. */
export const RECHECK_MS = 10 * 60_000;

export type Coarse = { lat: number; lng: number; t: number } | null;

export function resortCenter(): [number, number] {
  const [[a, b], [c, d]] = resort.bounds;
  return [(a + c) / 2, (b + d) / 2];
}

export function kmFromResort(lat: number, lng: number): number {
  const [la, lo] = resortCenter();
  return haversine(lat, lng, la, lo) / 1000;
}

/** The phone's rough position, without a question to the person and without switching the GPS on. */
async function coarsePosition(): Promise<Coarse> {
  if (isIosApp()) return lastLocationIos();
  if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
  // only when location is already allowed, so no pop-up at home
  if (isAndroidApp()) {
    if (!(await nativeLocationAllowed())) return null;
  } else {
    try {
      const p = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
      if (!p || p.state !== 'granted') return null;
    } catch {
      return null;
    }
  }
  return new Promise((done) =>
    navigator.geolocation.getCurrentPosition(
      (p) => done({ lat: p.coords.latitude, lng: p.coords.longitude, t: p.timestamp }),
      () => done(null),
      { enableHighAccuracy: false, maximumAge: 3 * 3600_000, timeout: 20_000 }
    )
  );
}

let getPos: () => Promise<Coarse> = coarsePosition;
/** for tests */
export function setCoarseSource(f: (() => Promise<Coarse>) | null) {
  getPos = f ?? coarsePosition;
  last = null;
}

let last: { at: number; near: boolean | null } | null = null;

/**
 * true: within 30 km of the resort; false: further; null: unknown (no position to be had).
 * Asked at most once every 10 minutes; in between the last answer counts.
 */
export async function nearResort(now = Date.now()): Promise<boolean | null> {
  if (last && now - last.at < RECHECK_MS) return last.near;
  last = { at: now, near: last?.near ?? null }; // also stops a second ask while this one runs
  const p = await getPos().catch(() => null);
  last = { at: now, near: p ? kmFromResort(p.lat, p.lng) <= NEAR_KM : null };
  return last.near;
}

/** A real fix said we're far away: believe it for the next 10 minutes. */
export function markFar(now = Date.now()) {
  last = { at: now, near: false };
}
