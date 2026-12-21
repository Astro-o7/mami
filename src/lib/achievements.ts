import { liftById, resort } from '../data/resort';
import { t } from './i18n';
import { liftBuddies } from './fun';
import { crownHolders, myCrowns } from './crowns';
import type { IconName } from '../components/icons';
import type { MemberStats } from './backend/types';
import type { DaySummary } from './tracker/types';
import type { DayJump } from './jumps';

export type Collection = 'Hunt' | 'Explorer' | 'Speed' | 'Jumps' | 'Endurance' | 'Social';
/**
 * How hard it is, for a 7-day trip on a small mountain (16 pistes, ~19 km, 600 m drop):
 * bronze in a good day, silver in a good week, gold takes a great week, platinum only the
 * keenest few get.
 */
export type Tier = 'bronze' | 'silver' | 'gold' | 'platinum';
export const TIERS: Tier[] = ['bronze', 'silver', 'gold', 'platinum'];
export const tierLabel = (x: Tier) => ({ bronze: t('Bronze', 'Brons'), silver: t('Silver', 'Zilver'), gold: t('Gold', 'Goud'), platinum: t('Platinum', 'Platina') })[x];

/** Everything an achievement may look at. */
export interface Inputs {
  stats: MemberStats;
  days: DaySummary[];
  flags: Record<string, number>;
  /** your jumps per day */
  air: Record<string, DayJump[]>;
  /** everyone's stats, yours included (lift buddies) */
  crew: MemberStats[];
}

export interface Achievement {
  id: string;
  title: string;
  desc: string;
  icon: IconName;
  group: Collection;
  tier: Tier;
  /** progress 0..1 */
  progress: (x: Inputs) => number;
  /** speed or jumps: not shown or earned with the sporty bits switched off */
  sporty?: boolean;
}

export const COLLECTIONS: { id: Collection; title: [string, string]; icon: IconName }[] = [
  { id: 'Hunt', title: ['Quick hunts', 'Snelle jacht'], icon: 'timer' },
  { id: 'Explorer', title: ['Exploration', 'Ontdekken'], icon: 'compass' },
  { id: 'Speed', title: ['Speed', 'Snelheid'], icon: 'bolt' },
  { id: 'Jumps', title: ['Jumps', 'Sprongen'], icon: 'park' },
  { id: 'Endurance', title: ['Endurance', 'Uithouding'], icon: 'mountain' },
  { id: 'Social', title: ['Together', 'Samen'], icon: 'users' }
];

const kmh = (ms: number) => ms * 3.6;
const ratio = (n: number, of: number) => Math.max(0, Math.min(1, n / of));
const pistesOf = (f: (d: string) => boolean) => resort.pistes.filter((p) => f(p.difficulty));
const covered = (s: MemberStats, ids: string[]) => ids.filter((id) => (s.pisteCounts[id] ?? 0) > 0).length;
const sum = (s: MemberStats, ids: string[]) => ids.reduce((a, id) => a + (s.pisteCounts[id] ?? 0), 0);
const rides = (s: MemberStats, ids: string[], cap: number) => ids.reduce((a, id) => a + Math.min(cap, s.liftCounts[id] ?? 0), 0);
const longest = (days: DaySummary[], pick: (r: DaySummary['runs'][number]) => number) => Math.max(0, ...days.flatMap((d) => d.runs.map(pick)));
const jumps = (x: Inputs) => Object.values(x.air).flat();

const dayMax = (days: DaySummary[], f: (d: DaySummary) => number) => Math.max(0, ...days.map(f));
const hour = (t: number) => new Date(t).getHours();
/** The most of something within one stretch of `ms`, counting runs that start and end inside it. */
function inWindow(d: DaySummary, ms: number, value: (r: DaySummary['runs'][number]) => number): number {
  const rs = [...d.runs].sort((a, b) => a.start - b.start);
  let best = 0;
  for (let i = 0; i < rs.length; i++) {
    let n = 0;
    for (let j = i; j < rs.length && rs[j].end - rs[i].start <= ms; j++) n += value(rs[j]);
    best = Math.max(best, n);
  }
  return best;
}
const colorOf = new Map(resort.pistes.map((p) => [p.id, p.difficulty]));
const colorsOn = (d: DaySummary) => new Set(Object.keys(d.pisteCounts).filter((k) => d.pisteCounts[k] > 0).map((k) => colorOf.get(k)));
const pistesOn = (d: DaySummary, ids: string[]) => ids.filter((id) => (d.pisteCounts[id] ?? 0) > 0).length;
const liftsOn = (d: DaySummary) => allLifts.filter((id) => (d.liftCounts[id] ?? 0) > 0).length;
const H = 3_600_000;

const blues = pistesOf((d) => d === 'blue').map((p) => p.id);
const reds = pistesOf((d) => d === 'red').map((p) => p.id);
const black = pistesOf((d) => d === 'black').map((p) => p.id);
const route = pistesOf((d) => d === 'route').map((p) => p.id);
const allPistes = resort.pistes.map((p) => p.id);
const allLifts = resort.lifts.filter((l) => l.kind !== 'gondola').map((l) => l.id);
const huts = resort.pois.filter((p) => p.kind === 'hut').map((p) => p.id);
const lift = (id: string) => liftById.get(id)?.name ?? id;
const blackLabel = resort.pistes.filter((p) => p.difficulty === 'black').map((p) => p.label).join(' & ');

/** A record broken on a later day than the one it beat: needs two days, the second better. */
function beatenLater<T>(byDay: [string, T[]][], value: (x: T) => number): number {
  const days = byDay.filter(([, xs]) => xs.length).sort((a, b) => a[0].localeCompare(b[0]));
  let best = -Infinity;
  for (const [i, [, xs]] of days.entries()) {
    const top = Math.max(...xs.map(value));
    if (i > 0 && top > best) return 1;
    best = Math.max(best, top);
  }
  return 0;
}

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

/**
 * Hard but fair: a good week of skiing earns about half, a great one most. Nothing rewards
 * taking risks beyond the speeds the crew asked for (70/80/90 km/h on open, groomed pistes);
 * there's no badge for going faster than that or for big drops.
 */
export const ACHIEVEMENTS: Achievement[] = [
  // ---- Quick hunts: each one fits in a day, most in an afternoon ----
  ach({ id: 'hunt-rainbow', tt: ['Rainbow', 'Regenboog'], dd: ['Green, blue, red and black on one day', 'Groen, blauw, rood én zwart op één dag'], icon: 'sparkle', group: 'Hunt', tier: 'bronze', progress: ({ days }) => ratio(dayMax(days, (d) => ['green', 'blue', 'red', 'black'].filter((c) => colorsOn(d).has(c as never)).length), 4) }),
  ach({ id: 'hunt-lifts', tt: ['Lift Tour', 'Liftrondje'], dd: [`Every lift (${allLifts.length}) on one day`, `Elke lift (${allLifts.length}) op één dag`], icon: 'lift', group: 'Hunt', tier: 'bronze', progress: ({ days }) => ratio(dayMax(days, liftsOn), allLifts.length) }),
  ach({ id: 'hunt-pancakes', tt: ['Pancake Party', 'Pannenkoekenfeest'], dd: [`The ${lift('bidner')} 15 times in one day`, `15 keer de ${lift('bidner')} op één dag`], icon: 'kids', group: 'Hunt', tier: 'bronze', progress: ({ days }) => ratio(dayMax(days, (d) => d.liftCounts['bidner'] ?? 0), 15) }),
  ach({ id: 'hunt-bingo', tt: ['Piste Bingo', 'Pistebingo'], dd: ['10 different pistes on one day', '10 verschillende pistes op één dag'], icon: 'compass', group: 'Hunt', tier: 'silver', progress: ({ days }) => ratio(dayMax(days, (d) => pistesOn(d, allPistes)), 10) }),
  ach({ id: 'hunt-power-hour', tt: ['Power Hour', 'Power hour'], dd: ['8 runs within one hour', '8 afdalingen binnen één uur'], icon: 'timer', group: 'Hunt', tier: 'silver', progress: ({ days }) => ratio(dayMax(days, (d) => inWindow(d, H, () => 1)), 8) }),
  ach({ id: 'hunt-afternoon', tt: ['Afternoon Blast', 'Middagje knallen'], dd: ['20 km after 13:00 on one day', '20 km na 13:00 op één dag'], icon: 'sunset', group: 'Hunt', tier: 'silver', progress: ({ days }) => ratio(dayMax(days, (d) => d.runs.filter((r) => hour(r.start) >= 13).reduce((a, r) => a + r.distance, 0)), 20_000) }),
  ach({ id: 'hunt-reds', tt: ['Red Day', 'Rode dag'], dd: [`All ${reds.length} red pistes on one day`, `Alle ${reds.length} rode pistes op één dag`], icon: 'peak', group: 'Hunt', tier: 'gold', progress: ({ days }) => ratio(dayMax(days, (d) => pistesOn(d, reds)), reds.length) }),
  ach({ id: 'hunt-black-2h', tt: ['Black Afternoon', 'Zwarte middag'], dd: ['8 black runs within 2 hours', '8 keer zwart binnen 2 uur'], icon: 'descent', group: 'Hunt', tier: 'gold', progress: ({ days }) => ratio(dayMax(days, (d) => inWindow(d, 2 * H, (r) => (r.pistes.some((p) => black.includes(p)) ? 1 : 0))), 8) }),
  ach({ id: 'hunt-vert-2h', tt: ['Vertical Sprint', 'Hoogtesprint'], dd: ['3,500 m down within 2 hours', '3.500 hoogtemeters binnen 2 uur'], icon: 'mountain', group: 'Hunt', tier: 'gold', progress: ({ days }) => ratio(dayMax(days, (d) => inWindow(d, 2 * H, (r) => r.drop)), 3500) }),
  ach({ id: 'hunt-open-close', tt: ['Open to Close', 'Van open tot dicht'], dd: ['First lift before 9:00 and last run after 16:00, same day', 'Eerste lift vóór 9:00 en laatste afdaling na 16:00, zelfde dag'], icon: 'sunrise', group: 'Hunt', tier: 'gold', progress: ({ days }) => (days.some((d) => d.firstLift && d.lastRun && hour(d.firstLift) < 9 && hour(d.lastRun) >= 16) ? 1 : 0) }),
  ach({ id: 'hunt-every-piste', tt: ['The Whole Mountain', 'De hele berg'], dd: [`Every piste (${allPistes.length}) on one day`, `Elke piste (${allPistes.length}) op één dag`], icon: 'trophy', group: 'Hunt', tier: 'platinum', progress: ({ days }) => ratio(dayMax(days, (d) => pistesOn(d, allPistes)), allPistes.length) }),
  ach({ id: 'hunt-power-12', tt: ['Lap Machine', 'Rondjesmachine'], dd: ['12 runs within one hour', '12 afdalingen binnen één uur'], icon: 'repeat', group: 'Hunt', tier: 'platinum', progress: ({ days }) => ratio(dayMax(days, (d) => inWindow(d, H, () => 1)), 12) }),

  // ---- Exploration ----
  ach({ id: 'pistes-10', tt: ['Pathfinder', 'Verkenner'], dd: ['Ski 10 different pistes', 'Ski 10 verschillende pistes'], icon: 'compass', group: 'Explorer', tier: 'bronze', progress: ({ stats }) => ratio(covered(stats, allPistes), 10) }),
  ach({ id: 'all-blues', tt: ['Blue Crew', 'Blauwe crew'], dd: [`Ski all ${blues.length} blue pistes`, `Ski alle ${blues.length} blauwe pistes`], icon: 'mountain', group: 'Explorer', tier: 'bronze', progress: ({ stats }) => ratio(covered(stats, blues), blues.length) }),
  ach({ id: 'pannenkoek', tt: ['Back to Basics', 'Terug naar de basis'], dd: [`Take the ${lift('bidner')} 25 times (pizza mandatory)`, `Neem de ${lift('bidner')} 25 keer (pizza verplicht)`], icon: 'kids', group: 'Explorer', tier: 'bronze', progress: ({ stats }) => ratio(stats.liftCounts['bidner'] ?? 0, 25) }),
  ach({ id: 'huts-3', tt: ['Hut Hopper', 'Huttenhopper'], dd: ['Have lunch at 3 different huts', 'Lunch bij 3 verschillende hutten'], icon: 'food', group: 'Explorer', tier: 'bronze', progress: ({ stats }) => ratio(Object.keys(stats.huts ?? {}).filter((h) => huts.includes(h)).length, 3) }),
  ach({ id: 'all-reds', tt: ['Seeing Red', 'Rood zien'], dd: [`Ski all ${reds.length} red pistes`, `Ski alle ${reds.length} rode pistes`], icon: 'peak', group: 'Explorer', tier: 'silver', progress: ({ stats }) => ratio(covered(stats, reds), reds.length) }),
  ach({ id: 'every-piste', tt: ['Zettersfeld Complete', 'Zettersfeld compleet'], dd: [`Ski every piste (${allPistes.length})`, `Ski elke piste (${allPistes.length})`], icon: 'trophy', group: 'Explorer', tier: 'silver', progress: ({ stats }) => ratio(covered(stats, allPistes), allPistes.length) }),
  ach({ id: 'black', tt: ['Black Belt', 'Zwarte band'], dd: [`Ski the black pistes ${blackLabel} 25 times`, `Ski de zwarte pistes ${blackLabel} 25 keer`], icon: 'descent', group: 'Explorer', tier: 'silver', progress: ({ stats }) => ratio(sum(stats, black), 25) }),
  ach({ id: 'route', tt: ['Off the Beaten Track', 'Avonturier'], dd: ['Ski the ski route 5 times', 'Ski de skiroute 5 keer'], icon: 'flag', group: 'Explorer', tier: 'silver', progress: ({ stats }) => ratio(sum(stats, route), 5) }),
  ach({ id: 'anker-15', tt: ['Anker Survivor', 'Ankeroverlever'], dd: [`Ride the ${lift('schoberkopfl')} 30 times without falling off`, `Neem de ${lift('schoberkopfl')} 30 keer zonder eraf te vallen`], icon: 'flag', group: 'Explorer', tier: 'silver', progress: ({ stats }) => ratio(stats.liftCounts['schoberkopfl'] ?? 0, 30) }),
  ach({ id: 'all-huts', tt: ['Hut Connoisseur', 'Huttenkenner'], dd: [`Have lunch at all ${huts.length} huts`, `Lunch bij alle ${huts.length} hutten`], icon: 'food', group: 'Explorer', tier: 'gold', progress: ({ stats }) => ratio(Object.keys(stats.huts ?? {}).filter((h) => huts.includes(h)).length, huts.length) }),
  ach({ id: 'all-lifts', tt: ['Lift Collector', 'Liftverzamelaar'], dd: [`Ride each of the ${allLifts.length} lifts 20 times`, `Neem elk van de ${allLifts.length} liften 20 keer`], icon: 'lift', group: 'Explorer', tier: 'gold', progress: ({ stats }) => ratio(rides(stats, allLifts, 20), allLifts.length * 20) }),
  ach({ id: 'every-piste-5', tt: ['Know Every Bump', 'Elke bult bekend'], dd: ['Ski every piste 5 times', 'Ski elke piste 5 keer'], icon: 'peak', group: 'Explorer', tier: 'platinum', progress: ({ stats }) => ratio(allPistes.reduce((a, id) => a + Math.min(5, stats.pisteCounts[id] ?? 0), 0), allPistes.length * 5) }),

  // ---- Speed: measured along the snow, checked against the positions ----
  ach({ id: 'speed-70', tt: ['Fast & Curious', 'Fast & Curious'], dd: ['Hit 70 km/h', 'Haal 70 km/u'], icon: 'gauge', group: 'Speed', tier: 'bronze', sporty: true, progress: ({ stats }) => ratio(kmh(stats.maxSpeed), 70) }),
  ach({ id: 'speed-pb', tt: ['Faster Than Yesterday', 'Sneller dan gisteren'], dd: ['Beat your top speed on a later day', 'Verbeter je topsnelheid op een latere dag'], icon: 'chart', group: 'Speed', tier: 'bronze', sporty: true, progress: ({ days }) => beatenLater(days.map((d) => [d.date, [d.maxSpeed]] as [string, number[]]), (v) => v) }),
  ach({ id: 'speed-80', tt: ['Speed Demon', 'Snelheidsduivel'], dd: ['Hit 80 km/h', 'Haal 80 km/u'], icon: 'bolt', group: 'Speed', tier: 'silver', sporty: true, progress: ({ stats }) => ratio(kmh(stats.maxSpeed), 80) }),
  ach({ id: 'hold-50', tt: ['Cruise Control', 'Cruise control'], dd: ['Hold 50 km/h for 15 seconds in one go', 'Houd 15 seconden achter elkaar 50 km/u vast'], icon: 'timer', group: 'Speed', tier: 'silver', sporty: true, progress: ({ days }) => ratio(dayMax(days, (d) => d.hold50 ?? 0), 15) }),
  ach({ id: 'crown', tt: ['Crowned', 'Gekroond'], dd: ['Hold the fastest crew time on a piste', 'Heb de snelste crewtijd op een piste'], icon: 'crown', group: 'Speed', tier: 'silver', sporty: true, progress: ({ stats, crew }) => ratio(myCrowns(crownHolders(crew.some((c) => c.uid === stats.uid) ? crew : [...crew, stats]), stats.uid).length, 1) }),
  ach({ id: 'speed-90', tt: ['Rocketman', 'Raketman'], dd: ['Hit 90 km/h', 'Haal 90 km/u'], icon: 'sparkle', group: 'Speed', tier: 'gold', sporty: true, progress: ({ stats }) => ratio(kmh(stats.maxSpeed), 90) }),
  ach({ id: 'hold-50-30', tt: ['Autobahn', 'Autobahn'], dd: ['Hold 50 km/h for 30 seconds in one go', 'Houd 30 seconden achter elkaar 50 km/u vast'], icon: 'gauge', group: 'Speed', tier: 'gold', sporty: true, progress: ({ days }) => ratio(dayMax(days, (d) => d.hold50 ?? 0), 30) }),
  ach({ id: 'speed-70-days', tt: ['Every Day Fast', 'Elke dag snel'], dd: ['70 km/h on 4 different days', '70 km/u op 4 verschillende dagen'], icon: 'calendar', group: 'Speed', tier: 'gold', sporty: true, progress: ({ days }) => ratio(days.filter((d) => kmh(d.maxSpeed) >= 70).length, 4) }),
  ach({ id: 'crowns-3', tt: ['King of the Hill', 'Koning van de berg'], dd: ['Hold 3 piste crowns at once', 'Heb 3 pistekronen tegelijk'], icon: 'crown', group: 'Speed', tier: 'platinum', sporty: true, progress: ({ stats, crew }) => ratio(myCrowns(crownHolders(crew.some((c) => c.uid === stats.uid) ? crew : [...crew, stats]), stats.uid).length, 3) }),

  // ---- Jumps: airtime is what the phone measures well ----
  ach({ id: 'jump-1', tt: ['Take-off', 'Opgestegen'], dd: ['Your first jump', 'Je eerste sprong'], icon: 'park', group: 'Jumps', tier: 'bronze', sporty: true, progress: (x) => ratio(jumps(x).length, 1) }),
  ach({ id: 'jump-05', tt: ['Hang Time', 'Hangtijd'], dd: ['Half a second in the air', 'Een halve seconde in de lucht'], icon: 'sparkle', group: 'Jumps', tier: 'bronze', sporty: true, progress: (x) => ratio(Math.max(0, ...jumps(x).map((j) => j.ms)), 500) }),
  ach({ id: 'jumps-day', tt: ['Bunny Hop', 'Springkonijn'], dd: ['10 jumps in one day', '10 sprongen op één dag'], icon: 'repeat', group: 'Jumps', tier: 'silver', sporty: true, progress: (x) => ratio(Math.max(0, ...Object.values(x.air).map((js) => js.length)), 10) }),
  ach({ id: 'jump-pb', tt: ['Higher Than Ever', 'Beter dan ooit'], dd: ['Beat your longest jump on a later day', 'Verbeter je langste sprong op een latere dag'], icon: 'trophy', group: 'Jumps', tier: 'silver', sporty: true, progress: (x) => beatenLater(Object.entries(x.air), (j) => j.ms) }),
  ach({ id: 'jump-08', tt: ['Frequent Flyer', 'Vliegenier'], dd: ['0.8 seconds in the air', '0,8 seconde in de lucht'], icon: 'bolt', group: 'Jumps', tier: 'gold', sporty: true, progress: (x) => ratio(Math.max(0, ...jumps(x).map((j) => j.ms)), 800) }),
  ach({ id: 'jump-days', tt: ['Park Regular', 'Vaste parkganger'], dd: ['Jump on 5 different days', 'Spring op 5 verschillende dagen'], icon: 'calendar', group: 'Jumps', tier: 'gold', sporty: true, progress: (x) => ratio(Object.values(x.air).filter((js) => js.length).length, 5) }),
  ach({ id: 'jumps-100', tt: ['Air Force', 'Luchtmacht'], dd: ['100 jumps over the trip', '100 sprongen tijdens de reis'], icon: 'park', group: 'Jumps', tier: 'platinum', sporty: true, progress: (x) => ratio(jumps(x).length, 100) }),

  // ---- Endurance ----
  ach({ id: 'km-100', tt: ['Hundred K', 'Honderd kilometer'], dd: ['Ski 100 km over the trip', 'Ski 100 km tijdens de reis'], icon: 'ski', group: 'Endurance', tier: 'bronze', progress: ({ stats }) => ratio(stats.skiDistance, 100_000) }),
  ach({ id: 'runs-100', tt: ['Century', 'Eeuwling'], dd: ['Ski 100 runs', 'Maak 100 afdalingen'], icon: 'ski', group: 'Endurance', tier: 'bronze', progress: ({ stats }) => ratio(stats.runs, 100) }),
  ach({ id: 'one-go', tt: ['In One Go', 'In één keer'], dd: ['500 m down in a single run', '500 hoogtemeters in één afdaling'], icon: 'mountain', group: 'Endurance', tier: 'bronze', progress: ({ days }) => ratio(longest(days, (r) => r.drop), 500) }),
  ach({ id: 'early-bird', tt: ['Early Bird', 'Vroege vogel'], dd: ['First lift before 9:00 on 3 different days', 'Eerste lift vóór 9:00 op 3 verschillende dagen'], icon: 'sunrise', group: 'Endurance', tier: 'bronze', progress: ({ days }) => ratio(days.filter((d) => d.firstLift && hour(d.firstLift) < 9).length, 3) }),
  ach({ id: 'last-man', tt: ['Last Man Standing', 'Laatste man'], dd: ['Finish your last run after 16:00 on 3 different days', 'Rond je laatste afdaling na 16:00 af op 3 verschillende dagen'], icon: 'sunset', group: 'Endurance', tier: 'bronze', progress: ({ days }) => ratio(days.filter((d) => d.lastRun && hour(d.lastRun) >= 16).length, 3) }),
  ach({ id: 'km-200', tt: ['Two Hundred', 'Tweehonderd'], dd: ['Ski 200 km over the trip', 'Ski 200 km tijdens de reis'], icon: 'ruler', group: 'Endurance', tier: 'silver', progress: ({ stats }) => ratio(stats.skiDistance, 200_000) }),
  ach({ id: 'runs-250', tt: ['Hamster Wheel', 'Hamsterwiel'], dd: ['Ski 250 runs', 'Maak 250 afdalingen'], icon: 'repeat', group: 'Endurance', tier: 'silver', progress: ({ stats }) => ratio(stats.runs, 250) }),
  ach({ id: 'time-10h', tt: ['Twenty Hours', 'Twintig uur'], dd: ['20 hours of skiing (not counting lifts and breaks)', '20 uur skiën (zonder liften en pauzes)'], icon: 'clock', group: 'Endurance', tier: 'silver', progress: ({ stats }) => ratio(stats.skiTime, 20 * H) }),
  ach({ id: 'every-day', tt: ['Every Single Day', 'Elke dag'], dd: ['Ski on 6 different days', 'Ski op 6 verschillende dagen'], icon: 'calendar', group: 'Endurance', tier: 'silver', progress: ({ stats }) => ratio(stats.days, 6) }),
  ach({ id: 'long-haul', tt: ['Long Haul', 'Lange adem'], dd: ['A single run of 4 km', 'Eén afdaling van 4 km'], icon: 'ruler', group: 'Endurance', tier: 'silver', progress: ({ days }) => ratio(longest(days, (r) => r.distance), 4000) }),
  ach({ id: 'marathon', tt: ['Marathon', 'Marathon'], dd: ['Ski 42.2 km in one day', 'Ski 42,2 km op één dag'], icon: 'timer', group: 'Endurance', tier: 'gold', progress: ({ days }) => ratio(dayMax(days, (d) => d.skiDistance), 42_195) }),
  ach({ id: 'vert-9k', tt: ['Everest Day', 'Everestdag'], dd: ['8,848 m down in one day', '8.848 hoogtemeters op één dag'], icon: 'descent', group: 'Endurance', tier: 'gold', progress: ({ days }) => ratio(dayMax(days, (d) => d.vertical), 8848) }),
  ach({ id: 'vert-50k', tt: ['Altitude Addict', 'Hoogtevlieger'], dd: ['50,000 m down over the trip', '50.000 hoogtemeters tijdens de reis'], icon: 'chart', group: 'Endurance', tier: 'gold', progress: ({ stats }) => ratio(stats.vertical, 50_000) }),
  ach({ id: 'km-300', tt: ['Three Hundred', 'Driehonderd'], dd: ['Ski 300 km over the trip', 'Ski 300 km tijdens de reis'], icon: 'ski', group: 'Endurance', tier: 'gold', progress: ({ stats }) => ratio(stats.skiDistance, 300_000) }),
  ach({ id: 'ultra', tt: ['Ultra', 'Ultra'], dd: ['Ski 60 km in one day', 'Ski 60 km op één dag'], icon: 'bolt', group: 'Endurance', tier: 'platinum', progress: ({ days }) => ratio(dayMax(days, (d) => d.skiDistance), 60_000) }),
  ach({ id: 'runs-400', tt: ['Lift Lifer', 'Liftbewoner'], dd: ['Ski 400 runs', 'Maak 400 afdalingen'], icon: 'repeat', group: 'Endurance', tier: 'platinum', progress: ({ stats }) => ratio(stats.runs, 400) }),

  // ---- Together ----
  ach({ id: 'buddies-10', tt: ['Chairlift Chat', 'Liftpraat'], dd: ['Share 10 lift rides with the crew', 'Deel 10 liftritten met de crew'], icon: 'users', group: 'Social', tier: 'bronze', progress: ({ stats, crew }) => ratio([...liftBuddies(crew).entries()].filter(([k]) => k.split('|').includes(stats.uid)).reduce((a, [, n]) => a + n, 0), 10) }),
  ach({ id: 'rsvp-3', tt: ['Count Me In', 'Ik kom!'], dd: ['Say yes to 3 meetups', 'Zeg ja op 3 afspraken'], icon: 'pin', group: 'Social', tier: 'bronze', progress: ({ flags }) => ratio(flags.rsvp ?? 0, 3) }),
  ach({ id: 'photos-5', tt: ['Crew Photographer', 'Crewfotograaf'], dd: ['Share 5 photos on the photo wall', 'Deel 5 foto’s op de fotomuur'], icon: 'camera', group: 'Social', tier: 'bronze', progress: ({ flags }) => ratio(flags.photos ?? 0, 5) }),
  ach({ id: 'host', tt: ['Gatherer', 'Verzamelaar'], dd: ['Organise 5 crew meetups', 'Organiseer 5 crew-afspraken'], icon: 'megaphone', group: 'Social', tier: 'silver', progress: ({ flags }) => ratio(flags.hosted ?? 0, 5) }),
  ach({ id: 'buddies-50', tt: ['Lift Regulars', 'Vaste liftmaatjes'], dd: ['Share 50 lift rides with the crew', 'Deel 50 liftritten met de crew'], icon: 'users', group: 'Social', tier: 'gold', progress: ({ stats, crew }) => ratio([...liftBuddies(crew).entries()].filter(([k]) => k.split('|').includes(stats.uid)).reduce((a, [, n]) => a + n, 0), 50) }),
  ach({ id: 'challenger', tt: ['Challenger', 'Uitdager'], dd: ['Finish 6 daily challenges', 'Haal 6 dagelijkse uitdagingen'], icon: 'target', group: 'Social', tier: 'gold', progress: ({ flags }) => ratio(flags.challenges ?? 0, 6) })
];

export function progressFor(x: Inputs): Record<string, number> {
  const out: Record<string, number> = {};
  for (const a of ACHIEVEMENTS) out[a.id] = a.progress(x);
  return out;
}

/** Without the sporty bits, the speed and jump badges aren't shown or earned. */
export const achievementsFor = (fast: boolean) => (fast ? ACHIEVEMENTS : ACHIEVEMENTS.filter((a) => !a.sporty));

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
/**
 * How rare a badge is in this crew: the share of people (with any skiing) who have it.
 * Nobody yet is legendary; a badge most people have is common.
 */
export function rarity(id: string, crew: MemberStats[]): { rarity: Rarity; have: number; of: number } {
  const of = crew.filter((s) => s.runs > 0 || s.achievements.length).length;
  const have = crew.filter((s) => s.achievements.includes(id)).length;
  const share = of ? have / of : 0;
  return { rarity: share >= 0.5 ? 'common' : share >= 0.25 ? 'rare' : share > 0 ? 'epic' : 'legendary', have, of };
}
