// Battery saver slows the GPS down, so speeds and race times become unreliable. Apps can't switch
// it themselves, so Mami asks: turn it off when the ski day starts, and (only if it was on before)
// back on when the day ends. Each ask is a notification that opens the switch, plus a popup when
// the app is on screen.
import { t } from './i18n';
import { batteryStatus, cancelSaverNudge, isAndroidApp, saverNudge } from './power';
import { ls } from './safeStorage';
import { store } from './store';

const KEY = 'mami.saverWasOn';
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export type SaverAsk = 'off' | 'on';

function ask(kind: SaverAsk) {
  void saverNudge(
    kind === 'off'
      ? {
          title: t('Battery saver is on', 'Batterijbesparing staat aan'),
          text: t('It slows the GPS down, so your speeds and race times would be off. Tap to turn it off for your ski day.', 'Die remt de GPS af, waardoor je snelheden en racetijden niet kloppen. Tik om hem uit te zetten voor je skidag.'),
          button: t('Turn off', 'Uitzetten'),
          channel: t('Tips', 'Tips')
        }
      : {
          title: t('Ski day done', 'Skidag klaar'),
          text: t('Battery saver was on this morning. Tap to turn it back on.', 'Batterijbesparing stond vanochtend aan. Tik om hem weer aan te zetten.'),
          button: t('Turn on', 'Aanzetten'),
          channel: t('Tips', 'Tips')
        }
  );
  if (!hidden()) store.set({ saverAsk: kind });
}

/** The ski day started (recording, not waiting for the first lift). */
export async function saverDayStart(day: string) {
  if (!isAndroidApp() || ls.get(KEY) === day) return; // asked already today (e.g. the app restarted)
  const { saver } = await batteryStatus();
  if (saver !== 'todo') return;
  ls.set(KEY, day);
  ask('off');
}

/** The ski day ended: only ask to turn it back on if it was on when the day started. */
export async function saverDayEnd() {
  const was = ls.get(KEY);
  ls.remove(KEY);
  void cancelSaverNudge();
  if (store.get().saverAsk === 'off') store.set({ saverAsk: undefined });
  if (!was || !isAndroidApp()) return;
  const { saver } = await batteryStatus();
  if (saver === 'ok') ask('on'); // still on (never turned off): nothing to ask
}
