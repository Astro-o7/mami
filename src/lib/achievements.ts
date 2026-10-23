import { resort } from '../data/resort';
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
}

const kmh = (ms: number) => ms * 3.6;
const ratio = (n: number, of: number) => Math.min(1, n / of);
const pistesOf = (f: (d: string) => boolean) => resort.pistes.filter((p) => f(p.difficulty));
const covered = (s: MemberStats, ids: string[]) => ids.filter((id) => (s.pisteCounts[id] ?? 0) > 0).length;

const blues = pistesOf((d) => d === 'blue').map((p) => p.id);
const reds = pistesOf((d) => d === 'red').map((p) => p.id);
const allPistes = resort.pistes.map((p) => p.id);
const allLifts = resort.lifts.map((l) => l.id);
const black = pistesOf((d) => d === 'black').map((p) => p.id);
const route = pistesOf((d) => d === 'route').map((p) => p.id);

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first-tracks', title: 'First Tracks', desc: 'Complete your first run', icon: 'ski', group: 'Explorer', lifetime: (s) => ratio(s.runs, 1) },
  { id: 'all-blues', title: 'Blue Crew', desc: `Ski all ${blues.length} blue pistes`, icon: 'mountain', group: 'Explorer', lifetime: (s) => ratio(covered(s, blues), blues.length) },
  { id: 'all-reds', title: 'Seeing Red', desc: `Ski all ${reds.length} red pistes`, icon: 'mountain', group: 'Explorer', lifetime: (s) => ratio(covered(s, reds), reds.length) },
  { id: 'black', title: 'Into the Black', desc: 'Conquer the Osthang', icon: 'mountain', group: 'Explorer', lifetime: (s) => ratio(covered(s, black), black.length || 1) },
  { id: 'route', title: 'Off the Beaten Track', desc: 'Ski the Rottmann ski route', icon: 'compass', group: 'Explorer', lifetime: (s) => ratio(covered(s, route), route.length || 1) },
  { id: 'every-piste', title: 'Zettersfeld Complete', desc: `Ski every single piste (${allPistes.length})`, icon: 'peak', group: 'Explorer', lifetime: (s) => ratio(covered(s, allPistes), allPistes.length) },
  { id: 'all-lifts', title: 'Lift Collector', desc: `Ride all ${allLifts.length} lifts`, icon: 'lift', group: 'Explorer', lifetime: (s) => ratio(allLifts.filter((id) => (s.liftCounts[id] ?? 0) > 0).length, allLifts.length) },
  { id: 'summit', title: 'Top of Zettersfeld', desc: 'Ride the Schoberköpfl to 2,278 m', icon: 'flag', group: 'Explorer', lifetime: (s) => ratio(s.liftCounts['schoberkoepfl'] ?? 0, 1) },
  { id: 'speed-50', title: 'Fast & Curious', desc: 'Hit 50 km/h', icon: 'gauge', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 50) },
  { id: 'speed-70', title: 'Speed Demon', desc: 'Hit 70 km/h', icon: 'bolt', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 70) },
  { id: 'speed-90', title: 'Human Bullet', desc: 'Hit 90 km/h', icon: 'bolt', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 90) },
  { id: 'osthang-60', title: 'Osthang Express', desc: 'Go 60 km/h on the Osthang', icon: 'flag', group: 'Speed', lifetime: (s) => ratio(kmh(s.bestByPiste['osthang']?.speed ?? 0), 60) },
  { id: 'early-bird', title: 'Early Bird', desc: 'Take your first lift before 9:00', icon: 'sunrise', group: 'Endurance', day: (d) => (d.firstLift && new Date(d.firstLift).getHours() < 9 ? 1 : 0) },
  { id: 'last-run', title: 'Lights Out', desc: 'Finish a run after 16:00', icon: 'sunset', group: 'Endurance', day: (d) => (d.lastRun && new Date(d.lastRun).getHours() >= 16 ? 1 : 0) },
  { id: 'laps-20', title: 'Laps on Laps', desc: '20 runs in one day', icon: 'repeat', group: 'Endurance', day: (d) => ratio(d.runs.length, 20) },
  { id: 'vert-5k', title: 'Vertical Five', desc: '5,000 m descent in one day', icon: 'descent', group: 'Endurance', day: (d) => ratio(d.vertical, 5000) },
  { id: 'everest', title: 'Everest', desc: 'Ski 8,849 vertical metres in total', icon: 'peak', group: 'Endurance', lifetime: (s) => ratio(s.vertical, 8849) },
  { id: 'marathon', title: 'Ski Marathon', desc: 'Ski 42.2 km in one day', icon: 'medal', group: 'Endurance', day: (d) => ratio(d.skiDistance, 42_195) },
  { id: 'century', title: 'Century', desc: 'Ski 100 km over the holiday', icon: 'trophy', group: 'Endurance', lifetime: (s) => ratio(s.skiDistance, 100_000) },
  { id: 'faschingalm-5', title: 'Faschingalm Fan', desc: 'Ride the Faschingalm chair 5 times', icon: 'chair', group: 'Endurance', lifetime: (s) => ratio(s.liftCounts['faschingalm'] ?? 0, 5) },
  { id: 'host', title: 'Gatherer', desc: 'Organise a group meetup', icon: 'megaphone', group: 'Social', flag: 'hosted' },
  { id: 'punctual', title: 'Right on Time', desc: 'Say you’re coming to 3 meetups', icon: 'clock', group: 'Social', flag: 'rsvp3' }
];

export function progressFor(stats: MemberStats, days: DaySummary[], flags: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of ACHIEVEMENTS) {
    let p = 0;
    if (a.lifetime) p = a.lifetime(stats);
    if (a.day) p = Math.max(p, ...days.map((d) => a.day!(d)), 0);
    if (a.flag) p = a.flag === 'rsvp3' ? ratio(flags.rsvp ?? 0, 3) : ratio(flags[a.flag] ?? 0, 1);
    out[a.id] = p;
  }
  return out;
}
