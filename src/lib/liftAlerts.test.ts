import { describe, expect, it } from 'vitest';
import { liftNews } from './liftAlerts';
import type { LiftStatus } from './backend/types';

const st = (lift: string, state: LiftStatus['state'], t: number, extra: Partial<LiftStatus> = {}): LiftStatus => ({ lift, date: '2027-01-12', state, by: 'joris', byName: 'Joris de Vries', how: 'report', t, ...extra });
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

describe('last ride', () => {
  const at = (h: number, m: number) => new Date(2027, 0, 12, h, m);
  const times: Record<string, string> = { steinermandl: '16:00', faschingalm: '16:00', schoberkopfl: '15:45' };
  const of = (id: string) => times[id];

  it('warns per time slot within the window, once', async () => {
    const { dueLastRides } = await import('./liftAlerts');
    const due = dueLastRides(['steinermandl', 'faschingalm', 'schoberkopfl'], of, 15, at(15, 47), () => false);
    expect([...due.entries()]).toEqual([['16:00', ['steinermandl', 'faschingalm']]]); // 15:45 has passed
    expect(dueLastRides(['schoberkopfl'], of, 15, at(15, 35), () => false).get('15:45')).toEqual(['schoberkopfl']);
    expect(dueLastRides(['schoberkopfl'], of, 15, at(15, 35), () => true).size).toBe(0);
    expect(dueLastRides(['schoberkopfl'], of, 15, at(15, 20), () => false).size).toBe(0);
  });
});
