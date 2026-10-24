// Ghost race: ski a piste against a crew member's best time. The ghost skis at an even pace
// over the timed stretch (top 12% to bottom 12%, same as the race timer), and the phone calls
// out the gap.
import { t, lang } from './i18n';
import { pisteById } from '../data/resort';
import { projectOnPath } from './geo';
import { pisteLength } from './tracker/analyze';
import type { TrackPoint } from './tracker/types';
import { store, toast, type Ghost } from './store';

let started: number | null = null;
let off = 0;
let lastCall = 0;

export function say(text: string) {
  try {
    if (!('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang() === 'nl' ? 'nl-NL' : 'en-GB';
    u.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  } catch {
    /* no voice on this device — the card on the Ski screen still shows the gap */
  }
}

const secs = (ms: number) => {
  const s = Math.abs(ms) / 1000;
  return s < 10 ? s.toFixed(1).replace('.', lang() === 'nl' ? ',' : '.') : String(Math.round(s));
};

export function armGhost(g: Omit<Ghost, 'phase'>) {
  started = null;
  off = 0;
  store.set({ ghost: { ...g, phase: 'waiting' } });
  const p = pisteById.get(g.piste);
  toast('timer', t(`Ghost race vs ${g.name}`, `Ghost race tegen ${g.name}`), t(`Ski piste ${p?.label} from the top. Voice call-outs on the way down.`, `Skie piste ${p?.label} vanaf de top. Je hoort onderweg hoe je ervoor staat.`));
}

export function clearGhost() {
  started = null;
  store.set({ ghost: undefined });
}

const patch = (g: Partial<Ghost>) => store.set((s) => (s.ghost ? { ghost: { ...s.ghost, ...g } } : {}));

export function ghostStep(p: TrackPoint) {
  const g = store.get().ghost;
  const piste = g && pisteById.get(g.piste);
  if (!g || !piste) return;
  const len = pisteLength(piste.id);
  const pr = projectOnPath(p.lat, p.lng, piste.path);
  if (pr.dist > 40) {
    if (++off > 5 && started != null) {
      started = null;
      if (g.phase === 'racing') {
        patch({ phase: 'waiting', gap: undefined });
        say(t('You left the piste. Race reset.', 'Je bent van de piste af. Race opnieuw.'));
      }
    }
    return;
  }
  off = 0;
  if (pr.along <= len * 0.12) {
    started = p.t; // the clock starts when you leave the top zone
    if (g.phase === 'done') patch({ phase: 'waiting', gap: undefined, result: undefined });
    return;
  }
  if (started == null) return;
  if (g.phase === 'waiting') {
    patch({ phase: 'racing', gap: 0 });
    say(t(`Go! Racing ${g.name}.`, `Go! Race tegen ${g.name}.`));
    lastCall = p.t;
    return;
  }
  const elapsed = p.t - started;
  if (pr.along >= len * 0.88) {
    const diff = g.ms - elapsed;
    started = null;
    patch({ phase: 'done', result: elapsed, gap: diff });
    const msg = diff > 0 ? t(`You beat ${g.name} by ${secs(diff)} seconds!`, `Je verslaat ${g.name} met ${secs(diff)} seconden!`) : t(`${g.name} wins by ${secs(diff)} seconds.`, `${g.name} wint met ${secs(diff)} seconden.`);
    say(msg);
    toast(diff > 0 ? 'trophy' : 'timer', msg, undefined, 8000, diff > 0 ? 'gold' : undefined);
    return;
  }
  const progress = (pr.along - len * 0.12) / (len * 0.76);
  const gap = progress * g.ms - elapsed;
  patch({ gap });
  if (p.t - lastCall > 12_000) {
    lastCall = p.t;
    say(gap >= 0 ? t(`${secs(gap)} seconds ahead`, `${secs(gap)} seconden voor`) : t(`${secs(gap)} seconds behind`, `${secs(gap)} seconden achter`));
  }
}
