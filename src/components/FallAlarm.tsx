import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { cancelFall, fallSos } from '../lib/services';
import { useStore } from '../lib/store';
import { Icon } from './icons';

/** A fall was detected: a big countdown to the crew's SOS, with "I'm OK" to stop it. */
export function FallAlarm() {
  const fall = useStore((s) => s.fall);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!fall) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [fall]);
  if (!fall) return null;
  const left = Math.max(0, Math.ceil((fall.until - now) / 1000));
  return (
    <div className="modal-bg" role="alertdialog" aria-modal="true" aria-labelledby="fall-title" style={{ zIndex: 9999, alignItems: 'center' }}>
      <div className="modal" style={{ textAlign: 'center', maxWidth: 380 }}>
        <span className="ico-tile" style={{ color: 'var(--bad)', background: 'rgba(248,113,113,.14)', margin: '0 auto', width: 52, height: 52 }}>
          <Icon name="alert" size={28} />
        </span>
        <h2 id="fall-title" style={{ margin: '12px 0 4px' }}>{t('Did you fall?', 'Ben je gevallen?')}</h2>
        <p className="muted" style={{ margin: 0 }}>
          {t('A hard knock, and you haven’t moved since. Your crew gets an SOS with your location in', 'Een harde klap, en je bewoog daarna niet meer. Je crew krijgt een SOS met je locatie over')}
        </p>
        <div className="num" style={{ fontSize: 64, fontWeight: 800, lineHeight: 1.1, color: 'var(--bad)' }} aria-live="polite">
          {left}
        </div>
        <button className="btn primary block" style={{ fontSize: 18, padding: '16px 0' }} onClick={cancelFall}>
          {t('I’m OK', 'Ik ben oké')}
        </button>
        <button className="btn danger block mt" onClick={() => void fallSos()}>
          {t('Send help now', 'Stuur nu hulp')}
        </button>
      </div>
    </div>
  );
}
