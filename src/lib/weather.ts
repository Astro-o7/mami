import type { IconName } from '../components/icons';
import { useEffect, useState } from 'react';
import { ls } from './safeStorage';

export interface Weather {
  /** at the top of the Peppo lift (2,214 m) */
  temp: number;
  code: number;
  wind: number;
  gusts: number;
  /** metres */
  visibility: number;
  /** at Zettersfeld (1,811 m) */
  baseTemp: number;
  /** snow on the ground, cm */
  depth: number;
  /** fresh snow, yesterday + today, cm */
  fresh: number;
  snowToday: number;
  min: number;
  max: number;
  days: { date: string; code: number; min: number; max: number; snow: number; wind: number }[];
  at: number;
}

// Open-Meteo, free and keyless. Two points in one call: the top and Zettersfeld itself.
const URL =
  'https://api.open-meteo.com/v1/forecast?latitude=46.8750,46.8631&longitude=12.7892,12.7907&elevation=2214,1811' +
  '&current=temperature_2m,weather_code,wind_speed_10m,wind_gusts_10m,visibility,snow_depth' +
  '&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum,wind_gusts_10m_max' +
  '&timezone=Europe%2FVienna&past_days=1&forecast_days=5';

export function weatherIcon(code: number): IconName {
  if (code === 0) return 'sun';
  if (code <= 2) return 'partly';
  if (code === 3) return 'cloud';
  if (code <= 48) return 'fog';
  if (code <= 67 || (code >= 80 && code <= 82)) return 'cloudRain';
  if (code <= 77 || code === 85 || code === 86) return 'cloudSnow';
  return 'storm';
}

/** Read the API answer (an array: top first, then Zettersfeld). Index 0 of daily is yesterday. */
export function parseWeather(j: unknown, now = Date.now()): Weather {
  const [top, base] = j as { current: Record<string, number>; daily: Record<string, number[]> & { time: string[] } }[];
  const d = top.daily;
  return {
    temp: top.current.temperature_2m,
    code: top.current.weather_code,
    wind: top.current.wind_speed_10m,
    gusts: top.current.wind_gusts_10m,
    visibility: top.current.visibility,
    baseTemp: base.current.temperature_2m,
    depth: Math.round((base.current.snow_depth ?? 0) * 100),
    fresh: Math.round((d.snowfall_sum[0] ?? 0) + (d.snowfall_sum[1] ?? 0)),
    snowToday: d.snowfall_sum[1] ?? 0,
    min: d.temperature_2m_min[1],
    max: d.temperature_2m_max[1],
    days: d.time.slice(1).map((date, i) => ({
      date,
      code: d.weather_code[i + 1],
      min: d.temperature_2m_min[i + 1],
      max: d.temperature_2m_max[i + 1],
      snow: d.snowfall_sum[i + 1],
      wind: d.wind_gusts_10m_max[i + 1]
    })),
    at: now
  };
}

/** Things worth a warning on the mountain. */
export function weatherWarnings(w: Weather): ('wind' | 'fog' | 'cold')[] {
  const out: ('wind' | 'fog' | 'cold')[] = [];
  if (w.gusts >= 60 || w.wind >= 45) out.push('wind');
  if (w.visibility < 300) out.push('fog');
  if (w.temp - 0.2 * w.wind <= -18) out.push('cold'); // rough wind chill
  return out;
}

const SAMPLE: Weather = (() => {
  const day = (i: number) => new Date(Date.now() + i * 86_400_000).toISOString().slice(0, 10);
  return {
    temp: -6, code: 71, wind: 28, gusts: 47, visibility: 2400, baseTemp: -2, depth: 85, fresh: 14, snowToday: 6, min: -9, max: -3,
    days: [71, 2, 0, 3, 73].map((code, i) => ({ date: day(i), code, min: -9 + i, max: -3 + i, snow: [6, 0, 0, 1, 12][i], wind: [47, 25, 18, 30, 55][i] })),
    at: Date.now()
  };
})();

const KEY = 'mami.weather';
// the last answer survives a restart, so the weather shows without reception too
let cache: Weather | null = (() => {
  try {
    return JSON.parse(ls.get(KEY) ?? 'null');
  } catch {
    return null;
  }
})();

export function useWeather() {
  const [w, setW] = useState<Weather | null>(cache);
  useEffect(() => {
    // the preview link can't reach the internet: show a sample day so the screens can be tried
    if (import.meta.env.VITE_EMBED === '1') return setW(SAMPLE);
    if (cache && Date.now() - cache.at < 20 * 60_000) return;
    fetch(URL)
      .then((r) => r.json())
      .then((j) => {
        const wx = parseWeather(j);
        cache = wx;
        ls.set(KEY, JSON.stringify(wx));
        setW(wx);
      })
      .catch(() => {});
  }, []);
  return w;
}
