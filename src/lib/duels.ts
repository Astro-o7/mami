// Duels: you challenge one crew member on one piste, for today. Whoever has the fastest
// top-to-bottom time on it today wins; times from earlier today count too, so a duel can be
// decided before the other one even saw it. The challenge travels in the challenger's own stats
// (no new collection, no new rules), the times in everyone's `today.times`.
import type { MemberStats } from './backend/types';

export interface Duel {
  id: string;
  /** who challenged */
  from: string;
  to: string;
  piste: string;
  date: string;
  /** when it was made */
  t: number;
}

/** a few a day is a game, more is spam */
export const MAX_DUELS_A_DAY = 3;

/** Today's duels you're in, either side, newest first. Declined ones (by you) are left out. */
export function duelsFor(stats: MemberStats[], me: string, date: string, declined: Set<string> = new Set()): Duel[] {
  const out: Duel[] = [];
  for (const s of stats)
    for (const d of s.duels ?? []) {
      if (d.date !== date || (d.from ?? s.uid) !== s.uid) continue; // only the challenger can say they challenged
      if (d.from !== me && d.to !== me) continue;
      if (d.to === me && declined.has(d.id)) continue;
      out.push(d);
    }
  return out.sort((a, b) => b.t - a.t);
}

export type Standing = { mine?: number; theirs?: number; lead: 'me' | 'them' | 'tie' | null };

/** Today's best times of both, and who's ahead. No time yet is no time, not a loss. */
export function standing(d: Duel, stats: MemberStats[], me: string): Standing {
  const other = d.from === me ? d.to : d.from;
  const time = (uid: string) => {
    const s = stats.find((x) => x.uid === uid);
    return s?.today?.date === d.date ? s.today.times?.[d.piste] : undefined;
  };
  const mine = time(me);
  const theirs = time(other);
  const lead = mine == null && theirs == null ? null : theirs == null ? 'me' : mine == null ? 'them' : mine < theirs ? 'me' : mine > theirs ? 'them' : 'tie';
  return { mine, theirs, lead };
}

/**
 * What to tell you about since last time: duels newly thrown at you, and duels where the other
 * one just went ahead of you. `seen` is what you've been told already (ids, and "id:lead").
 */
export function duelNews(duels: Duel[], stats: MemberStats[], me: string, seen: Set<string>) {
  const incoming = duels.filter((d) => d.to === me && !seen.has(d.id));
  const overtaken: { duel: Duel; s: Standing }[] = [];
  for (const d of duels) {
    const s = standing(d, stats, me);
    if (s.lead === 'them' && s.mine != null && !seen.has(`${d.id}:them:${s.theirs}`)) overtaken.push({ duel: d, s });
  }
  return { incoming, overtaken };
}
