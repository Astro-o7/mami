import { liftById, resort } from '../data/resort';
import type { IconName } from '../components/icons';
import type { MemberStats } from './backend/types';
import type { DaySummary } from './tracker/types';

export interface Achievement {
  id: string;
  title: string;
  desc: string;
  icon: IconName;
  group: 'Explorer' | 'Speed' | 'Endurance' | 'Social';
  /** progress 0..1 from lifetime stats (works for everyone in the group) */
  lifetime?: (s: MemberStats) => number;
  /** progress 0..1 from a single day (best day counts) */
  day?: (d: DaySummary) => number;
  /** progress from local flags (e.g. hosted a meetup) */
  flag?: string;
  flagTarget?: number;
}

const kmh = (ms: number) => ms * 3.6;
const ratio = (n: number, of: number) => Math.min(1, n / of);
const pistesOf = (f: (d: string) => boolean) => resort.pistes.filter((p) => f(p.difficulty));
const covered = (s: MemberStats, ids: string[]) => ids.filter((id) => (s.pisteCounts[id] ?? 0) > 0).length;

const blues = pistesOf((d) => d === 'blue').map((p) => p.id);
const reds = pistesOf((d) => d === 'red').map((p) => p.id);
const allPistes = resort.pistes.map((p) => p.id);
const allLifts = resort.lifts.filter((l) => l.kind !== 'gondola').map((l) => l.id);
const black = pistesOf((d) => d === 'black').map((p) => p.id);

const lift = (id: string) => liftById.get(id)?.name ?? id;

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-tracks', title: 'First Tracks', desc: 'Finish your first run', icon: 'ski', group: 'Explorer', lifetime: (s) => ratio(s.runs, 1) },
  { id: 'all-lifts', title: 'Lift Collector', desc: `Ride all ${allLifts.length} lifts`, icon: 'lift', group: 'Explorer', lifetime: (s) => ratio(allLifts.filter((id) => (s.liftCounts[id] ?? 0) > 0).length, allLifts.length) },
  { id: 'all-blues', title: 'Blue Crew', desc: `Ski all ${blues.length} blue pistes`, icon: 'mountain', group: 'Explorer', lifetime: (s) => ratio(covered(s, blues), blues.length) },
  { id: 'all-reds', title: 'Seeing Red', desc: `Ski all ${reds.length} red pistes`, icon: 'peak', group: 'Explorer', lifetime: (s) => ratio(covered(s, reds), reds.length) },
  { id: 'black', title: 'Into the Black', desc: `Ski black ${resort.pistes.find((p) => p.difficulty === 'black')?.label ?? ''}`, icon: 'descent', group: 'Explorer', lifetime: (s) => ratio(covered(s, black), black.length || 1) },
  { id: 'every-piste', title: 'Zettersfeld Complete', desc: `Ski every piste (${allPistes.length})`, icon: 'trophy', group: 'Explorer', lifetime: (s) => ratio(covered(s, allPistes), allPistes.length) },
  { id: 'anker-5', title: 'Anker Survivor', desc: `Ride the ${lift('schoberkopfl')} 5 times without falling off`, icon: 'flag', group: 'Explorer', lifetime: (s) => ratio(s.liftCounts['schoberkopfl'] ?? 0, 5) },
  { id: 'pannenkoek', title: 'Back to Basics', desc: `Take the ${lift('bidner')} (pizza mandatory)`, icon: 'kids', group: 'Explorer', lifetime: (s) => ratio(s.liftCounts['bidner'] ?? 0, 1) },
  { id: 'speed-50', title: 'Fast & Curious', desc: 'Hit 50 km/h', icon: 'gauge', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 50) },
  { id: 'speed-70', title: 'Speed Demon', desc: 'Hit 70 km/h', icon: 'bolt', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 70) },
  { id: 'early-bird', title: 'Early Bird', desc: 'First lift before 9:00', icon: 'sunrise', group: 'Endurance', day: (d) => (d.firstLift && new Date(d.firstLift).getHours() < 9 ? 1 : 0) },
  { id: 'vert-5k', title: 'Vertical Five', desc: '5,000 m down in one day', icon: 'descent', group: 'Endurance', day: (d) => ratio(d.vertical, 5000) },
  { id: 'challenger', title: 'Challenger', desc: 'Finish 3 daily challenges', icon: 'target', group: 'Social', flag: 'challenges', flagTarget: 3 },
  { id: 'host', title: 'Gatherer', desc: 'Organise a crew meetup', icon: 'megaphone', group: 'Social', flag: 'hosted' }
];

export function progressFor(stats: MemberStats, days: DaySummary[], flags: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of ACHIEVEMENTS) {
    let p = 0;
    if (a.lifetime) p = a.lifetime(stats);
    if (a.day) p = Math.max(p, ...days.map((d) => a.day!(d)), 0);
    if (a.flag) p = a.flag === 'rsvp3' ? ratio(flags.rsvp ?? 0, 3) : ratio(flags[a.flag] ?? 0, a.flagTarget ?? 1);
    out[a.id] = p;
  }
  return out;
}
