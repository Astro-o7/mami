import { Icon } from './icons';
import { useEffect, useRef, useState } from 'react';
import { t } from '../lib/i18n';
import { setPocket } from '../lib/services';
import { useStore } from '../lib/store';

const HOLD_MS = 1500;

/**
 * Pocket mode (web app): a black screen that stays on, so the page keeps sharing your position.
 * Touches in a pocket do nothing; holding a finger on it for 1.5 s brings Mami back. The little
 * text drifts so it doesn't burn into an OLED screen.
 */
export function PocketMode() {
  const on = useStore((s) => s.pocket);
  const live = useStore((s) => s.live);
  const gpsError = useStore((s) => s.gpsError);
  if (!on) return null;
  return <PocketScreen last={live?.t} error={gpsError} onUnlock={() => void setPocket(false)} />;
}

/** The black pocket screen itself; the location test uses it too. */
export function PocketScreen({ last, error, onUnlock, label }: { last?: number; error?: string; onUnlock: () => void; label?: string }) {
  const [hold, setHold] = useState(0); // 0..1
  const [spot, setSpot] = useState({ x: 50, y: 45 });
  const [, tick] = useState(0);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const drift = setInterval(() => setSpot({ x: 25 + Math.random() * 50, y: 25 + Math.random() * 50 }), 30_000);
    const clock = setInterval(() => tick((n) => n + 1), 5000);
    return () => {
      clearInterval(drift);
      clearInterval(clock);
    };
  }, []);

  const stop = () => {
    if (timer.current != null) cancelAnimationFrame(timer.current);
    timer.current = null;
    setHold(0);
  };
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    const t0 = performance.now();
    const step = () => {
      const p = (performance.now() - t0) / HOLD_MS;
      if (p >= 1) {
        stop();
        onUnlock();
        return;
      }
      setHold(p);
      timer.current = requestAnimationFrame(step);
    };
    timer.current = requestAnimationFrame(step);
  };

  const age = last ? Math.max(0, Math.round((Date.now() - last) / 1000)) : null;
  const agoText = age == null ? t('waiting for GPS…', 'wacht op GPS…') : age < 60 ? t(`last position ${age} s ago`, `laatste positie ${age} s geleden`) : t(`last position ${Math.round(age / 60)} min ago`, `laatste positie ${Math.round(age / 60)} min geleden`);

  return (
    <div
      className="pocket"
      role="dialog"
      aria-label={t('Pocket mode', 'Zakmodus')}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      data-testid="pocket"
    >
      <div className="pocket-info" style={{ left: `${spot.x}%`, top: `${spot.y}%` }}>
        <div>{label ?? t('Mami is sharing your location', 'Mami deelt je locatie')}</div>
        <div>{error && (age == null || age > 30) ? (error === 'denied' ? t('Location not allowed', 'Locatie niet toegestaan') : t('No GPS signal', 'Geen GPS-signaal')) : agoText}</div>
        <div className="pocket-hint">{t('Hold your finger here to unlock', 'Houd je vinger op het scherm om te ontgrendelen')}</div>
      </div>
      {hold > 0 && (
        <svg className="pocket-ring" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="44" pathLength={1} strokeDasharray={`${hold} 1`} />
        </svg>
      )}
    </div>
  );
}

/** The button that turns pocket mode on, and says how the screen is kept on. */
export function PocketButton() {
  const tracking = useStore((s) => s.tracking);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="pocket-card card">
      <button
        className="btn block"
        onClick={async () => {
          const how = await setPocket(true);
          setNote(
            how
              ? null
              : t(
                  'This phone may still lock the screen: set Settings › Display & Brightness › Auto-Lock to Never while you ski.',
                  'Deze telefoon vergrendelt het scherm misschien toch: zet Instellingen › Scherm en helderheid › Automatisch vergrendelen op Nooit tijdens het skiën.'
                )
          );
        }}
      >
        <Icon name="moon" size={18} /> {t('Pocket mode', 'Zakmodus')}
      </button>
      <div className="muted small" style={{ marginTop: 8 }}>
        {tracking
          ? t('Black screen in your pocket: the crew keeps seeing you live. Don’t lock the phone or switch apps.', 'Zwart scherm in je zak: de crew blijft je live zien. Vergrendel de telefoon niet en wissel niet van app.')
          : t('Starts your ski day and keeps sharing your location with a black screen in your pocket.', 'Start je skidag en blijft je locatie delen met een zwart scherm in je zak.')}
      </div>
      {note && <div className="small" style={{ marginTop: 8, color: 'var(--warn, #f5a524)' }}>{note}</div>}
    </div>
  );
}
