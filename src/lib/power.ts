// What a phone needs to keep measuring in a pocket: location allowed (precisely), and on
// Android no battery optimisation for Mami. The checks only report what can really be known.
import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = () => Capacitor.isNativePlatform();
export const isAndroidApp = () => Capacitor.getPlatform() === 'android';

const Power = registerPlugin<{
  status(): Promise<{ exempt: boolean; saver: boolean }>;
  request(): Promise<void>;
  saverSettings(): Promise<void>;
}>('MamiPower');
const BG = registerPlugin<{ openSettings(): Promise<void> }>('BackgroundGeolocation');

export type Check = 'ok' | 'todo' | 'unknown';

/** Is Mami exempt from battery optimisation, and is the phone's battery saver on? Android app only. */
export async function batteryStatus(): Promise<{ exempt: Check; saver: Check }> {
  if (!isAndroidApp()) return { exempt: 'unknown', saver: 'unknown' };
  try {
    const s = await Power.status();
    return { exempt: s.exempt ? 'ok' : 'todo', saver: s.saver ? 'todo' : 'ok' };
  } catch {
    return { exempt: 'unknown', saver: 'unknown' };
  }
}

/** Opens Android's own question "let Mami run in the background". */
export const askBatteryExemption = () => Power.request().catch(() => {});
export const openBatterySaver = () => Power.saverSettings().catch(() => {});
/** The app's page in the phone settings (location: always, precise). */
export const openAppSettings = () => BG.openSettings().catch(() => {});

/** Location permission as far as the browser will say. */
export async function locationStatus(): Promise<Check> {
  try {
    const p = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (!p) return 'unknown';
    return p.state === 'granted' ? 'ok' : p.state === 'denied' ? 'todo' : 'unknown';
  } catch {
    return 'unknown';
  }
}
