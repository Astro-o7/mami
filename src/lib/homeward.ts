// "Will I make it home?" Our stay is on the mountain, halfway up the Pannenkoeken lift. At the end
// of the afternoon, anyone whose way home needs a lift gets a heads-up before the lifts close:
// first with 20 minutes to spare, then when it's time to go. Nothing when home is downhill.
import { liftById, resort } from '../data/resort';
import { t } from './i18n';
import { routeTo } from './route';

const HOME = resort.pois.find((p) => p.kind === 'home');
/** start looking this many minutes before the lifts close */
const LOOK_MIN = 120;
const SOON_MIN = 20;
const NOW_MIN = 5;

export type HomeStage = 'soon' | 'now';
export interface HomeCheck {
  stage: HomeStage;
  /** minutes to get home */
  need: number;
  /** minutes left before the lifts close */
  left: number;
  /** the last lift on the way home */
  lift: string;
}

/** minutes after midnight of "16:00" */
const clock = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
};

export function homeCheck(now: Date, pos: { lat: number; lng: number; alt?: number }, closeAt: string): HomeCheck | null {
  if (!HOME) return null;
  const left = clock(closeAt) - (now.getHours() * 60 + now.getMinutes());
  if (left > LOOK_MIN || left < -5) return null;
  const r = routeTo(pos, { lat: HOME.pos[0], lng: HOME.pos[1] });
  const lifts = r?.steps.filter((s) => s.kind === 'lift') ?? [];
  if (!r || !lifts.length) return null; // home is downhill (or you're there)
  const need = Math.max(1, Math.round(r.seconds / 60));
  const spare = left - need;
  const stage: HomeStage | null = spare <= NOW_MIN ? 'now' : spare <= SOON_MIN ? 'soon' : null;
  return stage && { stage, need, left, lift: lifts[lifts.length - 1].id };
}

export function homeMessage(c: HomeCheck, closeAt: string): { title: string; body: string } {
  const lift = liftById.get(c.lift)?.name ?? '';
  return c.stage === 'now'
    ? {
        title: t('Time to head home', 'Tijd om naar huis te gaan'),
        body: c.left < c.need ? t(`The lifts close at ${closeAt}: the ${lift} may be closed by the time you get there.`, `De liften sluiten om ${closeAt}: de ${lift} is misschien dicht als je er bent.`) : t(`The lifts close at ${closeAt}. Home takes you ~${c.need} min, via the ${lift}.`, `De liften sluiten om ${closeAt}. Naar huis kost je ~${c.need} min, via de ${lift}.`)
      }
    : {
        title: t('Lifts close soon', 'Liften sluiten bijna'),
        body: t(`At ${closeAt}. Your way home needs the ${lift} (~${c.need} min): one more run, then go.`, `Om ${closeAt}. Je weg naar huis gaat via de ${lift} (~${c.need} min): nog één afdaling, dan gaan.`)
      };
}
