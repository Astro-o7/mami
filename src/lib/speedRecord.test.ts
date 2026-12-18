import { describe, expect, it } from 'vitest';
import { speedRecordNews } from './speedRecord';
import type { DaySummary } from './tracker/types';

const day = (date: string, kmh: number, extra: Partial<DaySummary> = {}) => ({ date, maxSpeed: kmh / 3.6, ...extra }) as DaySummary;

describe('a new personal top speed', () => {
  const days = { '2027-01-10': day('2027-01-10', 64), '2027-01-11': day('2027-01-11', 70) };

  it('is news when it beats every earlier day by a whole km/h', () => {
    expect(speedRecordNews(day('2027-01-12', 72), days, 0)).toEqual({ kmh: 72, was: 70 });
  });
  it('is not news when level, or only a fraction faster', () => {
    expect(speedRecordNews(day('2027-01-12', 70.4), days, 0)).toBeNull();
  });
  it('the first day sets the bar instead of breaking it', () => {
    expect(speedRecordNews(day('2027-01-10', 64), {}, 0)).toBeNull();
  });
  it('is told once per number, again only when it goes up', () => {
    expect(speedRecordNews(day('2027-01-12', 72), days, 72)).toBeNull();
    expect(speedRecordNews(day('2027-01-12', 74), days, 72)).toEqual({ kmh: 74, was: 70 });
  });
  it('a simulated day neither breaks nor sets a record', () => {
    expect(speedRecordNews(day('2027-01-12', 90, { simulated: true }), days, 0)).toBeNull();
    expect(speedRecordNews(day('2027-01-12', 72), { ...days, '2027-01-09': day('2027-01-09', 99, { simulated: true }) }, 0)).toEqual({ kmh: 72, was: 70 });
  });
  it('later days do not count as before', () => {
    // replaying the 11th with a later, faster day already stored: only the 10th is "before"
    expect(speedRecordNews(day('2027-01-11', 66), { ...days, '2027-01-12': day('2027-01-12', 90) }, 0)).toEqual({ kmh: 66, was: 64 });
  });
});
