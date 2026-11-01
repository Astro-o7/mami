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
