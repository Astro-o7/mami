import { describe, expect, it } from 'vitest';
import { duelNews, duelsFor, standing, type Duel } from './duels';
import type { MemberStats } from './backend/types';

const date = '2027-01-12';
const st = (uid: string, times?: Record<string, number>, duels?: Duel[], day = date) =>
  ({ uid, name: uid, today: times ? { date: day, times } : undefined, duels }) as unknown as MemberStats;
const duel = (id: string, from: string, to: string, piste = 'faschingalm', d = date): Duel => ({ id, from, to, piste, date: d, t: 1 });

describe('duels', () => {
  it('finds today’s duels you are in, from the challenger’s own stats only', () => {
    const stats = [st('ann', {}, [duel('a1', 'ann', 'me'), duel('a2', 'ann', 'bo'), duel('old', 'ann', 'me', 'x', '2027-01-11')]), st('bo', {}, [duel('fake', 'ann', 'me')]), st('me', {}, [duel('m1', 'me', 'bo')])];
    expect(duelsFor(stats, 'me', date).map((d) => d.id).sort()).toEqual(['a1', 'm1']);
    expect(duelsFor(stats, 'me', date, new Set(['a1'])).map((d) => d.id)).toEqual(['m1']); // declined
  });

  it('the fastest time today leads; no time is no time', () => {
    const d = duel('a1', 'ann', 'me');
    expect(standing(d, [st('ann', { faschingalm: 95_000 }), st('me', { faschingalm: 99_000 })], 'me')).toEqual({ mine: 99_000, theirs: 95_000, lead: 'them' });
    expect(standing(d, [st('ann', {}), st('me', { faschingalm: 99_000 })], 'me').lead).toBe('me');
    expect(standing(d, [st('ann', {}), st('me', {})], 'me').lead).toBe(null);
    // yesterday's times don't count
    expect(standing(d, [st('ann', { faschingalm: 80_000 }, [], '2027-01-11'), st('me', { faschingalm: 99_000 })], 'me').lead).toBe('me');
  });

  it('tells you once about a new challenge and once per time that beats yours', () => {
    const d = duel('a1', 'ann', 'me');
    const stats = [st('ann', { faschingalm: 95_000 }), st('me', { faschingalm: 99_000 })];
    const n = duelNews([d], stats, 'me', new Set());
    expect(n.incoming.map((x) => x.id)).toEqual(['a1']);
    expect(n.overtaken.length).toBe(1);
    const again = duelNews([d], stats, 'me', new Set(['a1', 'a1:them:95000']));
    expect(again.incoming.length + again.overtaken.length).toBe(0);
  });
});
