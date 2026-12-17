import { describe, expect, it } from 'vitest';
import { crewFeed } from './feed';

describe('crew feed', () => {
  it('lists what happened today, newest first, from real events only', () => {
    const day = new Date(2027, 0, 12).getTime();
    const at = (h: number, m = 0) => day + (h * 60 + m) * 60_000;
    const stats = [
      { uid: 'a', name: 'Suze B', color: '#7CC4FF', today: { date: '2027-01-12', firstLift: at(8, 52) } },
      { uid: 'me', name: 'Marijn', color: '#FF8FA3', today: { date: '2027-01-11', firstLift: at(9) - 86_400_000 } }
    ] as never;
    const jumps = [
      { id: '1', by: 'a', byName: 'Suze B', color: '#7CC4FF', t: at(10), date: '2027-01-12', airMs: 520, v: 9, deg: 0, kicker: '-' },
      { id: '2', by: 'a', byName: 'Suze B', color: '#7CC4FF', t: at(10, 5), date: '2027-01-12', airMs: 810, v: 9, deg: 0, kicker: 'M' }
    ] as never;
    const photos = [{ id: 'p', by: 'me', byName: 'Marijn', color: '#FF8FA3', t: at(11), data: '', caption: 'Top!' }] as never;
    const meetups = [{ id: 'm', kind: 'meetup', by: 'a', byName: 'Suze B', title: 'Lunch', createdAt: at(11, 30) }] as never;
    const lifts = [{ lift: 'schoberkopfl', date: '2027-01-12', state: 'closed', by: 'a', byName: 'Suze B', how: 'report', t: at(12) }] as never;
    const f = crewFeed({ date: '2027-01-12', me: 'me', stats, jumps, photos, meetups, lifts, sporty: true, dayStart: day });
    expect(f.map((x) => x.icon)).toEqual(['lift', 'pin', 'camera', 'park', 'lift']);
    expect(f[3].text).toContain('0.81'); // only her best jump of the day
    expect(f[2].text.startsWith('You')).toBe(true);
    expect(f.some((x) => x.uid === 'me' && x.icon === 'lift')).toBe(false); // yesterday's first lift isn't today's news
    // parents' view: no jumps
    expect(crewFeed({ date: '2027-01-12', me: 'me', stats, jumps, photos, meetups, lifts, sporty: false, dayStart: day }).some((x) => x.icon === 'park')).toBe(false);
  });
  it('piste reports from today, not yesterday', async () => {
    const { resort } = await import('../data/resort');
    const p = resort.pistes[0];
    const day = new Date(2027, 0, 12).getTime();
    const snow = [
      { piste: p.id, date: '2027-01-12', state: 'icy', by: 'a', byName: 'Suze B', t: day + 10 * 3600_000 },
      { piste: p.id, date: '2027-01-11', state: 'great', by: 'a', byName: 'Suze B', t: day - 3600_000 }
    ] as never;
    const f = crewFeed({ date: '2027-01-12', me: 'me', stats: [], jumps: [], photos: [], meetups: [], lifts: [], snow, sporty: true, dayStart: day });
    expect(f).toHaveLength(1);
    expect(f[0].icon).toBe('snow');
    expect(f[0].text).toContain(String(p.label ?? p.number));
    expect(f[0].text).toMatch(/icy|ijzig/);
  });
});
