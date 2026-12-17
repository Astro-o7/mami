// The voice coach: after each run, once you're on the lift, a few spoken words about it.
// What the turn analysis found (carve score, the weaker side), the top speed and the sprint.
import { t, lang } from './i18n';
import { turnStats, type DayTurn } from './turns';

export interface RunTalk {
  turns: readonly DayTurn[];
  /** top speed, m/s (left out with the sporty bits off) */
  maxSpeed?: number;
  sprint?: { name: string; ms: number; rank: number; of: number };
}

const num = (x: number, d = 0) => x.toLocaleString(lang() === 'nl' ? 'nl-NL' : 'en-GB', { maximumFractionDigits: d, minimumFractionDigits: d });

/** What the coach says about a run, in the app's language. */
export function runTalk(r: RunTalk): string {
  const out = [t('Run done.', 'Afdaling klaar.')];
  const st = turnStats(r.turns);
  if (st) {
    out.push(t(`${st.count} turns, carve score ${st.score}.`, `${st.count} bochten, carvescore ${st.score}.`));
    const gap = Math.round(Math.abs(st.leanLeft - st.leanRight));
    if (st.left && st.right && gap >= 4) {
      const weak = st.leanLeft < st.leanRight;
      out.push(weak ? t(`Your left turns lean ${gap} degrees less than your right.`, `Je bochten naar links kantel je ${gap} graden minder dan naar rechts.`) : t(`Your right turns lean ${gap} degrees less than your left.`, `Je bochten naar rechts kantel je ${gap} graden minder dan naar links.`));
    } else if (st.left && st.right) out.push(t('Left and right just as deep, nice.', 'Links en rechts even diep, mooi.'));
    out.push(t(`Hardest turn ${Math.round(st.max.lean)} degrees.`, `Sterkste bocht ${Math.round(st.max.lean)} graden.`));
  }
  if (r.maxSpeed) out.push(t(`Top speed ${Math.round(r.maxSpeed * 3.6)} kilometres an hour.`, `Topsnelheid ${Math.round(r.maxSpeed * 3.6)} kilometer per uur.`));
  if (r.sprint) {
    const s = r.sprint;
    const place = s.of > 1 ? t(`, place ${s.rank} of ${s.of}`, `, plaats ${s.rank} van ${s.of}`) : '';
    out.push(t(`${s.name}: ${num(s.ms / 1000, 1)} seconds${place}.`, `${s.name}: ${num(s.ms / 1000, 1)} seconden${place}.`));
  }
  return out.join(' ');
}
