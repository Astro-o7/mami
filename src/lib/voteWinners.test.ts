// The evening vote's winners: people per category, and the clip of the day won by its filmer.
import { describe, expect, it } from 'vitest';
import { voteWinners } from '../components/Games';

const d = '2027-01-12';
describe('voteWinners', () => {
  it('picks the most voted person, and the clip of the day goes to whoever filmed it', () => {
    const votes = [
      { date: d, picks: { mvp: 'ann', clip: 'p1' } },
      { date: d, picks: { mvp: 'ann', clip: 'p1' } },
      { date: d, picks: { mvp: 'bo', clip: 'p2' } },
      { date: '2027-01-11', picks: { mvp: 'bo' } }
    ];
    const w = voteWinners(votes, d, [{ id: 'p1', by: 'cas' }, { id: 'p2', by: 'ann' }]);
    expect(w.mvp).toEqual({ uid: 'ann', n: 2 });
    expect(w.clip).toEqual({ uid: 'cas', n: 2, photo: 'p1' });
  });

  it('a deleted clip wins nothing', () => {
    expect(voteWinners([{ date: d, picks: { clip: 'gone' } }], d, []).clip).toBeUndefined();
  });
});
