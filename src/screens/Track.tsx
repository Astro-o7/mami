import { LogoMark } from '../brand/Logo';
import { Speedometer } from '../components/Speedometer';
import { IconChevron, IconPlay, IconStop } from '../components/icons';
import { PisteName, Section, Stat } from '../components/ui';
import { fmtDuration, fmtKm, fmtTime } from '../lib/geo';
import { startTracking, stopTracking } from '../lib/services';
import { useStore } from '../lib/store';
import { useWeather, weatherIcon } from '../lib/weather';
import { useEffect, useState } from 'react';

export function Track({ openDay }: { openDay: (date: string) => void }) {
  const me = useStore((s) => s.me)!;
  const tracking = useStore((s) => s.tracking);
  const demo = useStore((s) => s.demo);
  const since = useStore((s) => s.trackingSince);
  const live = useStore((s) => s.live);
  const activity = useStore((s) => s.activity);
  const gpsError = useStore((s) => s.gpsError);
  const todayKey = useStore((s) => s.todayKey);
  const day = useStore((s) => s.days[s.todayKey]);
  const autoStop = useStore((s) => s.settings.autoStop);
  const wx = useWeather();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!tracking) return;
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [tracking]);

  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Good morning' : hour < 17 ? 'Enjoy the slopes' : 'Good evening';
  const kmh = (live?.v ?? 0) * 3.6;
  const stale = live && Date.now() - live.t > 20_000;
  const acc = live?.acc;

  return (
    <div className="screen">
      <div className="topbar">
        <div className="brand">
          <LogoMark size={40} />
          <div>
            <div className="eyebrow">{greet}</div>
            <h1>{me.name.split(' ')[0]}</h1>
          </div>
        </div>
        {wx && (
          <div className="chip" title="Weather at 2,000 m">
            {weatherIcon(wx.code)} <span className="num">{Math.round(wx.temp)}°</span>
            {wx.snowToday > 0 && <span>· ❄️ {wx.snowToday.toFixed(0)} cm</span>}
          </div>
        )}
      </div>

      <div className="card" style={{ paddingTop: 10 }}>
        <Speedometer kmh={stale ? 0 : kmh} maxKmh={(day?.maxSpeed ?? 0) * 3.6} activity={activity} active={tracking} />
        <div className="between small" style={{ margin: '-6px 4px 12px' }}>
          <span className="muted">
            {tracking ? (
              <>
                <span style={{ color: 'var(--good)' }}>●</span> {demo ? 'Demo ride' : 'Recording'} · {since ? fmtDuration(Date.now() - since) : ''}
              </>
            ) : (
              'Ready when you are'
            )}
          </span>
          {tracking && (
            <span className={`chip ${!acc ? '' : acc <= 10 ? 'good' : acc <= 25 ? 'warn' : 'bad'}`} style={{ padding: '3px 9px', fontSize: 11.5 }}>
              GPS {acc ? `±${acc} m` : 'searching…'}
            </span>
          )}
        </div>
        {gpsError && (
          <div className="error">
            {gpsError}{' '}
            <button
              className="link"
              style={{ color: 'var(--ice)', fontWeight: 700 }}
              onClick={async () => {
                await stopTracking();
                await startTracking({ demo: true });
              }}
            >
              Try a demo ride instead
            </button>
          </div>
        )}
        <div className="track-cta">
          {tracking ? (
            <button className="btn danger block" onClick={() => stopTracking(demo ? 'Demo ride ended.' : 'Day saved. See you on the slopes tomorrow! ⛷️')}>
              <IconStop width={18} /> End ski day
            </button>
          ) : (
            <button className="btn primary block" onClick={() => startTracking()}>
              <IconPlay width={18} /> Start ski day
            </button>
          )}
        </div>
        <div className="center muted small" style={{ marginTop: 8 }}>
          {tracking ? (demo ? 'A simulated skier at Zettersfeld, in real time' : autoStop ? `Stops automatically at ${autoStop}` : '') : 'Turn on in the morning, off after the last run'}
        </div>
        {!tracking && (
          <button className="btn sm ghost block" style={{ marginTop: 6 }} onClick={() => startTracking({ demo: true })}>
            No snow nearby? Watch a live demo ride
          </button>
        )}
      </div>

      <Section
        title="Today"
        action={
          day?.runs.length ? (
            <button className="link" onClick={() => openDay(todayKey)}>
              Speed graph →
            </button>
          ) : undefined
        }
      >
        <div className="grid2">
          <Stat hero icon="⛷️" label="Skied" value={fmtKm(day?.skiDistance ?? 0)} unit="km" />
          <Stat hero icon="🚡" label="On lifts" value={fmtKm(day?.liftDistance ?? 0)} unit="km" />
        </div>
        <div className="grid3 mt">
          <Stat label="Top speed" value={Math.round((day?.maxSpeed ?? 0) * 3.6)} unit="km/h" />
          <Stat label="Vertical" value={Math.round(day?.vertical ?? 0).toLocaleString()} unit="m" />
          <Stat label="Runs" value={day?.runs.length ?? 0} />
        </div>
        <div className="grid3 mt">
          <Stat label="Avg speed" value={Math.round((day?.avgSpeed ?? 0) * 3.6)} unit="km/h" />
          <Stat label="Ski time" value={fmtDuration(day?.skiTime ?? 0).replace(/ \d+s$/, '')} />
          <Stat label="Lifts" value={day?.lifts.length ?? 0} />
        </div>
      </Section>

      {!!day?.runs.length && (
        <Section title="Runs">
          <div className="card tight">
            {day.runs
              .slice()
              .reverse()
              .map((r, i) => (
                <button key={r.start} className="list-item" style={{ width: '100%', textAlign: 'left' }} onClick={() => openDay(todayKey)}>
                  <div className="rank">{day.runs.length - i}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>{r.primary ? <PisteName id={r.primary} /> : 'Freeride'}</div>
                    <div className="muted small">
                      {fmtTime(r.start)} · {fmtKm(r.distance)} km · {Math.round(r.drop)} m ↓
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="num" style={{ fontWeight: 800 }}>
                      {Math.round(r.maxSpeed * 3.6)}
                      <span className="muted small"> km/h</span>
                    </div>
                  </div>
                  <IconChevron width={16} className="muted" />
                </button>
              ))}
          </div>
        </Section>
      )}

      {wx && (
        <Section title="Forecast · 2,000 m">
          <div className="card tight" style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', textAlign: 'center' }}>
            {wx.days.map((d, i) => (
              <div key={d.date}>
                <div className="muted small" style={{ fontWeight: 700 }}>
                  {i === 0 ? 'Today' : new Date(d.date).toLocaleDateString([], { weekday: 'short' })}
                </div>
                <div style={{ fontSize: 24, margin: '4px 0' }}>{weatherIcon(d.code)}</div>
                <div className="num small" style={{ fontWeight: 800 }}>
                  {Math.round(d.max)}° <span className="muted">{Math.round(d.min)}°</span>
                </div>
                {d.snow > 0 && <div className="small" style={{ color: 'var(--ice)' }}>❄️ {d.snow.toFixed(0)}cm</div>}
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
