import { describe, expect, it } from 'vitest';
import { liftNews } from './liftAlerts';
import type { LiftStatus } from './backend/types';

const st = (lift: string, state: LiftStatus['state'], t: number, extra: Partial<LiftStatus> = {}): LiftStatus => ({ lift, date: '2027-01-12', state, by: 'bram', byName: 'Bram de Vries', how: 'report', t, ...extra });
const map = (...s: LiftStatus[]) => new Map(s.map((x) => [x.lift, x]));
const W = ['faschingalm', 'steinermandl'];

describe('lift alerts', () => {
  it('pings for a closed lift you watch, not for others or your own report', () => {
    expect(liftNews(map(), map(st('faschingalm', 'closed', 1)), 'me', W).map((n) => n.lift)).toEqual(['faschingalm']);
    expect(liftNews(map(), map(st('zettersfeldbahn', 'closed', 1)), 'me', W)).toEqual([]);
    expect(liftNews(map(), map(st('faschingalm', 'closed', 1, { by: 'me' })), 'me', W)).toEqual([]);
  });

  it('says when it runs again, and when a long queue is short again', () => {
    const was = map(st('steinermandl', 'stopped', 1, { queue: { s: 600, t: 1 } }));
    const now = map(st('steinermandl', 'open', 2, { queue: { s: 90, t: 2 } }));
    const news = liftNews(was, now, 'me', W);
    expect(news.map((n) => n.bad)).toEqual([false, false]);
    expect(news).toHaveLength(2);
  });

  it('pings once for a long queue', () => {
    const one = map(st('faschingalm', 'open', 5, { queue: { s: 660, t: 5 } }));
    expect(liftNews(map(), one, 'me', W)).toHaveLength(1);
    expect(liftNews(one, one, 'me', W)).toHaveLength(0);
  });
});
