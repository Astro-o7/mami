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

describe('ghost race', async () => {
  const { armGhost, ghostStep } = await import('./ghost');
  const { store } = await import('./store');
  const { pathLength, pointAlong } = await import('./geo');

  it('starts at the top, tracks the gap and finishes', () => {
    const piste = resort.pistes.find((p) => p.id === 'mittelhang')!;
    const len = pathLength(piste.path);
    armGhost({ piste: piste.id, uid: 'x', name: 'Sanne', ms: 200_000 });
    // ski it at a steady pace that takes 150 s over the timed stretch: 50 s faster than the ghost
    const pace = (len * 0.76) / 150; // m/s
    let t = 0;
    for (let d = 0; d <= len; d += 5) {
      const [lat, lng] = pointAlong(piste.path, d);
      ghostStep({ t, lat, lng, alt: 2000, v: pace, acc: 5 });
      t += (5 / pace) * 1000;
      if (d > len * 0.5 && d < len * 0.52) expect(store.get().ghost!.gap!).toBeGreaterThan(10_000);
    }
    const g = store.get().ghost!;
    expect(g.phase).toBe('done');
    expect(Math.abs(g.result! - 150_000)).toBeLessThan(6000);
    expect(g.gap!).toBeGreaterThan(40_000);
  });
});
