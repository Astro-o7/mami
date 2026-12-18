import { describe, expect, it } from 'vitest';
import { crewTopNews, speedRecordNews } from './speedRecord';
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

describe('a new crew top speed of the day', () => {
  const D = '2027-01-12';
  const m = (uid: string, kmh: number, date = D) => ({ uid, name: uid, today: { date, maxSpeed: kmh / 3.6 } });
  const prev = [m('suze', 62), m('giel', 58), m('me', 60)];

  it('is news when someone else goes a whole km/h past the top', () => {
    expect(crewTopNews(prev, [m('suze', 62), m('giel', 64), m('me', 60)], 'me', D, 0)).toEqual({ name: 'giel', kmh: 64, was: 62 });
  });
  it('is not news on the first snapshot, about yourself, or for a fraction', () => {
    expect(crewTopNews(null, prev, 'me', D, 0)).toBeNull();
    expect(crewTopNews(prev, [m('suze', 62), m('giel', 58), m('me', 70)], 'me', D, 0)).toBeNull();
    expect(crewTopNews(prev, [m('suze', 62.4), m('giel', 58), m('me', 60)], 'me', D, 0)).toBeNull();
  });
  it('is told once per number, and yesterday does not count', () => {
    expect(crewTopNews(prev, [m('suze', 62), m('giel', 64)], 'me', D, 64)).toBeNull();
    expect(crewTopNews(prev, [m('suze', 62), m('giel', 80, '2027-01-11')], 'me', D, 0)).toBeNull();
  });
});
