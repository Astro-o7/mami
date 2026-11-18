// How much battery a ski day of measuring really cost. The Android app writes the level whenever
// it changes while measuring (about once per percent); the app adds one at the start and the end.
// A sample is [time, percent, state]: state 0 = on battery, 1 = charging, 2 = measuring stopped
// (the time until the next start is not counted: you may have used the phone for anything).
import { ls } from './safeStorage';

export type BatterySample = [number, number, number];
const KEY = 'mami.battery';
const KEEP_DAYS = 40;

const dayOf = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function load(): Record<string, BatterySample[]> {
  try {
    return JSON.parse(ls.get(KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/** Adds samples to their days (sorted, no duplicates) and keeps the last 40 days. */
export function addBatterySamples(samples: BatterySample[]) {
  if (!samples.length) return;
  const all = load();
  for (const s of samples) {
    if (!Number.isFinite(s[0]) || !(s[1] > 0 && s[1] <= 100)) continue;
    const d = dayOf(s[0]);
    const list = (all[d] ??= []);
    const same = list.findIndex((x) => x[0] === s[0]);
    if (same >= 0) list[same] = s;
    else list.push(s);
    list.sort((a, b) => a[0] - b[0]);
  }
  const days = Object.keys(all).sort();
  for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete all[d];
  ls.set(KEY, JSON.stringify(all));
}

export const batterySamples = (date: string): BatterySample[] => load()[date] ?? [];
export const clearBatteryLog = () => ls.remove(KEY);

export interface BatteryUse {
  startLevel: number;
  endLevel: number;
  /** hours measured on battery (charging and stopped times left out) */
  hours: number;
  /** percent used in those hours */
  used: number;
  perHour: number;
  charged: boolean;
}

/** The day's use: only stretches on battery while measuring count. Null with under 30 minutes. */
export function batteryUse(samples: BatterySample[]): BatteryUse | null {
  if (samples.length < 2) return null;
  let used = 0;
  let ms = 0;
  let charged = false;
  for (let i = 1; i < samples.length; i++) {
    const [ta, la, sa] = samples[i - 1];
    const [tb, lb] = samples[i];
    if (sa === 1) charged = true;
    if (sa !== 0) continue; // charging, or measuring had stopped
    ms += tb - ta;
    if (lb < la) used += la - lb;
    else if (lb > la) charged = true; // went up without us seeing the charger: don't count it
  }
  if (samples.some((s) => s[2] === 1)) charged = true;
  const hours = ms / 3_600_000;
  if (hours < 0.5) return null;
  return { startLevel: samples[0][1], endLevel: samples[samples.length - 1][1], hours, used, perHour: used / hours, charged };
}
