import { describe, expect, it } from 'vitest';
import { crownHolders, crownNews } from './crowns';

const st = (uid: string, times: Record<string, [number, number]>) => ({
  uid,
  name: uid.toUpperCase(),
  bestTimeByPiste: Object.fromEntries(Object.entries(times).map(([p, [ms, t]]) => [p, { ms, t }])),
});

describe('crowns', () => {
  it('fastest full run wins, a tie goes to the first, sprints do not count', () => {
    const h = crownHolders([st('a', { '4a': [90_000, 2], 'seg:4a': [20_000, 1] }), st('b', { '4a': [90_000, 1], '1': [60_000, 1] })]);
    expect(h.get('4a')?.uid).toBe('b');
    expect(h.get('1')?.uid).toBe('b');
    expect(h.has('seg:4a')).toBe(false);
  });

  it('first look gives no news, later a won and a lost crown', () => {
    const before = [st('me', { '4a': [80_000, 1], '1': [70_000, 1] }), st('b', { '1': [65_000, 1] })];
    expect(crownNews(null, before, 'me')).toEqual({ now: ['4a'], won: [], lost: [] });
    const after = [st('me', { '4a': [80_000, 1], '1': [62_000, 3] }), st('b', { '1': [65_000, 1], '4a': [79_000, 4] })];
    const n = crownNews(['4a'], after, 'me')!;
    expect(n.won).toEqual(['1']);
    expect(n.lost).toEqual([{ piste: '4a', by: { uid: 'b', name: 'B', ms: 79_000, t: 4 } }]);
  });

  it('my own stats not loaded yet is no news', () => {
    expect(crownNews(['4a'], [st('b', { '4a': [1, 1] })], 'me')).toBeNull();
  });
});
