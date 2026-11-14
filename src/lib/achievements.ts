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
  /** progress 0..1 from all the days together (e.g. "on 3 different days") */
  across?: (days: DaySummary[]) => number;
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
const blackLabel = resort.pistes.filter((p) => p.difficulty === 'black').map((p) => p.label).join(' & ');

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

/** Ride counts of a few lifts added up, each lift counting at most `cap`. */
const rides = (s: MemberStats, ids: string[], cap: number) => ids.reduce((a, id) => a + Math.min(cap, s.liftCounts[id] ?? 0), 0);
const sum = (s: MemberStats, ids: string[]) => ids.reduce((a, id) => a + (s.pisteCounts[id] ?? 0), 0);
const route = pistesOf((d) => d === 'route').map((p) => p.id);
const longest = (days: DaySummary[], pick: (r: DaySummary['runs'][number]) => number) => Math.max(0, ...days.flatMap((d) => d.runs.map(pick)));

/**
 * Meant to be hard: a week of good skiing earns most of these, a week of very good skiing all.
 * Speeds count the speed along the snow (slope-corrected), so 70 km/h is a fast skier's day.
 */
export const ACHIEVEMENTS: Achievement[] = [
  // ---- Explorer ----
  ach({ id: 'runs-100', tt: ['Century', 'Eeuwling'], dd: ['Ski 100 runs', 'Maak 100 afdalingen'], icon: 'ski', group: 'Explorer', lifetime: (s) => ratio(s.runs, 100) }),
  ach({ id: 'runs-250', tt: ['Hamster Wheel', 'Hamsterwiel'], dd: ['Ski 250 runs', 'Maak 250 afdalingen'], icon: 'repeat', group: 'Explorer', lifetime: (s) => ratio(s.runs, 250) }),
  ach({ id: 'all-lifts', tt: ['Lift Collector', 'Liftverzamelaar'], dd: [`Ride each of the ${allLifts.length} lifts 10 times`, `Neem elk van de ${allLifts.length} liften 10 keer`], icon: 'lift', group: 'Explorer', lifetime: (s) => ratio(rides(s, allLifts, 10), allLifts.length * 10) }),
  ach({ id: 'all-blues', tt: ['Blue Crew', 'Blauwe crew'], dd: [`Ski all ${blues.length} blue pistes`, `Ski alle ${blues.length} blauwe pistes`], icon: 'mountain', group: 'Explorer', lifetime: (s) => ratio(covered(s, blues), blues.length) }),
  ach({ id: 'all-reds', tt: ['Seeing Red', 'Rood zien'], dd: [`Ski all ${reds.length} red pistes`, `Ski alle ${reds.length} rode pistes`], icon: 'peak', group: 'Explorer', lifetime: (s) => ratio(covered(s, reds), reds.length) }),
  ach({ id: 'black', tt: ['Black Belt', 'Zwarte band'], dd: [`Ski the black pistes ${blackLabel} 10 times`, `Ski de zwarte pistes ${blackLabel} 10 keer`], icon: 'descent', group: 'Explorer', lifetime: (s) => ratio(sum(s, black), 10) }),
  ach({ id: 'route', tt: ['Off the Beaten Track', 'Avonturier'], dd: ['Ski the ski route 3 times', 'Ski de skiroute 3 keer'], icon: 'compass', group: 'Explorer', lifetime: (s) => ratio(sum(s, route), 3) }),
  ach({ id: 'every-piste', tt: ['Zettersfeld Complete', 'Zettersfeld compleet'], dd: [`Ski every piste (${allPistes.length})`, `Ski elke piste (${allPistes.length})`], icon: 'trophy', group: 'Explorer', lifetime: (s) => ratio(covered(s, allPistes), allPistes.length) }),
  ach({ id: 'anker-15', tt: ['Anker Survivor', 'Ankeroverlever'], dd: [`Ride the ${lift('schoberkopfl')} 15 times without falling off`, `Neem de ${lift('schoberkopfl')} 15 keer zonder eraf te vallen`], icon: 'flag', group: 'Explorer', lifetime: (s) => ratio(s.liftCounts['schoberkopfl'] ?? 0, 15) }),
  ach({ id: 'pannenkoek', tt: ['Back to Basics', 'Terug naar de basis'], dd: [`Take the ${lift('bidner')} 10 times (pizza mandatory)`, `Neem de ${lift('bidner')} 10 keer (pizza verplicht)`], icon: 'kids', group: 'Explorer', lifetime: (s) => ratio(s.liftCounts['bidner'] ?? 0, 10) }),
  // ---- Speed: measured along the snow ----
  ach({ id: 'speed-70', tt: ['Fast & Curious', 'Fast & Curious'], dd: ['Hit 70 km/h', 'Haal 70 km/u'], icon: 'gauge', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 70) }),
  ach({ id: 'speed-80', tt: ['Speed Demon', 'Snelheidsduivel'], dd: ['Hit 80 km/h', 'Haal 80 km/u'], icon: 'bolt', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 80) }),
  ach({ id: 'speed-90', tt: ['Rocketman', 'Raketman'], dd: ['Hit 90 km/h', 'Haal 90 km/u'], icon: 'sparkle', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 90) }),
  ach({ id: 'speed-100', tt: ['Triple Digits', 'Drie cijfers'], dd: ['Hit 100 km/h', 'Haal 100 km/u'], icon: 'storm', group: 'Speed', lifetime: (s) => ratio(kmh(s.maxSpeed), 100) }),
  // ---- Endurance ----
  ach({ id: 'early-bird', tt: ['Early Bird', 'Vroege vogel'], dd: ['First lift before 9:00 on 3 different days', 'Eerste lift vóór 9:00 op 3 verschillende dagen'], icon: 'sunrise', group: 'Endurance', across: (ds) => ratio(ds.filter((d) => d.firstLift && new Date(d.firstLift).getHours() < 9).length, 3) }),
  ach({ id: 'last-man', tt: ['Last Man Standing', 'Laatste man'], dd: ['Finish your last run after 16:00 on 3 different days', 'Rond je laatste afdaling na 16:00 af op 3 verschillende dagen'], icon: 'sunset', group: 'Endurance', across: (ds) => ratio(ds.filter((d) => d.lastRun && new Date(d.lastRun).getHours() >= 16).length, 3) }),
  ach({ id: 'every-day', tt: ['Every Single Day', 'Elke dag'], dd: ['Ski on 5 different days', 'Ski op 5 verschillende dagen'], icon: 'calendar', group: 'Endurance', lifetime: (s) => ratio(s.days, 5) }),
  ach({ id: 'vert-9k', tt: ['Everest Day', 'Everestdag'], dd: ['8,848 m down in one day', '8.848 hoogtemeters op één dag'], icon: 'descent', group: 'Endurance', day: (d) => ratio(d.vertical, 8848) }),
  ach({ id: 'marathon', tt: ['Marathon', 'Marathon'], dd: ['Ski 42.2 km in one day', 'Ski 42,2 km op één dag'], icon: 'timer', group: 'Endurance', day: (d) => ratio(d.skiDistance, 42_195) }),
  ach({ id: 'one-go', tt: ['In One Go', 'In één keer'], dd: ['500 m down in a single run', '500 hoogtemeters in één afdaling'], icon: 'mountain', group: 'Endurance', across: (ds) => ratio(longest(ds, (r) => r.drop), 500) }),
  ach({ id: 'long-haul', tt: ['Long Haul', 'Lange adem'], dd: ['A single run of 4 km', 'Eén afdaling van 4 km'], icon: 'ruler', group: 'Endurance', across: (ds) => ratio(longest(ds, (r) => r.distance), 4000) }),
  ach({ id: 'vert-50k', tt: ['Altitude Addict', 'Hoogtevlieger'], dd: ['50,000 m down over the trip', '50.000 hoogtemeters tijdens de reis'], icon: 'chart', group: 'Endurance', lifetime: (s) => ratio(s.vertical, 50_000) }),
  // ---- Social ----
  ach({ id: 'challenger', tt: ['Challenger', 'Uitdager'], dd: ['Finish 6 daily challenges', 'Haal 6 dagelijkse uitdagingen'], icon: 'target', group: 'Social', flag: 'challenges', flagTarget: 6 }),
  ach({ id: 'host', tt: ['Gatherer', 'Verzamelaar'], dd: ['Organise 5 crew meetups', 'Organiseer 5 crew-afspraken'], icon: 'megaphone', group: 'Social', flag: 'hosted', flagTarget: 5 })
];

export function progressFor(stats: MemberStats, days: DaySummary[], flags: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of ACHIEVEMENTS) {
    let p = 0;
    if (a.lifetime) p = a.lifetime(stats);
    if (a.day) p = Math.max(p, ...days.map((d) => a.day!(d)), 0);
    if (a.across) p = Math.max(p, a.across(days));
    if (a.flag) p = a.flag === 'rsvp3' ? ratio(flags.rsvp ?? 0, 3) : ratio(flags[a.flag] ?? 0, a.flagTarget ?? 1);
    out[a.id] = p;
  }
  return out;
}

/** Without speed, the km/h badges aren't shown or earned. */
export const achievementsFor = (fast: boolean) => (fast ? ACHIEVEMENTS : ACHIEVEMENTS.filter((a) => !a.id.startsWith('speed-')));
