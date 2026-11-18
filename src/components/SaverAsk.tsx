import { useEffect } from 'react';
import { t } from '../lib/i18n';
import { batteryStatus, cancelSaverNudge, isIosApp, openBatterySaver } from '../lib/power';
import { store, useStore } from '../lib/store';
import { Icon } from './icons';
import { Modal } from './ui';

/** "Turn battery saver off / back on": one tap to the phone's switch (apps can't flip it themselves). */
export function SaverAsk() {
  const kind = useStore((s) => s.saverAsk);
  // done through the notification or the phone's own toggle: close when you come back
  useEffect(() => {
    if (!kind) return;
    const check = () =>
      document.visibilityState === 'visible' &&
      void batteryStatus().then(({ saver }) => {
        if ((kind === 'off' && saver === 'ok') || (kind === 'on' && saver === 'todo')) {
          void cancelSaverNudge();
          store.set({ saverAsk: undefined });
        }
      });
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [kind]);
  if (!kind) return null;
  const close = () => store.set({ saverAsk: undefined });
  const off = kind === 'off';
  // iOS has no link to Low Power Mode: say where it is instead of a button that can't get there
  const ios = isIosApp();
  return (
    <Modal key={kind} onClose={close}>
      <h3>
        <Icon name="bolt" /> {off ? (ios ? t('Low Power Mode is on', 'Energiebesparingsmodus staat aan') : t('Battery saver is on', 'Batterijbesparing staat aan')) : t('Ski day done', 'Skidag klaar')}
      </h3>
      <div className="sub" style={{ marginBottom: 14 }}>
        {ios
          ? off
            ? t('It slows the GPS down, so your speeds and race times would be off. Swipe down from the top right corner and tap the battery icon to turn it off for your ski day.', 'Die remt de GPS af, waardoor je snelheden en racetijden niet kloppen. Veeg rechtsboven omlaag en tik op het batterij-icoon om hem uit te zetten voor je skidag.')
            : t('Mami is no longer measuring. Turn Low Power Mode back on? Swipe down from the top right corner and tap the battery icon.', 'Mami meet niet meer. Energiebesparingsmodus weer aanzetten? Veeg rechtsboven omlaag en tik op het batterij-icoon.')
          : off
          ? t('It slows the GPS down, so your speeds and race times would be off. Turn it off for your ski day; Mami reminds you to turn it back on when the day ends.', 'Die remt de GPS af, waardoor je snelheden en racetijden niet kloppen. Zet hem uit voor je skidag; Mami herinnert je eraan hem weer aan te zetten als de dag klaar is.')
          : t('Turn battery saver back on? Mami is no longer measuring.', 'Batterijbesparing weer aanzetten? Mami meet niet meer.')}
      </div>
      {ios ? (
        <button
          className="btn primary block"
          onClick={() => {
            void cancelSaverNudge();
            close();
          }}
        >
          {t('Got it', 'Begrepen')}
        </button>
      ) : (
        <>
          <button
            className="btn primary block"
            onClick={() => {
              void cancelSaverNudge();
              void openBatterySaver();
              close();
            }}
          >
            {off ? t('Turn battery saver off', 'Zet batterijbesparing uit') : t('Turn battery saver on', 'Zet batterijbesparing aan')}
          </button>
          <button className="btn ghost block mt" onClick={close}>
            {t('Not now', 'Nu niet')}
          </button>
        </>
      )}
      <button
        className="btn sm ghost block"
        style={{ color: 'var(--muted)' }}
        onClick={() => {
          void cancelSaverNudge();
          store.set((s) => ({ settings: { ...s.settings, saverReminder: false } }));
          close();
        }}
      >
        {t("Don't ask again (Settings › Ski day)", 'Niet meer vragen (Instellingen › Skidag)')}
      </button>
    </Modal>
  );
}
