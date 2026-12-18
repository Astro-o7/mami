import { useEffect, useState } from 'react';
import { AnimatePresence, m } from 'motion/react';
import { t, runsWord } from '../lib/i18n';
import { fmtKm } from '../lib/geo';
import { stopTracking } from '../lib/services';
import { useStore } from '../lib/store';

/**
 * A slim bar on every page while a ski day is being recorded: you always see that it runs, and
 * you can end it from anywhere. The first tap on Stop only asks "sure?", so a thumb in a glove
 * can't end the day by accident.
 */
export function RecordingBar() {
  const tracking = useStore((s) => s.tracking);
  const demo = useStore((s) => s.demo);
  const standby = useStore((s) => s.standby);
  const day = useStore((s) => s.days[s.todayKey]);
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const id = setTimeout(() => setArmed(false), 3500);
    return () => clearTimeout(id);
  }, [armed]);
  useEffect(() => {
    if (!tracking) setArmed(false);
  }, [tracking]);

  const label = demo
    ? t('Demo ride', 'Demorit')
    : standby
      ? t('Waiting for your first lift', 'Wacht op je eerste lift')
      : `${t('Recording', 'Opname loopt')} · ${day?.runs.length ?? 0} ${runsWord(day?.runs.length ?? 0)} · ${fmtKm(day?.skiDistance ?? 0)} km`;
  const stop = () => {
    if (!armed) return setArmed(true);
    setArmed(false);
    void stopTracking(demo ? t('Demo ride ended.', 'Demorit gestopt.') : standby ? t('Auto-tracking is paused for today.', 'Automatisch meten staat vandaag uit.') : t('Your day is saved.', 'Je dag is opgeslagen.'), { manual: !demo });
  };

  return (
    <AnimatePresence initial={false}>
      {tracking && (
        <m.div
          className={`rec-bar ${standby ? 'wait' : ''}`}
          role="status"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0, transition: { duration: 0.18 } }}
          transition={{ duration: 0.28, ease: [0.25, 1, 0.5, 1] }}
        >
          <div className="rec-in">
            <i className="rec-dot" aria-hidden="true" />
            <span className="rec-text">{label}</span>
            <button className={`rec-stop ${armed ? 'armed' : ''}`} onClick={stop}>
              {armed ? t('Sure?', 'Zeker?') : standby && !demo ? t('Not today', 'Vandaag niet') : t('Stop', 'Stop')}
            </button>
          </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
