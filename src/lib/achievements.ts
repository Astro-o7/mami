import { liftById, resort } from '../data/resort';
import { t } from './i18n';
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
const blackLabel = resort.pistes.find((p) => p.difficulty === 'black')?.label ?? '';

/** Builds an achievement whose title and description follow the app language. */
function ach(a: Omit<Achievement, 'title' | 'desc'> & { tt: [string, string]; dd: [string, string] }): Achievement {
  const { tt, dd, ...rest } = a;
  return {
    ...rest,
    get title() {
      return t(...tt);
    },
    get desc() {
      return t(...dd);
    }
  };
}

export const ACHIEVEMENTS: Achievement[] = [
  ach({ id: 'first-tracks', tt: ['First Tracks', 'Eerste sporen'], dd: ['Finish your first run', 'Maak je eerste afdaling'], icon: 'ski', group: 'Explorer', lifetime: (s) => ratio(s.runs, 1) }),
  ach({ id: 'all-lifts', tt: ['Lift Collector', 'Liftverzamelaar'], dd: [`Ride all ${allLifts.length} lifts`, `Neem alle ${allLifts.length} liften`], icon: 'lift', group: 'Explorer', lifetime: (s) => ratio(allLifts.filter((id) => (s.liftCounts[id] ?? 0) > 0).length, allLifts.length) }),
  ach({ id: 'all-blues', tt: ['Blue Crew', 'Blauwe crew'], dd: [`Ski all ${blues.length} blue pistes`, `Ski alle ${blues.length} blauwe pistes`], icon: 'mountain', group: 'Explorer', lifetime: (s) => ratio(covered(s, blues), blues.length) }),
  ach({ id: 'all-reds', tt: ['Seeing Red', 'Rood zien'], dd: [`Ski all ${reds.length} red pistes`, `Ski alle ${reds.length} rode pistes`], icon: 'peak', group: 'Explorer', lifetime: (s) => ratio(covered(s, reds), reds.length) }),
  ach({ id: 'black', tt: ['Into the Black', 'Zwart gezien'], dd: [`Ski black ${blackLabel}`, `Ski zwarte ${blackLabel}`], icon: 'descent', group: 'Explorer', lifetime: (s) => ratio(covered(s, black), black.length || 1) }),
  ach({ id: 'every-piste', tt: ['Zettersfeld Complete', 'Zettersfeld compleet'], dd: [`Ski every piste (${allPistes.length})`, `Ski elke piste (${allPistes.length})`], icon: 'trophy', group: 'Explorer', lifetime: (s) => ratio(covered(s, allPistes), allPistes.length) }),
  ach({ id: 'anker-5', tt: ['Anker Survivor', 'Ankeroverlever'], dd: [`Ride the ${lift('schoberkopfl')} 5 times without falling off`, `Neem de ${lift('schoberkopfl')} 5 keer zonder eraf te vallen`], icon: 'flag', group: 'Explorer', lifetime: (s) => ratio(s.liftCounts['schoberkopfl'] ?? 0, 5) }),
  ach({ id: 'pannenkoek', tt: ['Back to Basics', 'Terug naar de basis'], dd: [`Take the ${lift('bidner')} (pizza mandatory)`, `Neem de ${lift('bidner')} (pizza verplicht)`], icon: 'kids', group: 'Explorer', lifetime: (s) => ratio(s.liftCounts['bidner'] ?? 0, 1) }),
  ach({ id: 'speed-50', tt: ['Fast & Curious', 'Fast & Curious'], dd: ['Hit 50 km/h', 'Haal 50 km/u'], icon: 'gauge', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 50) }),
  ach({ id: 'speed-70', tt: ['Speed Demon', 'Snelheidsduivel'], dd: ['Hit 70 km/h', 'Haal 70 km/u'], icon: 'bolt', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 70) }),
  ach({ id: 'early-bird', tt: ['Early Bird', 'Vroege vogel'], dd: ['First lift before 9:00', 'Eerste lift vóór 9:00'], icon: 'sunrise', group: 'Endurance', day: (d) => (d.firstLift && new Date(d.firstLift).getHours() < 9 ? 1 : 0) }),
  ach({ id: 'vert-5k', tt: ['Vertical Five', 'Vijfduizend'], dd: ['5,000 m down in one day', '5.000 hoogtemeters op één dag'], icon: 'descent', group: 'Endurance', day: (d) => ratio(d.vertical, 5000) }),
  ach({ id: 'challenger', tt: ['Challenger', 'Uitdager'], dd: ['Finish 3 daily challenges', 'Haal 3 dagelijkse uitdagingen'], icon: 'target', group: 'Social', flag: 'challenges', flagTarget: 3 }),
  ach({ id: 'host', tt: ['Gatherer', 'Verzamelaar'], dd: ['Organise a crew meetup', 'Organiseer een crew-afspraak'], icon: 'megaphone', group: 'Social', flag: 'hosted' })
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

/** Without speed, the km/h badges aren't shown or earned. */
export const achievementsFor = (fast: boolean) => (fast ? ACHIEVEMENTS : ACHIEVEMENTS.filter((a) => !a.id.startsWith('speed-')));
