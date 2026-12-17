// How the pistes are today, from the crew: one tap on the lift after a run ("4a: icy"), and
// everyone sees it in the feed. The latest word per piste counts; yesterday's is forgotten.
import type { SnowReport, SnowState } from './backend/types';
import { t } from './i18n';
import { dateKey, store, toast } from './store';

export const SNOW_STATES: SnowState[] = ['great', 'icy', 'slushy', 'moguls', 'busy'];

export const snowLabel = (s: SnowState) =>
  ({
    great: t('Great', 'Top'),
    icy: t('Icy', 'IJzig'),
    slushy: t('Slushy', 'Papperig'),
    moguls: t('Moguls', 'Hobbels'),
    busy: t('Busy', 'Druk')
  })[s];

export const snowEmoji: Record<SnowState, string> = { great: '✨', icy: '🧊', slushy: '💧', moguls: '〰️', busy: '👥' };

/** today's word per piste */
export function todaySnow(all: SnowReport[], date = dateKey()): Map<string, SnowReport> {
  return new Map(all.filter((r) => r.date === date).map((r) => [r.piste, r]));
}

export async function reportSnow(piste: string, state: SnowState) {
  const { backend } = store.get();
  if (!backend) return;
  try {
    await backend.setSnow({ piste, date: dateKey(), state, t: Date.now() });
    toast('check', t('Thanks!', 'Bedankt!'), t('The crew sees it in the feed.', 'De crew ziet het in de feed.'), 2500);
  } catch {
    toast('alert', t('Not sent', 'Niet verstuurd'), t('No connection? Try again.', 'Geen verbinding? Probeer het nog eens.'), 4000, 'bad');
  }
}
