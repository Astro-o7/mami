import { describe, expect, it } from 'vitest';
import { freshness, glideMs } from './live';

describe('live map', () => {
  it('ages a position: live, then faded, then old', () => {
    const now = 1_000_000_000;
    expect(freshness(now - 30_000, now)).toBe('live');
    expect(freshness(now - 5 * 60_000, now)).toBe('stale');
    expect(freshness(now - 30 * 60_000, now)).toBe('old');
  });
  it('glides over about the time between two updates, never for ages and not after a gap', () => {
    expect(glideMs(undefined, 5000)).toBe(1000);
    expect(glideMs(0, 22_000)).toBeCloseTo(19_800);
    expect(glideMs(0, 300)).toBe(800);
    expect(glideMs(0, 60_000)).toBe(20_000);
    expect(glideMs(0, 10 * 60_000)).toBe(0); // reconnect: snap
  });
});
