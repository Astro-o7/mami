import { resort } from '../data/resort';
import type { IconName } from '../components/icons';
import type { DaySummary } from './tracker/types';

export interface Challenge {
  id: string;
  title: string;
  desc: string;
  icon: IconName;
  /** progress 0..1 and a short "2 / 5" label */
  progress: (d: DaySummary | undefined) => { p: number; label: string };
}

const count = (n: number, of: number) => ({ p: Math.min(1, n / of), label: `${Math.min(n, of)} / ${of}` });
const reds = resort.pistes.filter((p) => p.difficulty === 'red').map((p) => p.id);
const black = resort.pistes.find((p) => p.difficulty === 'black');
const mountainLifts = resort.lifts.filter((l) => l.kind !== 'gondola');

/** One challenge per day, the same for the whole crew. */
export const CHALLENGES: Challenge[] = [
  { id: 'reds', title: 'Seeing red', desc: 'Ski 4 different red pistes today', icon: 'peak', progress: (d) => count(reds.filter((id) => d?.pisteCounts[id]).length, 4) },
  { id: 'anker', title: 'Anker day', desc: 'Ride the Anker lift 5 times', icon: 'flag', progress: (d) => count(d?.liftCounts['schoberkopfl'] ?? 0, 5) },
  { id: 'sixty', title: 'Sixty', desc: 'Hit 60 km/h', icon: 'bolt', progress: (d) => ({ p: Math.min(1, ((d?.maxSpeed ?? 0) * 3.6) / 60), label: `${Math.round((d?.maxSpeed ?? 0) * 3.6)} / 60 km/h` }) },
  { id: 'laps', title: 'Lap it up', desc: 'Ski 15 runs today', icon: 'repeat', progress: (d) => count(d?.runs.length ?? 0, 15) },
  { id: 'vert', title: '3,000 down', desc: 'Ski 3,000 vertical metres today', icon: 'descent', progress: (d) => ({ p: Math.min(1, (d?.vertical ?? 0) / 3000), label: `${Math.round(d?.vertical ?? 0).toLocaleString()} / 3,000 m` }) },
  { id: 'early', title: 'First chair', desc: 'Ride your first lift before 9:00', icon: 'sunrise', progress: (d) => ({ p: d?.firstLift && new Date(d.firstLift).getHours() < 9 ? 1 : 0, label: d?.firstLift ? new Date(d.firstLift).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : 'not yet' }) },
  { id: 'tour', title: 'Lift tour', desc: `Ride all ${mountainLifts.length} lifts today`, icon: 'lift', progress: (d) => count(mountainLifts.filter((l) => d?.liftCounts[l.id]).length, mountainLifts.length) },
  { id: 'black', title: 'Black three', desc: `Ski black ${black?.label ?? ''} three times`, icon: 'descent', progress: (d) => count(black ? d?.pisteCounts[black.id] ?? 0 : 0, 3) }
];

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

export const challengeFor = (date: string) => CHALLENGES[hash(`mami-${date}`) % CHALLENGES.length];
