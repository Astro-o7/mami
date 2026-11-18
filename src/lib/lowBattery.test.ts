import { describe, expect, it } from 'vitest';
import { lowBatteryTip } from './lowBattery';

describe('2D tip on a low battery', () => {
  it('below 50% on battery: suggest 2D', () => expect(lowBatteryTip({ level: 46, charging: false })).toBe(true));
  it('at 50% or more: no tip', () => expect(lowBatteryTip({ level: 50, charging: false })).toBe(false));
  it('charging: no tip, however low', () => expect(lowBatteryTip({ level: 12, charging: true })).toBe(false));
});
