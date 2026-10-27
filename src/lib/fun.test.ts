import { describe, expect, it } from 'vitest';
import { bingoLines, liftBuddies } from './fun';
import { hutVisits } from './tracker/analyze';
import { resort } from '../data/resort';
import type { MemberStats } from './backend/types';
import type { TrackPoint } from './tracker/types';

const member = (uid: string, rides: { l: string; s: number }[]) => ({ uid, rides }) as unknown as MemberStats;

describe('lift buddies', () => {
  it('pairs people who boarded the same lift within seconds', () => {
    const pairs = liftBuddies([
      member('a', [{ l: 'steinermandl', s: 1_000_000 }, { l: 'faschingalm', s: 2_000_000 }]),
      member('b', [{ l: 'steinermandl', s: 1_008_000 }, { l: 'faschingalm', s: 2_300_000 }]),
      member('c', [{ l: 'bidner', s: 1_004_000 }])
    ]);
    expect(pairs.get('a|b')).toBe(1); // same chair; the Faschingalm rides were 5 min apart
    expect(pairs.has('a|c')).toBe(false); // different lift
  });
});

describe('bingo', () => {
  it('counts rows, columns and diagonals', () => {
    expect(bingoLines([0, 1, 2])).toBe(0);
    expect(bingoLines([0, 1, 2, 3])).toBe(1);
    expect(bingoLines([0, 5, 10, 15, 3, 7, 11])).toBe(2); // diagonal + right column
  });
});

describe('hut visits', () => {
  const hut = resort.pois.find((p) => p.kind === 'hut')!;
  const at = (t: number, v: number, near = true): TrackPoint => ({ t, lat: near ? hut.pos[0] : hut.pos[0] + 0.01, lng: hut.pos[1], alt: 2000, v, acc: 10 });

  it('finds a lunch stop of at least 10 minutes, across GPS gaps', () => {
    const pts = [at(0, 8, false), at(60_000, 0.3), at(300_000, 0.1), /* gap indoors */ at(1_500_000, 0.2), at(1_560_000, 9, false)];
    const v = hutVisits(pts);
    expect(v).toHaveLength(1);
    expect(v[0].id).toBe(hut.id);
  });

  it('ignores skiing past a hut', () => {
    expect(hutVisits([at(0, 10), at(5000, 11), at(10_000, 12)])).toHaveLength(0);
  });
});


describe('live activity', async () => {
  const { currentActivity } = await import('./tracker/analyze');
  const { tagPoint } = await import('./tracker/recorder');
  const { liftById } = await import('../data/resort');
  const { pathLength, pointAlong } = await import('./geo');

  it('says "lift" a minute into a long chair ride', () => {
    const lift = liftById.get('steinermandl')!;
    const pts: TrackPoint[] = [];
    for (let s = 0; s <= 60; s++) {
      const [lat, lng] = pointAlong(lift.path, Math.min(pathLength(lift.path), s * 4.5));
      pts.push(tagPoint({ t: s * 1000, lat, lng, alt: 1850 + s * 1.5, v: 4.5, acc: 5 }));
    }
    expect(currentActivity(pts)).toBe('lift');
  });
});

describe('speed by age', async () => {
  const { speedOn, store } = await import('./store');
  const year = new Date().getFullYear();
  const as = (birthYear: number | undefined, showSpeed?: boolean) => {
    store.set((s) => ({ me: { uid: 'u', name: 'U', color: '#fff', birthYear }, settings: { ...s.settings, showSpeed } }));
    return speedOn();
  };

  it('is off by default above 25, on for younger people and when unknown', () => {
    expect(as(year - 55)).toBe(false);
    expect(as(year - 26)).toBe(false);
    expect(as(year - 25)).toBe(true);
    expect(as(year - 17)).toBe(true);
    expect(as(undefined)).toBe(true);
  });

  it('follows the setting when someone changes it', () => {
    expect(as(year - 55, true)).toBe(true);
    expect(as(year - 17, false)).toBe(false);
  });
});
