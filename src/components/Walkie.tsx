import { useRef, useState } from 'react';
import type React from 'react';
import { t, locale } from '../lib/i18n';
import { deleteVoice, sendVoice } from '../lib/services';
import { toast, useStore } from '../lib/store';
import { play, record, VOICE_MAX_MS } from '../lib/voice';
import { Avatar } from './ui';
import { Icon } from './icons';

type Rec = Awaited<ReturnType<typeof record>>;

/** Hold-to-talk: press to record (up to 15 s), let go to send. Shared by the Crew card and the map button. */
export function usePushToTalk() {
  const [rec, setRec] = useState<{ r: Rec; t0: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const tick = useRef<ReturnType<typeof setInterval>>();
  const down = useRef(false);
  const recRef = useRef<{ r: Rec; t0: number } | null>(null);
  const start = async () => {
    if (recRef.current || busy) return;
    down.current = true;
    try {
      const r = await record();
      if (!down.current) return r.cancel(); // let go before the microphone was ready
      const t0 = Date.now();
      recRef.current = { r, t0 };
      setRec(recRef.current);
      setNow(t0);
      navigator.vibrate?.(20);
      tick.current = setInterval(() => {
        setNow(Date.now());
        if (Date.now() - t0 >= VOICE_MAX_MS) void stop();
      }, 200);
    } catch {
      toast('alert', t('No microphone', 'Geen microfoon'), t('Allow Mami to use the microphone in your phone’s settings.', 'Geef Mami toegang tot de microfoon in de instellingen van je telefoon.'), 6000, 'bad');
    }
  };
  const stop = async () => {
    down.current = false;
    clearInterval(tick.current);
    const cur = recRef.current;
    recRef.current = null;
    setRec(null);
    if (!cur) return;
    setBusy(true);
    try {
      const m = await cur.r.stop();
      if (m) await sendVoice(m);
      else toast('mic', t('Hold to talk', 'Ingedrukt houden om te praten'), t('Keep the button down while you speak.', 'Houd de knop ingedrukt terwijl je praat.'), 3000);
    } catch {
      toast('alert', t('Not sent', 'Niet verstuurd'), t('No connection? Try again.', 'Geen verbinding? Probeer het nog eens.'), 5000, 'bad');
    } finally {
      setBusy(false);
    }
  };
  const left = rec ? Math.max(0, Math.ceil((VOICE_MAX_MS - (now - rec.t0)) / 1000)) : 0;
  /** 0…1 of the 15 s used */
  const used = rec ? Math.min(1, (now - rec.t0) / VOICE_MAX_MS) : 0;
  const handlers = {
    onPointerDown: (e: React.PointerEvent) => (e.preventDefault(), void start()),
    onPointerUp: () => void stop(),
    onPointerLeave: () => recRef.current && void stop(),
    onPointerCancel: () => void stop(),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault()
  };
  return { recording: !!rec, busy, left, used, handlers };
}

/**
 * Walkie-talkie: hold the button and talk (up to 15 s), let go to send. The crew hears it
 * straight away when Mami is open, or gets a notification.
 */
export function Walkie() {
  const me = useStore((s) => s.me);
  const voice = useStore((s) => s.voice) ?? [];
  const [playing, setPlaying] = useState<string | null>(null);
  const { recording, busy, left, handlers } = usePushToTalk();
  const listen = async (id: string, data: string) => {
    setPlaying(id);
    await play(data).catch(() => {});
    setPlaying((p) => (p === id ? null : p));
  };

  return (
    <div className="card">
      <button
        className={`btn block ${recording ? 'danger' : 'primary'}`}
        style={{ padding: '18px 0', fontSize: 17, touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
        {...handlers}
        disabled={busy}
        aria-label={t('Hold to talk to the crew', 'Ingedrukt houden om tegen de crew te praten')}
      >
        <Icon name="mic" size={20} /> {busy ? t('Sending…', 'Versturen…') : recording ? t(`Talking… let go to send (${left} s)`, `Praten… loslaten om te sturen (${left} s)`) : t('Hold to talk', 'Ingedrukt houden en praten')}
      </button>
      {voice.length === 0 && <div className="muted small" style={{ marginTop: 10 }}>{t('Messages from the last 6 hours show here. Everyone with Mami open hears them straight away.', 'Berichten van de laatste 6 uur staan hier. Iedereen met Mami open hoort ze meteen.')}</div>}
      {voice.slice(0, 8).map((v) => (
        <div key={v.id} className="list-item voice-row">
          <button className="voice-play" onClick={() => void listen(v.id, v.data)} aria-label={t(`Play message from ${v.byName}`, `Bericht van ${v.byName} afspelen`)}>
            <Avatar uid={v.by} name={v.byName} color={v.color} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{v.by === me?.uid ? t('You', 'Jij') : v.byName}</div>
              <div className="muted small">{new Date(v.t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })} · {Math.max(1, Math.round(v.ms / 1000))} s</div>
            </div>
            <Icon name={playing === v.id ? 'stop' : 'play'} size={18} />
          </button>
          {v.by === me?.uid && (
            <button className="icon-btn voice-del" onClick={() => deleteVoice(v)} aria-label={t('Delete for everyone', 'Verwijderen voor iedereen')}>
              <Icon name="trash" size={18} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * The walkie-talkie on the map, in thumb reach: hold to talk. A ring fills up over the 15 s and a
 * label says how long is left; a dot shows when a new message came in the last 10 minutes.
 */
export function WalkieFab() {
  const { recording, busy, left, used, handlers } = usePushToTalk();
  const me = useStore((s) => s.me);
  const fresh = useStore((s) => (s.voice ?? []).some((v) => v.by !== s.me?.uid && Date.now() - v.t < 10 * 60_000));
  if (!me) return null;
  const R = 25;
  const C = 2 * Math.PI * R;
  return (
    <div className="walkie-fab-wrap">
      {recording && (
        <div className="walkie-fab-tip" role="status">
          {t(`Talking… ${left} s`, `Praten… ${left} s`)}
        </div>
      )}
      <button
        className={`icon-btn walkie-fab ${recording ? 'on' : ''}`}
        style={{ touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
        {...handlers}
        disabled={busy}
        aria-label={t('Walkie-talkie: hold to talk to the crew', 'Walkietalkie: ingedrukt houden om tegen de crew te praten')}
      >
        {recording && (
          <svg className="walkie-ring" viewBox="0 0 56 56" aria-hidden="true">
            <circle cx="28" cy="28" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - used)} />
          </svg>
        )}
        <Icon name="mic" />
        {fresh && !recording && <i className="walkie-dot" aria-hidden="true" />}
      </button>
    </div>
  );
}
