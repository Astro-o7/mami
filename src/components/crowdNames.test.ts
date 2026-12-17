import { describe, expect, it } from 'vitest';
import { crowdNames } from './Mountain3D';

const at = (x: number, y: number, o: Partial<{ nameW: number; me: boolean; t: number }> = {}) => ({ x, y, nameW: 60, k: 1, me: false, t: 0, ...o });

describe('crew names on the 3D map', () => {
  it('in a crowd only one name shows: you first, then whoever updated last', () => {
    expect(crowdNames([at(100, 100, { t: 1 }), at(120, 105, { t: 5 }), at(300, 100)])).toEqual([false, true, true]);
    expect(crowdNames([at(100, 100, { t: 9 }), at(110, 100, { me: true })])).toEqual([false, true]);
  });
  it('people side by side with room for both tags, or one above the other, keep their names', () => {
    expect(crowdNames([at(100, 100), at(170, 100)])).toEqual([true, true]);
    expect(crowdNames([at(100, 100), at(100, 140)])).toEqual([true, true]);
    // long names need more room
    expect(crowdNames([at(100, 100, { nameW: 110 }), at(170, 100, { nameW: 110 })])).toEqual([true, false]);
  });
});
