import { describe, expect, it } from 'vitest';
import { buddyCheck, type BuddyState } from './buddy';

const T = 1_700_000_000_000;
const me = { lat: 46.86, lng: 12.79, t: T };
const kid = (dM: number, t = T) => ({ uid: 'k', name: 'Lot B', color: '#fff', lat: 46.86 + dM / 111_320, lng: 12.79, speed: 0, activity: 'ski' as const, t });

describe('keep an eye on a buddy', () => {
  it('speaks up once when they get far, not again until they were close; quiet phones too', () => {
    let s = new Map<string, BuddyState>();
    const step = (d: number, t = T) => {
      const r = buddyCheck(s, ['k'], [kid(d, t)], { ...me, t: T }, T);
      s = r.next;
      return r.alerts.map((a) => a.kind);
    };
    expect(step(300)).toEqual([]);
    expect(step(900)).toEqual(['far']);
    expect(step(1200)).toEqual([]); // already said
    expect(step(600)).toEqual([]); // still far-ish: no new alert, no flapping
    expect(step(300)).toEqual([]); // back
    expect(step(900)).toEqual(['far']); // and away again
    expect(step(100, T - 16 * 60_000)).toEqual(['quiet']);
  });
  it('nothing for people you don’t watch, or when your own position is old', () => {
    expect(buddyCheck(new Map(), [], [kid(2000)], me, T).alerts).toEqual([]);
    expect(buddyCheck(new Map(), ['k'], [kid(2000)], { ...me, t: T - 10 * 60_000 }, T).alerts).toEqual([]);
  });
});
