// Where someone is, in words: "In the Peppo lift", "At Peppo's", "On 4a". Used by the live
// crew list, where a dot on a map is less useful than a sentence.
import { t } from './i18n';
import { pisteLines, resort } from '../data/resort';
import { haversine, projectOnPath } from './geo';
import type { Activity } from './tracker/types';

export interface Place {
  /** a piste to show as a sign next to the text */
  piste?: string;
  text: string;
}

const NEAR_HUT = 80;
const NEAR_LIFT = 50;
const NEAR_PISTE = 60;

export function describePlace(lat: number, lng: number, activity: Activity): Place {
  const nearest = <T,>(items: T[], dist: (x: T) => number, max: number) => {
    let best: T | undefined;
    let d = max;
    for (const x of items) {
      const dx = dist(x);
      if (dx < d) (d = dx), (best = x);
    }
    return best;
  };

  if (activity === 'lift') {
    const lift = nearest(resort.lifts, (l) => projectOnPath(lat, lng, l.path).dist, NEAR_LIFT * 2);
    if (lift) return { text: t(`In the ${lift.name}`, `In de ${lift.name}`) };
  }
  const poi = nearest(
    resort.pois.filter((p) => p.kind === 'hut' || p.kind === 'home'),
    (p) => haversine(lat, lng, p.pos[0], p.pos[1]),
    NEAR_HUT
  );
  if (poi && activity !== 'ski') return { text: t(`At ${poi.name}`, `Bij ${poi.name}`) };
  if (activity !== 'lift') {
    const piste = nearest(resort.pistes, (p) => Math.min(...pisteLines(p).map((l) => projectOnPath(lat, lng, l).dist)), NEAR_PISTE);
    if (piste) return { piste: piste.id, text: activity === 'ski' ? t('Skiing', 'In afdaling') : t('Paused', 'Pauze') };
  }
  const lift = nearest(resort.lifts, (l) => haversine(lat, lng, l.path[0][0], l.path[0][1]), NEAR_LIFT * 2);
  if (lift) return { text: t(`At the ${lift.name}`, `Bij de ${lift.name}`) };
  return { text: activity === 'ski' ? t('Off piste', 'Buiten de piste') : t('On the mountain', 'Op de berg') };
}

/** "just now", "4 min ago", "1 h ago" */
export function ago(ts: number, now = Date.now()) {
  const m = Math.round((now - ts) / 60_000);
  if (m < 1) return t('just now', 'zojuist');
  if (m < 60) return t(`${m} min ago`, `${m} min geleden`);
  return t(`${Math.round(m / 60)} h ago`, `${Math.round(m / 60)} u geleden`);
}
