import type { IconName } from '../components/icons';
import { useEffect, useState } from 'react';

export interface Weather {
  temp: number;
  code: number;
  wind: number;
  snowToday: number;
  min: number;
  max: number;
  days: { date: string; code: number; min: number; max: number; snow: number }[];
}

// Open-Meteo, free and keyless. Queried at the Steinermandl plateau (~2,000 m).
const URL =
  'https://api.open-meteo.com/v1/forecast?latitude=46.8685&longitude=12.7795&elevation=2000' +
  '&current=temperature_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,snowfall_sum' +
  '&timezone=Europe%2FVienna&forecast_days=5';

export function weatherIcon(code: number): IconName {
  if (code === 0) return 'sun';
  if (code <= 2) return 'partly';
  if (code === 3) return 'cloud';
  if (code <= 48) return 'fog';
  if (code <= 67 || (code >= 80 && code <= 82)) return 'cloudRain';
  if (code <= 77 || code === 85 || code === 86) return 'cloudSnow';
  return 'storm';
}

let cache: { at: number; w: Weather } | null = null;

export function useWeather() {
  const [w, setW] = useState<Weather | null>(cache?.w ?? null);
  useEffect(() => {
    if (import.meta.env.VITE_EMBED === '1') return;
    if (cache && Date.now() - cache.at < 20 * 60_000) return;
    fetch(URL)
      .then((r) => r.json())
      .then((j) => {
        const wx: Weather = {
          temp: j.current.temperature_2m,
          code: j.current.weather_code,
          wind: j.current.wind_speed_10m,
          snowToday: j.daily.snowfall_sum[0],
          min: j.daily.temperature_2m_min[0],
          max: j.daily.temperature_2m_max[0],
          days: j.daily.time.map((d: string, i: number) => ({
            date: d,
            code: j.daily.weather_code[i],
            min: j.daily.temperature_2m_min[i],
            max: j.daily.temperature_2m_max[i],
            snow: j.daily.snowfall_sum[i]
          }))
        };
        cache = { at: Date.now(), w: wx };
        setW(wx);
      })
      .catch(() => {});
  }, []);
  return w;
}
