import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { askBatteryExemption, askLocationIos, askNotifications, batteryStatus, isAndroidApp, isIosApp, isNative, locationStatus, openAppSettings, openBatterySaver, type Check, type LocationGap } from '../lib/power';
import { ls } from '../lib/safeStorage';
import { store, useStore } from '../lib/store';
import { Icon } from './icons';
import { Modal } from './ui';

const KEY = 'mami.pocket';
export const pocketSeen = () => !!ls.get(KEY);

function Step({ state, title, body, action, onAction }: { state: Check; title: string; body: string; action?: string; onAction?: () => void }) {
  return (
    <div className={`pocket-step ${state}`}>
      <span className="pocket-mark" aria-hidden="true">
        {state === 'ok' ? <Icon name="check" size={16} /> : state === 'todo' ? <Icon name="alert" size={16} /> : <i />}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>{title}</b>
        <div className="muted small">{body}</div>
        {action && state !== 'ok' && (
          <button className="btn sm" style={{ marginTop: 8 }} onClick={onAction}>
            {action}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * "Ready for your pocket": the phone settings that decide whether Mami keeps measuring with
 * the screen off. Shown once after the welcome, and from Settings. It re-checks whenever you
 * come back from the phone's settings.
 */
export function PocketCheck({ onClose }: { onClose: () => void }) {
  const keepAwake = useStore((s) => s.settings.keepAwake);
  const [loc, setLoc] = useState<Check>('unknown');
  const [gap, setGap] = useState<LocationGap | undefined>();
  const [bat, setBat] = useState<{ exempt: Check; saver: Check; notifications: Check }>({ exempt: 'unknown', saver: 'unknown', notifications: 'unknown' });
  useEffect(() => {
    const check = () => {
      void locationStatus().then((r) => {
        setLoc(r.state);
        setGap(r.gap);
      });
      void batteryStatus().then(setBat);
    };
    check();
    const onShow = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', check);
    };
  }, []);
  const done = () => {
    ls.set(KEY, '1');
    onClose();
  };
  const native = isNative();
  const android = isAndroidApp();
  const ios = isIosApp();
  const askLocation = () => {
    // iOS only shows a Location switch in Settings after the app has asked once: ask here first
    if (ios)
      return void askLocationIos().then(async (asked) => {
        const r = await locationStatus();
        setLoc(r.state);
        setGap(r.gap);
        if (!asked && r.state !== 'ok') void openAppSettings();
      });
    if (native) return void openAppSettings();
    // the browser only shows its question when a page asks for a position
    navigator.geolocation?.getCurrentPosition(
      () => setLoc('ok'),
      (e) => setLoc(e.code === e.PERMISSION_DENIED ? 'todo' : 'unknown'),
      { enableHighAccuracy: true, timeout: 15_000 }
    );
  };
  const all = loc === 'ok' && (!android || (bat.exempt === 'ok' && bat.saver === 'ok' && bat.notifications !== 'todo')) && (!ios || (bat.saver === 'ok' && bat.notifications !== 'todo')) && (native || keepAwake);

  return (
    <Modal onClose={done}>
      <h3>
        <Icon name="target" /> {t('Ready for your pocket', 'Klaar voor in je zak')}
      </h3>
      <div className="sub" style={{ marginBottom: 12 }}>
        {native
          ? t('Phones like to put apps to sleep. These settings keep Mami measuring all day with the screen off.', 'Telefoons zetten apps graag in slaap. Met deze instellingen blijft Mami de hele dag meten met het scherm uit.')
          : t('You are using Mami in the browser, which only measures while it is on screen. The Android and iPhone apps keep measuring in your pocket.', 'Je gebruikt Mami in de browser, en die meet alleen zolang hij op je scherm staat. De Android- en iPhone-app blijven meten in je zak.')}
      </div>

      <Step
        state={loc}
        title={t('Location: always, and precise', 'Locatie: altijd, en exact')}
        body={
          android
            ? t('Open Permissions › Location and choose “Allow all the time”, with “Use precise location” on. Without it Mami stops when the screen goes off.', 'Ga naar Machtigingen › Locatie en kies “Altijd toestaan”, met “Exacte locatie gebruiken” aan. Zonder dat stopt Mami zodra het scherm uitgaat.')
            : native
              ? t('Open Location and choose “Always”, with “Precise Location” on. Mami then keeps measuring in your pocket and starts by itself at your first lift.', 'Open Locatie en kies “Altijd”, met “Exacte locatie” aan. Dan blijft Mami meten in je zak en start hij vanzelf bij je eerste lift.')
              : t('Allow location for this site. In a browser Mami only measures while it is open on screen.', 'Sta locatie toe voor deze site. In een browser meet Mami alleen zolang hij open op je scherm staat.')
        }
        action={ios ? (gap === 'both' ? t('Allow location', 'Sta locatie toe') : t('Allow “Always”', 'Sta “Altijd” toe')) : native ? t('Open phone settings', 'Open telefooninstellingen') : loc === 'todo' ? undefined : t('Allow location', 'Sta locatie toe')}
        onAction={askLocation}
      />
      {(android || ios) && loc === 'todo' && gap && gap !== 'none' && (
        <div className="pocket-gap small" style={{ margin: '-4px 0 10px 38px' }}>
          {gap === 'always'
            ? ios
              ? t('Still missing: “Always”. With “While Using the App” Mami can’t start by itself at your first lift.', 'Nog niet goed: kies “Altijd”. Met “Bij gebruik van app” kan Mami niet vanzelf starten bij je eerste lift.')
              : t('Still missing: “Allow all the time”. “Only while using the app” stops Mami when the screen goes off.', 'Nog niet goed: kies “Altijd toestaan”. Met “Alleen tijdens gebruik van de app” stopt Mami zodra het scherm uitgaat.')
            : gap === 'precise'
              ? t('Still missing: “Use precise location” is off, so speeds and pistes would be guesses.', 'Nog niet goed: “Exacte locatie gebruiken” staat uit, dan worden snelheden en pistes gokwerk.')
              : t('Location is not allowed yet.', 'Locatie is nog niet toegestaan.')}
        </div>
      )}
      {!native && loc === 'todo' && (
        <div className="muted small" style={{ margin: '-4px 0 10px 38px' }}>
          {t('Blocked: tap the lock next to the address bar, choose Permissions and allow Location.', 'Geblokkeerd: tik op het slotje naast de adresbalk, kies Machtigingen en sta Locatie toe.')}
        </div>
      )}

      {android && (
        <>
          <Step
            state={bat.notifications}
            title={t('Notifications on', 'Meldingen aan')}
            body={t('The recording notification shows that Mami is measuring and has a Stop button. Android also needs it to keep the GPS running with the screen off.', 'De opnamemelding laat zien dat Mami meet en heeft een Stop-knop. Android heeft hem ook nodig om de GPS aan te houden met het scherm uit.')}
            action={t('Allow notifications', 'Sta meldingen toe')}
            onAction={() => void askNotifications().then((granted) => { if (!granted) void openAppSettings(); })}
          />
          <Step
            state={bat.exempt}
            title={t('No battery optimisation for Mami', 'Geen batterijoptimalisatie voor Mami')}
            body={t('Otherwise Android stops the GPS after a few minutes in your pocket. Mami itself is light: it sleeps when you stand still.', 'Anders stopt Android de GPS na een paar minuten in je zak. Mami zelf is zuinig: hij slaapt als je stilstaat.')}
            action={t('Allow in the background', 'Sta toe op de achtergrond')}
            onAction={() => void askBatteryExemption()}
          />
          <Step
            state={bat.saver}
            title={t('Battery saver off while skiing', 'Batterijbesparing uit tijdens het skiën')}
            body={t('Battery saver slows the GPS down to save power, which makes speeds and race times unreliable. Mami asks you to switch it off when your ski day starts, and back on when it ends.', 'Batterijbesparing vertraagt de GPS om stroom te sparen; snelheden en racetijden worden daar onbetrouwbaar van. Mami vraagt je hem uit te zetten als je skidag begint, en weer aan als hij klaar is.')}
            action={t('Open battery saver', 'Open batterijbesparing')}
            onAction={() => void openBatterySaver()}
          />
          <div className="muted small" style={{ margin: '2px 0 10px' }}>
            {t(
              'Samsung, Xiaomi, Huawei and OnePlus have an extra switch: in the phone settings under Battery, set Mami to “Unrestricted” or “No restrictions”, and remove it from “Sleeping apps”.',
              'Samsung, Xiaomi, Huawei en OnePlus hebben nog een eigen schakelaar: zet Mami in de telefooninstellingen onder Batterij op “Onbeperkt” of “Geen beperkingen”, en haal hem uit “Slapende apps”.'
            )}
          </div>
        </>
      )}

      {ios && (
        <>
          <Step
            state={bat.notifications}
            title={t('Notifications on', 'Meldingen aan')}
            body={t('The recording notification on your lock screen has a Stop button, and meetups and lift news reach you with the app closed.', 'De opnamemelding op je vergrendelscherm heeft een Stop-knop, en afspraken en liftnieuws komen ook binnen met de app dicht.')}
            action={t('Allow notifications', 'Sta meldingen toe')}
            onAction={() => void askNotifications().then((granted) => { if (!granted) void openAppSettings(); })}
          />
          <Step
            state={bat.saver}
            title={t('Low Power Mode off while skiing', 'Energiebesparingsmodus uit tijdens het skiën')}
            body={t('Low Power Mode slows the GPS down, which makes speeds and race times unreliable. Swipe down from the top right and tap the battery icon (or Settings › Battery). Mami reminds you at the start and end of your ski day.', 'Energiebesparingsmodus remt de GPS af, waardoor snelheden en racetijden niet kloppen. Veeg rechtsboven omlaag en tik op het batterij-icoon (of Instellingen › Batterij). Mami herinnert je eraan bij het begin en eind van je skidag.')}
          />
        </>
      )}

      {!native && (
        <Step
          state={keepAwake ? 'ok' : 'todo'}
          title={t('Keep the screen on', 'Scherm aan houden')}
          body={t('A website can’t measure with the screen off. This keeps it on while you ski (dimmed in your pocket). The Android and iPhone apps don’t need it.', 'Een website kan niet meten met het scherm uit. Hiermee blijft het aan terwijl je skiet (gedimd in je zak). De Android- en iPhone-app hebben dit niet nodig.')}
          action={t('Turn on', 'Zet aan')}
          onAction={() => store.set((s) => ({ settings: { ...s.settings, keepAwake: true } }))}
        />
      )}

      <button className={`btn block ${all ? 'primary' : ''}`} style={{ marginTop: 6 }} onClick={done}>
        {all ? t('All set', 'Alles staat goed') : t('Later', 'Later')}
      </button>
    </Modal>
  );
}
