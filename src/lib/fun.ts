// The group games: hut treats, holiday bingo, lift buddies and the evening vote.
import { t } from './i18n';
import { resort } from '../data/resort';
import type { MemberStats, VoteCat } from './backend/types';
import type { DaySummary } from './tracker/types';
import type { IconName } from '../components/icons';

// ---------- hut treats ----------

export const TREATS: { id: string; name: [string, string]; emoji: string }[] = [
  { id: 'kaiserschmarrn', name: ['Kaiserschmarrn', 'Kaiserschmarrn'], emoji: '🥞' },
  { id: 'germknodel', name: ['Germknödel', 'Germknödel'], emoji: '🥟' },
  { id: 'strudel', name: ['Apfelstrudel', 'Apfelstrudel'], emoji: '🥧' },
  { id: 'currywurst', name: ['Currywurst', 'Currywurst'], emoji: '🌭' },
  { id: 'tosti', name: ['Toastie', 'Tosti'], emoji: '🥪' },
  { id: 'gluhwein', name: ['Glühwein', 'Glühwein'], emoji: '🍷' },
  { id: 'beer', name: ['Beer', 'Biertje'], emoji: '🍺' }
];
export const treatName = (id: string) => {
  const x = TREATS.find((q) => q.id === id);
  return x ? t(...x.name) : id;
};
export const hutName = (id: string) => resort.pois.find((p) => p.id === id)?.name ?? id;

// ---------- holiday bingo ----------

export interface BingoCtx {
  life: MemberStats;
  days: DaySummary[];
  flags: Record<string, number>;
  treats: Record<string, number>;
  photos: number;
}

export interface Square {
  title: [string, string];
  /** ticks itself; squares without it are ticked by hand */
  auto?: (c: BingoCtx) => boolean;
}

const hour = (ms?: number) => (ms ? new Date(ms).getHours() + new Date(ms).getMinutes() / 60 : NaN);
const visitedHut = (c: BingoCtx, re: RegExp) => Object.keys(c.life.huts ?? {}).some((id) => re.test(id));
const skied = (c: BingoCtx, label: string, diff?: string) => resort.pistes.some((p) => p.label === label && (!diff || p.difficulty === diff) && c.life.pisteCounts[p.id]);

/** One shared 4×4 card for the whole crew. Order matters: indices are what gets published. */
export const SQUARES: Square[] = [
  { title: ['First lift before 9:00', 'Eerste lift voor 9:00'], auto: (c) => c.days.some((d) => hour(d.firstLift) < 9) },
  { title: ['Ride every lift', 'Elke lift genomen'], auto: (c) => resort.lifts.every((l) => c.life.liftCounts[l.id]) },
  { title: ['Kaiserschmarrn', 'Kaiserschmarrn'], auto: (c) => (c.treats.kaiserschmarrn ?? 0) > 0 },
  { title: ['Fall in the snow', 'Op je snufferd'] },
  { title: ['70 km/h or faster', '70 km/u of harder'], auto: (c) => c.life.maxSpeed * 3.6 >= 70 },
  { title: ['Ski the black 2', 'De zwarte 2 geskied'], auto: (c) => skied(c, '2', 'black') },
  { title: ['Sing in the gondola', 'Zingen in de gondel'] },
  { title: ['Lunch at Pepo’s', 'Lunch bij Pepo’s'], auto: (c) => visitedHut(c, /pepo/) },
  { title: ['Pannenkoeken lift ride', 'Ritje Pannenkoekenlift'], auto: (c) => (c.life.liftCounts.bidner ?? 0) > 0 },
  { title: ['Glühwein on the terrace', 'Glühwein op het terras'], auto: (c) => (c.treats.gluhwein ?? 0) > 0 },
  { title: ['Catch some air', 'Even vliegen'], auto: (c) => (c.life.air?.count ?? 0) > 0 },
  { title: ['Last run after 16:00', 'Laatste afdaling na 16:00'], auto: (c) => c.days.some((d) => hour(d.lastRun) >= 16) },
  { title: ['Ski route 13', 'Skiroute 13'], auto: (c) => skied(c, '13') },
  { title: ['Snowball fight', 'Sneeuwballengevecht'] },
  { title: ['Crew photo', 'Crewfoto'], auto: (c) => c.photos > 0 },
  { title: ['2,000 m vertical in a day', '2.000 hoogtemeters op een dag'], auto: (c) => c.days.some((d) => d.vertical >= 2000) }
];

const LINES = [
  [0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15],
  [0, 4, 8, 12], [1, 5, 9, 13], [2, 6, 10, 14], [3, 7, 11, 15],
  [0, 5, 10, 15], [3, 6, 9, 12]
];

export function bingoTicks(c: BingoCtx, manual: number[]): number[] {
  return SQUARES.flatMap((sq, i) => ((sq.auto ? sq.auto(c) : false) || manual.includes(i) ? [i] : []));
}
export const bingoLines = (ticks: number[]) => LINES.filter((l) => l.every((i) => ticks.includes(i))).length;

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
  { id: 'mvp', title: ['MVP of the day', 'MVP van de dag'], icon: 'trophy' }
];
