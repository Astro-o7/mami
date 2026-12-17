import { describe, expect, it } from 'vitest';
import { resort } from '../data/resort';
import { homeCheck } from './homeward';

const at = (h: number, m: number) => new Date(2027, 0, 12, h, m);
const lift = (id: string) => resort.lifts.find((l) => l.id === id)!;

describe('on time home before the lifts close', () => {
  // the bottom of the Fasching lift: home is back up, over a lift
  const fasching = lift('faschingalm').path[0];
  const below = { lat: fasching[0], lng: fasching[1], alt: fasching[2] };
  it('warns with 20 min to spare, then when it is time to go; nothing early in the day', () => {
    const need = homeCheck(at(15, 50), below, '16:00')!.need;
    expect(need).toBeGreaterThan(3);
    expect(homeCheck(at(13, 0), below, '16:00')).toBeNull();
    expect(homeCheck(new Date(at(16, 0).getTime() - (need + 30) * 60_000), below, '16:00')).toBeNull();
    expect(homeCheck(new Date(at(16, 0).getTime() - (need + 15) * 60_000), below, '16:00')?.stage).toBe('soon');
    expect(homeCheck(new Date(at(16, 0).getTime() - (need + 3) * 60_000), below, '16:00')?.stage).toBe('now');
  });
  it('nothing when home is downhill from you', () => {
    const top = lift('steinermandl').path[lift('steinermandl').path.length - 1];
    const c = homeCheck(at(15, 55), { lat: top[0], lng: top[1], alt: top[2] }, '16:00');
    expect(c).toBeNull();
  });
});
