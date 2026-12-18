// Crowns: who of the crew holds the fastest top-to-bottom time on each piste.
// The race times are already there (bestTimeByPiste); this only says who is on top,
// and what changed for you since last time: a crown won, or one taken from you.
import type { MemberStats } from './backend/types';
import { isSprint } from './segments';

type Times = Pick<MemberStats, 'uid' | 'name' | 'bestTimeByPiste'>;
export interface Crown {
  uid: string;
  name: string;
  ms: number;
  t: number;
}

/** Per piste, the crew's fastest full run. A tie goes to whoever did it first. */
export function crownHolders(stats: Times[]): Map<string, Crown> {
  const out = new Map<string, Crown>();
  for (const s of stats)
    for (const [piste, b] of Object.entries(s.bestTimeByPiste ?? {})) {
      if (isSprint(piste) || !(b.ms > 0)) continue;
      const cur = out.get(piste);
      if (!cur || b.ms < cur.ms || (b.ms === cur.ms && b.t < cur.t)) out.set(piste, { uid: s.uid, name: s.name, ms: b.ms, t: b.t });
    }
  return out;
}

export const myCrowns = (holders: Map<string, Crown>, me: string) => [...holders].filter(([, c]) => c.uid === me).map(([p]) => p);

/**
 * Compared with the crowns you held last time (null: never looked, so no news):
 * which you won and which someone took, with who and their time.
 * Your own stats missing from the list (not loaded yet) is no news either.
 */
export function crownNews(held: string[] | null, stats: Times[], me: string | undefined) {
  if (!me || !stats.some((s) => s.uid === me)) return null;
  const holders = crownHolders(stats);
  const now = myCrowns(holders, me);
  if (!held) return { now, won: [] as string[], lost: [] as { piste: string; by: Crown }[] };
  const won = now.filter((p) => !held.includes(p));
  const lost = held.filter((p) => !now.includes(p) && holders.get(p)).map((p) => ({ piste: p, by: holders.get(p)! }));
  return { now, won, lost };
}
