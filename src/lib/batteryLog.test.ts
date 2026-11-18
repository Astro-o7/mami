import { beforeEach, describe, expect, it } from 'vitest';
import { addBatterySamples, batterySamples, batteryUse, clearBatteryLog, type BatterySample } from './batteryLog';

const T0 = new Date(2027, 0, 12, 8, 30).getTime();
const H = 3_600_000;

describe('battery use per ski day', () => {
  beforeEach(() => clearBatteryLog());

  it('a plain day: 92% → 60% over 8 hours is 4%/h', () => {
    const s: BatterySample[] = Array.from({ length: 33 }, (_, i) => [T0 + (i * 8 * H) / 32, 92 - i, 0]);
    s[s.length - 1] = [T0 + 8 * H, 60, 2];
    const u = batteryUse(s)!;
    expect(u.startLevel).toBe(92);
    expect(u.endLevel).toBe(60);
    expect(u.used).toBe(32);
    expect(u.hours).toBeCloseTo(8, 5);
    expect(u.perHour).toBeCloseTo(4, 5);
    expect(u.charged).toBe(false);
  });

  it('a power bank at lunch: the charging hour is left out and the day says it charged', () => {
    const s: BatterySample[] = [
      [T0, 80, 0],
      [T0 + 3 * H, 65, 1], // plugged in
      [T0 + 4 * H, 85, 0], // unplugged
      [T0 + 7 * H, 70, 2]
    ];
    const u = batteryUse(s)!;
    expect(u.used).toBe(30); // 15 + 15
    expect(u.hours).toBeCloseTo(6, 5);
    expect(u.perHour).toBeCloseTo(5, 5);
    expect(u.charged).toBe(true);
  });

  it('stopped and started again: the time in between does not count', () => {
    const s: BatterySample[] = [
      [T0, 90, 0],
      [T0 + 2 * H, 80, 2], // stopped; phone used for photos for an hour
      [T0 + 3 * H, 70, 0], // started again
      [T0 + 5 * H, 60, 2]
    ];
    const u = batteryUse(s)!;
    expect(u.used).toBe(20);
    expect(u.hours).toBeCloseTo(4, 5);
  });

  it('under half an hour of measuring says nothing rather than a wild guess', () => {
    expect(batteryUse([[T0, 90, 0], [T0 + 20 * 60_000, 89, 2]])).toBeNull();
    expect(batteryUse([[T0, 90, 0]])).toBeNull();
  });

  it('samples are kept per day, sorted, without duplicates', () => {
    addBatterySamples([[T0 + H, 85, 0], [T0, 90, 0], [T0 + H, 85, 0], [T0 + 26 * H, 70, 0]]);
    expect(batterySamples('2027-01-12')).toEqual([[T0, 90, 0], [T0 + H, 85, 0]]);
    expect(batterySamples('2027-01-13')).toEqual([[T0 + 26 * H, 70, 0]]);
  });

  it('nonsense levels are ignored', () => {
    addBatterySamples([[T0, 0, 0], [T0 + 1, 140, 0], [NaN, 50, 0]]);
    expect(batterySamples('2027-01-12')).toEqual([]);
  });
});
