import { describe, expect, it } from 'vitest';
import { flight, groundY, KICKERS, spin } from './park';

describe('park tracker', () => {
  it('fits an arc that lands on the snow after exactly the airtime', () => {
    const k = KICKERS.M;
    for (const ms of [400, 700, 1100]) {
      const f = flight(k, ms);
      const [x, y] = f.points[f.points.length - 1];
      expect(Math.abs(y - groundY(k, x))).toBeLessThan(0.02);
    }
  });

  it('longer airtime means faster, higher and further', () => {
    const a = flight(KICKERS.M, 600);
    const b = flight(KICKERS.M, 1000);
    expect(b.v).toBeGreaterThan(a.v);
    expect(b.height).toBeGreaterThan(a.height);
    expect(b.distance).toBeGreaterThan(a.distance);
    // a second in the air on a medium kicker clears the 6 m table
    expect(b.distance).toBeGreaterThan(6);
    expect(b.distance).toBeLessThan(12);
  });

  it('calls clear spins, not wobbles', () => {
    expect(spin(60)).toBe(0);
    expect(spin(170)).toBe(180);
    expect(spin(395)).toBe(360);
  });
});
