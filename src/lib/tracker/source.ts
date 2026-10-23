import { Capacitor, registerPlugin } from '@capacitor/core';
import type { RawFix } from './types';

export interface FixSource {
  stop(): void;
}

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
 * phone in your pocket), otherwise the browser's high-accuracy Geolocation API.
 */
export async function startFixSource(onFix: OnFix, onError: OnError): Promise<FixSource> {
  if (Capacitor.isNativePlatform()) {
    const BG = registerPlugin<{
      addWatcher(o: object, cb: (l?: CapWatcherLocation, e?: { message: string }) => void): Promise<string>;
      removeWatcher(o: { id: string }): Promise<void>;
    }>('BackgroundGeolocation');
    const id = await BG.addWatcher(
      { backgroundTitle: 'Mami is tracking your ski day', backgroundMessage: 'Snow happy together ❄️', requestPermissions: true, stale: false, distanceFilter: 0 },
      (l, e) => {
        if (e) return onError(e.message);
        if (l) onFix({ t: l.time ?? Date.now(), lat: l.latitude, lng: l.longitude, alt: l.altitude, acc: l.accuracy, speed: l.speed, heading: l.bearing });
      }
    );
    return { stop: () => void BG.removeWatcher({ id }) };
  }

  if (!('geolocation' in navigator)) {
    onError('This device has no GPS access.');
    return { stop() {} };
  }
  const id = navigator.geolocation.watchPosition(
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
    (e) => onError(e.code === e.PERMISSION_DENIED ? 'Location permission denied — enable it in your browser settings.' : e.message),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30_000 }
  );
  return { stop: () => navigator.geolocation.clearWatch(id) };
}
