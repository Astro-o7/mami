// Battery saver slows the GPS down, so speeds and race times become unreliable. Apps can't switch
// it themselves, so Mami asks: turn it off when the ski day starts, and back on when it ends. Each
// ask is a notification that opens the switch, plus a popup when the app is on screen. Both can be
// switched off (Settings, or 'Don't ask again').
import { t } from './i18n';
import { batteryStatus, cancelSaverNudge, hasNativePower, isIosApp as ios, saverNudge } from './power';
import { ls } from './safeStorage';
import { store } from './store';

const KEY = 'mami.saverWasOn';
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

export type SaverAsk = 'off' | 'on';

function ask(kind: SaverAsk) {
  void saverNudge(
    kind === 'off'
      ? {
          title: ios() ? t('Low Power Mode is on', 'Energiebesparingsmodus staat aan') : t('Battery saver is on', 'Batterijbesparing staat aan'),
          text: ios()
            ? t('It slows the GPS down, so your speeds and race times would be off. Turn it off in Control Centre (the battery icon) for your ski day.', 'Die remt de GPS af, waardoor je snelheden en racetijden niet kloppen. Zet hem uit in het Bedieningspaneel (het batterij-icoon) voor je skidag.')
            : t('It slows the GPS down, so your speeds and race times would be off. Tap to turn it off for your ski day.', 'Die remt de GPS af, waardoor je snelheden en racetijden niet kloppen. Tik om hem uit te zetten voor je skidag.'),
          button: t('Turn off', 'Uitzetten'),
          channel: t('Tips', 'Tips')
        }
      : {
          title: t('Ski day done', 'Skidag klaar'),
          text: ios()
            ? t('Mami has stopped measuring: turn Low Power Mode back on in Control Centre if you like.', 'Mami meet niet meer: zet Energiebesparingsmodus desgewenst weer aan in het Bedieningspaneel.')
            : t('Tap to turn battery saver back on.', 'Tik om batterijbesparing weer aan te zetten.'),
          button: t('Turn on', 'Aanzetten'),
          channel: t('Tips', 'Tips')
        }
  );
  if (!hidden()) store.set({ saverAsk: kind });
}

/** The ski day started (recording, not waiting for the first lift). */
const wanted = () => store.get().settings.saverReminder !== false;

export async function saverDayStart(day: string) {
  if (!hasNativePower() || !wanted() || ls.get(KEY) === day) return; // asked already today (e.g. the app restarted)
  const { saver } = await batteryStatus();
  if (saver !== 'todo') return;
  ls.set(KEY, day);
  ask('off');
}

/** The ski day ended (it really recorded, not only waited for a first lift): ask to turn it back on. */
export async function saverDayEnd(recorded = true) {
  ls.remove(KEY);
  void cancelSaverNudge();
  if (store.get().saverAsk === 'off') store.set({ saverAsk: undefined });
  if (!recorded || !hasNativePower() || !wanted()) return;
  const { saver } = await batteryStatus();
  if (saver === 'ok') ask('on'); // already on: nothing to ask
}
