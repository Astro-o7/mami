import { speedOn } from './store';
import { resort } from '../data/resort';
import { t, locale } from './i18n';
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
function ch(c: Omit<Challenge, 'title' | 'desc'> & { tt: [string, string]; dd: [string, string] }): Challenge {
  const { tt, dd, ...rest } = c;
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

/** One challenge per day, the same for the whole crew. */
export const CHALLENGES: Challenge[] = [
  ch({ id: 'reds', tt: ['Seeing red', 'Rood zien'], dd: ['Ski 4 different red pistes today', 'Ski vandaag 4 verschillende rode pistes'], icon: 'peak', progress: (d) => count(reds.filter((id) => d?.pisteCounts[id]).length, 4) }),
  ch({ id: 'anker', tt: ['Anker day', 'Ankerdag'], dd: ['Ride the Anker lift 5 times', 'Neem 5 keer de Anker lift'], icon: 'flag', progress: (d) => count(d?.liftCounts['schoberkopfl'] ?? 0, 5) }),
  ch({ id: 'sixty', tt: ['Sixty', 'Zestig'], dd: ['Hit 60 km/h', 'Haal 60 km/u'], icon: 'bolt', progress: (d) => ({ p: Math.min(1, ((d?.maxSpeed ?? 0) * 3.6) / 60), label: `${Math.round((d?.maxSpeed ?? 0) * 3.6)} / 60 km/h` }) }),
  ch({ id: 'laps', tt: ['Lap it up', 'Rondjes draaien'], dd: ['Ski 15 runs today', 'Maak vandaag 15 afdalingen'], icon: 'repeat', progress: (d) => count(d?.runs.length ?? 0, 15) }),
  ch({ id: 'vert', tt: ['3,000 down', '3.000 naar beneden'], dd: ['Ski 3,000 vertical metres today', 'Ski vandaag 3.000 hoogtemeters'], icon: 'descent', progress: (d) => ({ p: Math.min(1, (d?.vertical ?? 0) / 3000), label: `${Math.round(d?.vertical ?? 0).toLocaleString(locale())} / 3,000 m` }) }),
  ch({ id: 'early', tt: ['First chair', 'Eerste stoeltje'], dd: ['Ride your first lift before 9:00', 'Zit vóór 9:00 in je eerste lift'], icon: 'sunrise', progress: (d) => ({ p: d?.firstLift && new Date(d.firstLift).getHours() < 9 ? 1 : 0, label: d?.firstLift ? new Date(d.firstLift).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : t('not yet', 'nog niet') }) }),
  ch({ id: 'tour', tt: ['Lift tour', 'Liftentour'], dd: [`Ride all ${mountainLifts.length} lifts today`, `Neem vandaag alle ${mountainLifts.length} liften`], icon: 'lift', progress: (d) => count(mountainLifts.filter((l) => d?.liftCounts[l.id]).length, mountainLifts.length) }),
  ch({ id: 'black', tt: ['Black three', 'Drie keer zwart'], dd: [`Ski black ${black?.label ?? ''} three times`, `Ski zwarte ${black?.label ?? ''} drie keer`], icon: 'descent', progress: (d) => count(black ? d?.pisteCounts[black.id] ?? 0 : 0, 3) })
];

function hash(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Today's challenge. With speed switched off, the speed challenge is swapped for another. */
export const challengeFor = (date: string, fast = speedOn()) => {
  const list = fast ? CHALLENGES : CHALLENGES.filter((c) => c.id !== 'sixty');
  return list[hash(`mami-${date}`) % list.length];
};
