import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Seg } from '../components/motion';
import { t, kmh, locale } from '../lib/i18n';
import { Icon } from '../components/icons';
import { Avatar } from '../components/ui';
import type { Mountain3DApi, ReplayTrack } from '../components/Mountain3D';
import { trackAt } from '../lib/trackAt';
import { fmtTime } from '../lib/geo';
import { loadPoints } from '../lib/services';
import { speedOn, useStore } from '../lib/store';

const Mountain3D = lazy(() => import('../components/Mountain3D').then((m) => ({ default: m.Mountain3D })));

const SPEEDS = [60, 300, 900];

/** The day played back on the 3D mountain: you and every crew member who shared their track. */
export function Replay({ date, onClose }: { date: string; onClose: () => void }) {
  const me = useStore((s) => s.me)!;
  const backend = useStore((s) => s.backend)!;
  const [tracks, setTracks] = useState<ReplayTrack[] | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(SPEEDS[1]);
  const [follow, setFollow] = useState<string | null>(me.uid);
  const api = useRef<Mountain3DApi | null>(null);
  const fast = useStore(speedOn);

  useEffect(() => {
    let alive = true;
    (async () => {
      const mine = await loadPoints(date);
      const flat: number[] = [];
      let last = -Infinity;
      for (const p of mine) {
        if (p.t - last < 5000) continue;
        last = p.t;
        flat.push(p.t, p.lat, p.lng, p.v);
      }
      const others = (await backend.getTracks(date).catch(() => [])).filter((x) => x.uid !== me.uid);
      const all: ReplayTrack[] = [...(flat.length >= 8 ? [{ uid: me.uid, name: me.name, color: me.color, flat }] : []), ...others];
      if (!alive) return;
      setTracks(all);
      const start = Math.min(...all.map((x) => x.flat[0]));
      setTime(Number.isFinite(start) ? start : 0);
      if (!all.some((x) => x.uid === me.uid)) setFollow(all[0]?.uid ?? null);
      setPlaying(all.length > 0);
    })();
    return () => {
      alive = false;
    };
  }, [date]);

  const start = tracks?.length ? Math.min(...tracks.map((x) => x.flat[0])) : 0;
  const end = tracks?.length ? Math.max(...tracks.map((x) => x.flat[x.flat.length - 4])) : 0;

  // the clock: requestAnimationFrame, `speed` seconds of the day per real second
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const step = (now: number) => {
      const dt = now - prev;
      prev = now;
      setTime((x) => {
        const next = x + dt * speed;
        if (next >= end) {
          setPlaying(false);
          return end;
        }
        return next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, end]);

  // follow-cam
  useEffect(() => {
    const tr = follow && tracks?.find((x) => x.uid === follow);
    const at = tr && trackAt(tr.flat, time);
    if (at) api.current?.follow(at.lat, at.lng);
  }, [time, follow, tracks]);

  return (
    <div className="screen full" style={{ position: 'fixed', inset: 0, zIndex: 1800, background: 'var(--bg)' }}>
      <Suspense fallback={<div className="map" />}>
        <Mountain3D members={[]} meUid={me.uid} meetups={[]} replay={tracks ?? undefined} replayT={time} onReady={(a) => (api.current = a)} />
      </Suspense>

      <div className="map-overlay-top" style={{ justifyContent: 'space-between' }}>
        <button className="icon-btn" onClick={onClose} aria-label={t('Back', 'Terug')}>
          <Icon name="back" />
        </button>
        <div className="chip" style={{ background: 'rgba(16,29,61,.92)' }}>
          {t('Replay', 'Terugkijken')} · {new Date(date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' })}
        </div>
      </div>

      <div className="replay-bar">
        {tracks === null && <div className="muted center">{t('Loading the day…', 'De dag wordt geladen…')}</div>}
        {tracks?.length === 0 && <div className="muted center">{t('No tracks for this day yet.', 'Nog geen routes voor deze dag.')}</div>}
        {!!tracks?.length && (
          <>
            <div className="flex" style={{ gap: 10 }}>
              <button className="icon-btn accent" style={{ width: 44, height: 44 }} onClick={() => (time >= end ? (setTime(start), setPlaying(true)) : setPlaying((p) => !p))} aria-label={playing ? t('Pause', 'Pauze') : t('Play', 'Afspelen')}>
                <Icon name={playing ? 'bars' : 'play'} />
              </button>
              <div style={{ flex: 1 }}>
                <div className="between">
                  <span className="num" style={{ fontSize: 22 }}>{fmtTime(time)}</span>
                  <Seg style={{ padding: 2 }}>
                    {SPEEDS.map((x) => (
                      <button key={x} className={speed === x ? 'on' : ''} onClick={() => setSpeed(x)} style={{ padding: '4px 8px', fontSize: 12 }}>
                        ×{x}
                      </button>
                    ))}
                  </Seg>
                </div>
                <input type="range" min={start} max={end} step={1000} value={time} onChange={(e) => setTime(Number(e.target.value))} aria-label={t('Time of day', 'Tijdstip')} />
              </div>
            </div>
            <div className="chips" style={{ marginTop: 8, gap: 6 }}>
              {tracks.map((tr) => {
                const at = trackAt(tr.flat, time);
                return (
                  <button
                    key={tr.uid}
                    className={`crew-chip ${follow === tr.uid ? 'on' : ''}`}
                    style={follow === tr.uid ? { borderColor: 'var(--accent)' } : undefined}
                    onClick={() => setFollow((f) => (f === tr.uid ? null : tr.uid))}
                  >
                    <Avatar uid={tr.uid} name={tr.name} color={tr.color} />
                    <span style={{ display: 'grid', textAlign: 'left' }}>
                      <b>{tr.uid === me.uid ? t('You', 'Jij') : tr.name.split(' ')[0]}</b>
                      <span className="muted">{at ? (fast ? `${Math.round(at.v * 3.6)} ${kmh()}` : at.v > 2 ? t('Skiing', 'Skiën') : '·') : '–'}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="muted small" style={{ marginTop: 6 }}>{t('Tap someone to follow them with the camera.', 'Tik iemand aan om ze met de camera te volgen.')}</div>
          </>
        )}
      </div>
    </div>
  );
}
