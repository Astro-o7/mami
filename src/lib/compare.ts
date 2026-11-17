// You against one crew member, category by category: who's ahead, and on which pistes you
// both have a race time, who was faster and by how much.
import type { MemberStats } from './backend/types';
import { liftBuddies } from './fun';
import { pisteById } from '../data/resort';

export interface CompareRow {
  id: string;
  title: [string, string];
  a: number;
  b: number;
  /** a lower number wins (times) */
  lowerWins?: boolean;
  sporty?: boolean;
}

export function compareRows(a: MemberStats, b: MemberStats): CompareRow[] {
  const lifts = (s: MemberStats) => Object.values(s.liftCounts).reduce((x, y) => x + y, 0);
  return [
    { id: 'days', title: ['Days on the mountain', 'Dagen op de berg'], a: a.days, b: b.days },
    { id: 'km', title: ['Kilometres skied', 'Kilometers geskied'], a: a.skiDistance, b: b.skiDistance },
    { id: 'vert', title: ['Vertical metres', 'Hoogtemeters'], a: a.vertical, b: b.vertical },
    { id: 'runs', title: ['Runs', 'Afdalingen'], a: a.runs, b: b.runs },
    { id: 'lifts', title: ['Lift rides', 'Liftritten'], a: lifts(a), b: lifts(b) },
    { id: 'speed', title: ['Top speed', 'Topsnelheid'], a: a.maxSpeed, b: b.maxSpeed, sporty: true },
    { id: 'run', title: ['Longest run', 'Langste afdaling'], a: a.longestRun ?? 0, b: b.longestRun ?? 0 },
    { id: 'day', title: ['Biggest day', 'Grootste dag'], a: a.bestDay ?? 0, b: b.bestDay ?? 0 },
    { id: 'air', title: ['Longest jump', 'Langste sprong'], a: a.air?.best ?? 0, b: b.air?.best ?? 0, sporty: true },
    { id: 'pistes', title: ['Different pistes', 'Verschillende pistes'], a: Object.keys(a.pisteCounts).length, b: Object.keys(b.pisteCounts).length }
  ];
}

/** Pistes you both have a race time on: yours, theirs, and the gap (negative: you're faster). */
export function headToHeadTimes(a: MemberStats, b: MemberStats) {
  return Object.entries(a.bestTimeByPiste ?? {})
    .filter(([id]) => b.bestTimeByPiste?.[id] && pisteById.has(id))
    .map(([id, x]) => ({ id, a: x.ms, b: b.bestTimeByPiste![id].ms, gap: x.ms - b.bestTimeByPiste![id].ms }))
    .sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap));
}

/** Lift rides you shared (boarded the same lift within ~25 s). */
export function sharedRides(a: MemberStats, b: MemberStats) {
  return liftBuddies([a, b]).get([a.uid, b.uid].sort().join('|')) ?? 0;
}

/** Wins per side over the rows (ties count for nobody). */
/** Categories won by each side; a tie or a missing number scores nothing. */
export function score(rows: CompareRow[]) {
  let a = 0;
  let b = 0;
  for (const r of rows) {
    if (r.a === r.b || !r.a || !r.b) continue; // a category one of you has no number for is no contest
    if (r.a > r.b !== !!r.lowerWins) a++;
    else b++;
  }
  return { a, b };
}
