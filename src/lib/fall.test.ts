import { describe, expect, it } from 'vitest';
import { judgeFall, STILL_MS } from './fall';

const T = 1_000_000;
/** fixes a second apart: speed v until the knock, then `after` */
function track(v: number, after: (s: number) => { v: number; d: number } | null, from = -20, to = 60) {
  const out = [];
  for (let s = from; s <= to; s++) {
    const a = s > 0 ? after(s) : { v, d: s * v };
    if (!a) continue;
    out.push({ t: T + s * 1000, lat: 46.86 + a.d / 111_320, lng: 12.8, v: a.v });
  }
  return out;
}

describe('fall detection', () => {
  const knock = { t: T, g: 4.2 };
  it('a knock at speed, then lying still for 40 s: a fall (also with the GPS quiet)', () => {
    expect(judgeFall(knock, track(12, () => ({ v: 0.2, d: 0 })), [], T + STILL_MS + 1000)).toBe('fall');
    expect(judgeFall(knock, track(12, () => null), [], T + STILL_MS + 1000)).toBe('fall');
  });
  it('waits until the 40 s are up', () => {
    expect(judgeFall(knock, track(12, () => ({ v: 0.2, d: 0 }), -20, 10), [], T + 10_000)).toBe('wait');
  });
  it('not a fall: skiing on after a landing, getting up and walking off, standing in a queue, on a lift', () => {
    expect(judgeFall(knock, track(12, (s) => ({ v: 11, d: s * 11 })), [], T + 60_000)).toBe('no');
    expect(judgeFall(knock, track(12, (s) => (s < 20 ? { v: 0.1, d: 0 } : { v: 1.6, d: (s - 20) * 1.6 })), [], T + 60_000)).toBe('no');
    expect(judgeFall(knock, track(0.3, () => ({ v: 0.2, d: 0 })), [], T + 60_000)).toBe('no');
    expect(judgeFall(knock, track(12, () => ({ v: 0.2, d: 0 })), [{ start: T - 5000, end: T + 300_000 }], T + 60_000)).toBe('no');
  });
  it('slowly sliding 30 m to a stop is fine, crawling 30 m after is not a fall', () => {
    expect(judgeFall(knock, track(12, (s) => ({ v: s < 4 ? 8 : 0.1, d: Math.min(s, 4) * 8 })), [], T + 60_000)).toBe('fall');
    expect(judgeFall(knock, track(12, (s) => ({ v: 1, d: s })), [], T + 60_000)).toBe('no');
  });
});
