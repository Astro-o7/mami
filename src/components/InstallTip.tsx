import { Icon } from './icons';
import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { isNative } from '../lib/power';
import { ls } from '../lib/safeStorage';

/** The Android app, served next to the website (the web workflow puts the latest build there). */
const APK = `${import.meta.env.BASE_URL}mami.apk`;
const KEY = 'mami.installTip';

type Kind = 'android' | 'ios' | null;
function kind(): Kind {
  if (isNative() || typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'android';
  const standalone = matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone;
  if (/iPhone|iPad|iPod/i.test(ua) && !standalone) return 'ios';
  return null;
}

let apkThere: Promise<boolean> | null = null;
/** Only offer the download when the file is really there (not on a local or test build). */
const hasApk = () => (apkThere ??= fetch(APK, { method: 'HEAD' }).then((r) => r.ok && !/text\/html/.test(r.headers.get('content-type') ?? '')).catch(() => false));

/**
 * The website on a phone: on Android a tip to get the app (it measures in a pocket, jumps,
 * notifications with the app closed), on an iPhone in Safari a tip to put Mami on the home screen.
 * Once closed, it stays away on this phone.
 */
export function InstallTip({ compact }: { compact?: boolean }) {
  const [k] = useState(kind);
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!k || ls.get(KEY)) return;
    if (k === 'ios') return setShow(true);
    void hasApk().then(setShow);
  }, [k]);
  if (!show || !k) return null;
  const close = () => {
    ls.set(KEY, '1');
    setShow(false);
  };

  if (k === 'android')
    return (
      <div className={`card install-tip ${compact ? 'compact' : ''}`}>
        <div className="between" style={{ alignItems: 'flex-start', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <b>{t('Get the Android app', 'Haal de Android-app')}</b>
            {!compact && (
              <div className="muted small" style={{ marginTop: 4 }}>
                {t('It keeps measuring with the phone in your pocket, measures your jumps on the Speeltuin, and notifies you of meetups with the app closed.', 'Die blijft meten met je telefoon in je zak, meet je sprongen in de Speeltuin, en meldt afspraken ook met de app dicht.')}
              </div>
            )}
          </div>
          <button className="icon-btn sm" aria-label={t('Not now', 'Nu niet')} onClick={close}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <a className="btn primary block" style={{ marginTop: 10 }} href={APK} download="Mami.apk">
          {t('Download the app', 'Download de app')}
        </a>
        <div className="muted small" style={{ marginTop: 6 }}>
          {t('Then open the file and allow installing from your browser.', 'Open daarna het bestand en sta installeren vanuit je browser toe.')}
        </div>
      </div>
    );

  return (
    <div className={`card install-tip ${compact ? 'compact' : ''}`}>
      <div className="between" style={{ alignItems: 'flex-start', gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <b>{t('Put Mami on your home screen', 'Zet Mami op je beginscherm')}</b>
          <div className="muted small" style={{ marginTop: 4 }}>
            {t('In Safari tap Share (the square with the arrow), then “Add to Home Screen”. Mami then opens full screen, and pocket mode works best.', 'Tik in Safari op Deel (het vierkantje met de pijl) en dan op “Zet op beginscherm”. Dan opent Mami schermvullend, en werkt de zakmodus het best.')}
          </div>
        </div>
        <button className="icon-btn sm" aria-label={t('Not now', 'Nu niet')} onClick={close}>
          <Icon name="close" size={16} />
        </button>
      </div>
    </div>
  );
}
