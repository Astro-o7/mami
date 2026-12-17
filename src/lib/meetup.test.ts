import { describe, expect, it } from 'vitest';
import { etaMinutes, quickMeetups } from './meetup';

describe('quick meetups', () => {
  it('offers lunch at the next half hour at least 20 minutes away', () => {
    const q = quickMeetups(new Date(2027, 0, 12, 11, 50));
    const lunch = q.find((x) => x.title.startsWith('Lunch'))!;
    expect(new Date(lunch.at).getHours()).toBe(12);
    expect(new Date(lunch.at).getMinutes()).toBe(30);
  });

  it('drops what is over for the day', () => {
    const titles = quickMeetups(new Date(2027, 0, 12, 16, 0)).map((x) => x.title);
    expect(titles.some((x) => x.startsWith('Lunch'))).toBe(false);
    expect(titles.length).toBe(1); // only après-ski
  });

  it('estimates travel time', () => {
    expect(etaMinutes(300)).toBe(1);
    expect(etaMinutes(1500)).toBe(9);
  });
});

describe('travel time to a meetup', async () => {
  const { travelMinutes, etaMinutes } = await import('./meetup');
  const { haversine } = await import('./geo');
  const { resort } = await import('../data/resort');
  it('on the mountain it goes over pistes and lifts; in the valley it is the rough guess', () => {
    const z = resort.lifts.find((l) => l.id === 'zettersfeldbahn')!;
    const p = resort.lifts.find((l) => l.id === 'steinermandl')!;
    const from = { lat: z.path[0][0], lng: z.path[0][1], alt: z.path[0][2] };
    const to = { lat: p.path[p.path.length - 1][0], lng: p.path[p.path.length - 1][1] };
    // two lifts up take longer than the as-the-crow-flies guess
    expect(travelMinutes(from, to)).toBeGreaterThan(etaMinutes(haversine(from.lat, from.lng, to.lat, to.lng)));
    const amersfoort = { lat: 52.156, lng: 5.387 };
    expect(travelMinutes(amersfoort, { lat: 52.16, lng: 5.39 })).toBe(Math.max(1, etaMinutes(haversine(52.156, 5.387, 52.16, 5.39))));
  });
});
