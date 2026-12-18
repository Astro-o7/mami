import { Capacitor, registerPlugin } from '@capacitor/core';
import type { RawFix } from './types';

export type GpsMode = 'active' | 'still';

export interface FixSource {
  stop(): void;
  /**
   * 'active': every fix (about 1 Hz). 'still': standing around (breakfast, lunch), so the OS only
   * wakes us once you've moved STILL_DISTANCE metres. The app sleeps in between.
   */
  setMode(mode: GpsMode): void;
}

/** In still mode the native plugin only reports after this much movement. */
export const STILL_DISTANCE = 40;

type OnFix = (f: RawFix) => void;
type OnError = (msg: string) => void;

interface CapWatcherLocation {
  latitude: number;
  longitude: number;
  accuracy: number;
  altitude: number | null;
  speed: number | null;
  bearing: number | null;
  time: number | null;
}

/**
 * Native background GPS when running inside the Capacitor shell (keeps tracking with the
 * phone in your pocket), otherwise the browser's Geolocation API.
 */
export async function startFixSource(onFix: OnFix, onError: OnError): Promise<FixSource> {
  if (Capacitor.getPlatform() === 'ios') return iosSource(onFix, onError);
  if (Capacitor.isNativePlatform()) {
    const BG = registerPlugin<{
      addWatcher(o: object, cb: (l?: CapWatcherLocation, e?: { message: string }) => void): Promise<string>;
      removeWatcher(o: { id: string }): Promise<void>;
    }>('BackgroundGeolocation');
    const watch = (distanceFilter: number) =>
      BG.addWatcher({ backgroundTitle: 'Mami is tracking your ski day', backgroundMessage: 'Snow happy together', requestPermissions: true, stale: false, distanceFilter }, (l, e) => {
        if (e) return onError(e.message);
        if (l) onFix({ t: l.time ?? Date.now(), lat: l.latitude, lng: l.longitude, alt: l.altitude, acc: l.accuracy, speed: l.speed, heading: l.bearing });
      });
    let id = await watch(0);
    let mode: GpsMode = 'active';
    return {
      stop: () => void BG.removeWatcher({ id }),
      setMode(m) {
        if (m === mode) return;
        mode = m;
        // add the new watcher before removing the old one, so iOS never sees a moment without
        // one and suspends the app
        void watch(m === 'still' ? STILL_DISTANCE : 0).then((next) => {
          const old = id;
          id = next;
          void BG.removeWatcher({ id: old });
        });
      }
    };
  }

  if (!('geolocation' in navigator)) {
    onError('This device has no GPS access.');
    return { stop() {}, setMode() {} };
  }
  // Browsers have no distance filter. Standing still, accept cached positions up to 20 s old so
  // the browser can batch; low-accuracy (network) positions would be too coarse to notice you
  // walking off.
  const watch = (m: GpsMode) =>
    navigator.geolocation.watchPosition(
      (p) =>
        onFix({
          t: p.timestamp,
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          alt: p.coords.altitude,
          acc: p.coords.accuracy,
          speed: p.coords.speed,
          heading: p.coords.heading
        }),
      (e) => onError(e.code === e.PERMISSION_DENIED ? 'denied' : e.code === e.TIMEOUT ? 'timeout' : 'unavailable'), // the screen words it
      m === 'active' ? { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 } : { enableHighAccuracy: true, maximumAge: 20_000, timeout: 120_000 }
    );
  let id = watch('active');
  let mode: GpsMode = 'active';
  return {
    stop: () => navigator.geolocation.clearWatch(id),
    setMode(m) {
      if (m === mode) return;
      mode = m;
      navigator.geolocation.clearWatch(id);
      id = watch(m);
    }
  };
}

interface IosFix {
  t: number;
  lat: number;
  lng: number;
  acc: number;
  alt: number | null;
  speed: number | null;
  heading: number | null;
  sacc?: number | null;
}

/**
 * iOS: Mami's own location manager (MamiPower), one for both the live feed and the journal on
 * disk that fills the gaps while iOS keeps the page asleep. Still mode is the same manager with a
 * 40 m distance filter, so the GPS really rests.
 */
async function iosSource(onFix: OnFix, onError: OnError): Promise<FixSource> {
  const P = registerPlugin<{
    startFixes(o: { still: boolean }): Promise<void>;
    setFixMode(o: { still: boolean }): Promise<void>;
    stopFixes(): Promise<void>;
    addListener(e: 'fix', cb: (f: IosFix) => void): Promise<{ remove(): Promise<void> }>;
    addListener(e: 'fixError', cb: (e: { message: string }) => void): Promise<{ remove(): Promise<void> }>;
  }>('MamiPower');
  const subs = [
    await P.addListener('fix', (f) => onFix({ t: f.t, lat: f.lat, lng: f.lng, alt: f.alt, acc: f.acc, speed: f.speed, heading: f.heading, sacc: f.sacc })),
    await P.addListener('fixError', (e) => onError(e.message))
  ];
  await P.startFixes({ still: false });
  return {
    stop() {
      void P.stopFixes();
      for (const s of subs) void s.remove();
    },
    setMode(m) {
      void P.setFixMode({ still: m === 'still' });
    }
  };
}
