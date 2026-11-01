import { describe, expect, it } from 'vitest';
import { parseWeather, weatherWarnings } from './weather';

const loc = (temp: number, depth: number) => ({
  current: { temperature_2m: temp, weather_code: 73, wind_speed_10m: 52, wind_gusts_10m: 70, visibility: 180, snow_depth: depth },
  daily: {
    time: ['2027-01-11', '2027-01-12', '2027-01-13'],
    weather_code: [71, 73, 0],
    temperature_2m_max: [-2, -4, 1],
    temperature_2m_min: [-8, -10, -6],
    snowfall_sum: [9.4, 5.2, 0],
    wind_gusts_10m_max: [40, 70, 20]
  }
});

describe('weather', () => {
  it('reads the top and Zettersfeld from one answer', () => {
    const w = parseWeather([loc(-9, 0.6), loc(-4, 0.92)]);
    expect(w.temp).toBe(-9);
    expect(w.baseTemp).toBe(-4);
    expect(w.depth).toBe(92);
    expect(w.fresh).toBe(15); // yesterday + today
    expect(w.days[0].date).toBe('2027-01-12'); // yesterday is left out
    expect(w.max).toBe(-4);
  });

  it('warns about wind, fog and cold', () => {
    expect(weatherWarnings(parseWeather([loc(-9, 0.6), loc(-4, 0.92)]))).toEqual(['wind', 'fog', 'cold']);
  });
});
