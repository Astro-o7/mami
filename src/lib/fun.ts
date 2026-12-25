// The group games: lift buddies and the evening vote.
import { resort } from '../data/resort';
import type { MemberStats, VoteCat } from './backend/types';
import type { IconName } from '../components/icons';

export const hutName = (id: string) => resort.pois.find((p) => p.id === id)?.name ?? id;

// ---------- lift buddies ----------

const SAME_CHAIR = 25_000; // GPS-detected boarding times of people on one chair land within ~25 s

/** How often each pair of people rode a lift together. Keys are "uidA|uidB" (sorted). */
export function liftBuddies(stats: MemberStats[], since = 0): Map<string, number> {
  const rides: { uid: string; l: string; s: number }[] = [];
  for (const m of stats) for (const r of m.rides ?? []) if (r.s >= since) rides.push({ uid: m.uid, ...r });
  rides.sort((a, b) => a.s - b.s);
  const pairs = new Map<string, number>();
  for (let i = 0; i < rides.length; i++) {
    for (let j = i + 1; j < rides.length && rides[j].s - rides[i].s < SAME_CHAIR; j++) {
      const a = rides[i];
      const b = rides[j];
      if (a.uid === b.uid || a.l !== b.l) continue;
      const key = [a.uid, b.uid].sort().join('|');
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
  }
  return pairs;
}

// ---------- evening vote ----------

export const VOTE_CATS: { id: VoteCat; title: [string, string]; icon: IconName }[] = [
  { id: 'crash', title: ['Crash of the day', 'Valpartij van de dag'], icon: 'alert' },
  { id: 'style', title: ['Style of the day', 'Stijl van de dag'], icon: 'sparkle' },
  { id: 'mvp', title: ['MVP of the day', 'MVP van de dag'], icon: 'trophy' },
  // picks a clip, not a person; only there with the photos switched on and a clip that day
  { id: 'clip', title: ['Clip of the day', 'Clip van de dag'], icon: 'play' }
];
