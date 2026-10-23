import { useEffect, useState } from 'react';
import { LogoMark } from '../brand/Logo';
import { Speedometer } from '../components/Speedometer';
import { Icon } from '../components/icons';
import { PisteName, Section, Stat } from '../components/ui';
import { fmtDuration, fmtKm, fmtTime } from '../lib/geo';
import { startTracking, stopTracking } from '../lib/services';
import { useStore } from '../lib/store';
import { useWeather, weatherIcon } from '../lib/weather';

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
  const greet = hour < 11 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const kmh = (live?.v ?? 0) * 3.6;
  const stale = live && Date.now() - live.t > 20_000;
  const acc = live?.acc;

  return (
    <div className="screen">
      <div className="topbar">
        <div className="brand">
          <LogoMark size={38} />
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{greet}</div>
            <h1>{me.name.split(' ')[0]}</h1>
          </div>
        </div>
        {wx && (
          <div className="chip" title="Weather at 2,000 m">
            <Icon name={weatherIcon(wx.code)} size={16} style={{ color: 'var(--accent)' }} />
            <span className="num" style={{ fontSize: 15 }}>{Math.round(wx.temp)}°</span>
            {wx.snowToday > 0 && <span className="muted">· {wx.snowToday.toFixed(0)} cm new</span>}
          </div>
        )}
      </div>

      <div className="card" style={{ padding: '8px 16px 16px' }}>
        <Speedometer kmh={stale ? 0 : kmh} maxKmh={(day?.maxSpeed ?? 0) * 3.6} activity={activity} active={tracking} />
        <div className="between small" style={{ margin: '-4px 0 14px', minHeight: 26 }}>
          <span className="muted flex" style={{ gap: 6 }}>
            {tracking ? (
              <>
                <i style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--good)', animation: 'pulse 1.6s infinite' }} />
                {demo ? 'Demo ride' : 'Recording'} · <span className="num" style={{ fontSize: 14 }}>{since ? fmtDuration(Date.now() - since) : ''}</span>
              </>
            ) : day?.maxSpeed ? (
              <>
                <i style={{ width: 8, height: 8, borderRadius: '50%', border: '2px solid var(--bad)' }} /> Today’s top speed {Math.round(day.maxSpeed * 3.6)} km/h
              </>
            ) : (
              'Ready when you are'
            )}
          </span>
          {tracking && !demo && (
            <span className={`chip ${!acc ? '' : acc <= 10 ? 'good' : acc <= 25 ? 'warn' : 'bad'}`} style={{ padding: '3px 9px', fontSize: 11.5 }}>
              <i className="dot" />
              <span style={{ color: 'var(--text)' }}>GPS {acc ? `±${acc} m` : 'searching'}</span>
            </span>
          )}
        </div>
        {gpsError && (
          <div className="error">
            {gpsError}{' '}
            <button
              style={{ color: 'var(--accent)', fontWeight: 600 }}
              onClick={async () => {
                await stopTracking();
                await startTracking({ demo: true });
              }}
            >
              Try a demo ride instead
            </button>
          </div>
        )}
        {tracking ? (
          <button className="btn danger block" onClick={() => stopTracking(demo ? 'Demo ride ended.' : 'Your day is saved.')}>
            <Icon name="stop" size={18} /> {demo ? 'End demo ride' : 'End ski day'}
          </button>
        ) : (
          <button className="btn primary block" onClick={() => startTracking()}>
            <Icon name="play" size={18} /> Start ski day
          </button>
        )}
        <div className="center muted small" style={{ marginTop: 10 }}>
          {tracking ? (demo ? 'Simulated skier at Zettersfeld, in real time' : autoStop ? `Stops automatically at ${autoStop}` : 'Tap End ski day after your last run') : 'Start in the morning, stop after your last run'}
        </div>
        {!tracking && (
          <button className="btn sm ghost block" style={{ marginTop: 4 }} onClick={() => startTracking({ demo: true })}>
            No snow nearby? Watch a live demo ride
          </button>
        )}
      </div>

      <Section
        title="Today"
        action={
          day?.runs.length ? (
            <button className="link" onClick={() => openDay(todayKey)}>
              Speed graph <Icon name="chevron" size={14} />
            </button>
          ) : undefined
        }
      >
        <div className="grid2">
          <Stat hero icon="ski" label="Skied" value={fmtKm(day?.skiDistance ?? 0)} unit="km" />
          <Stat hero icon="lift" label="On lifts" value={fmtKm(day?.liftDistance ?? 0)} unit="km" />
        </div>
        <div className="grid3 mt" style={{ marginTop: 8 }}>
          <Stat label="Top speed" value={Math.round((day?.maxSpeed ?? 0) * 3.6)} unit="km/h" />
          <Stat label="Vertical" value={Math.round(day?.vertical ?? 0).toLocaleString()} unit="m" />
          <Stat label="Runs" value={day?.runs.length ?? 0} />
          <Stat label="Avg speed" value={Math.round((day?.avgSpeed ?? 0) * 3.6)} unit="km/h" />
          <Stat label="Ski time" value={fmtDuration(day?.skiTime ?? 0).replace(/ \d+s$/, '')} />
          <Stat label="Lift rides" value={day?.lifts.length ?? 0} />
        </div>
      </Section>

      {!!day?.runs.length && (
        <Section title="Runs">
          <div className="card tight">
            {day.runs
              .slice()
              .reverse()
              .map((r, i) => (
                <button key={r.start} className="list-item" onClick={() => openDay(todayKey)}>
                  <span className="num muted" style={{ width: 22, fontSize: 15 }}>
                    {day.runs.length - i}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{r.primary ? <PisteName id={r.primary} /> : 'Off piste'}</div>
                    <div className="muted small">
                      {fmtTime(r.start)} · {fmtKm(r.distance)} km · {Math.round(r.drop)} m down
                    </div>
                  </div>
                  <div className="value-cell">
                    {Math.round(r.maxSpeed * 3.6)}
                    <small>km/h</small>
                  </div>
                  <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
                </button>
              ))}
          </div>
        </Section>
      )}

      {wx && (
        <Section title="Forecast at 2,000 m">
          <div className="card" style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', textAlign: 'center', padding: '14px 8px' }}>
            {wx.days.map((d, i) => (
              <div key={d.date} style={{ display: 'grid', justifyItems: 'center', gap: 6 }}>
                <div className="muted small" style={{ fontWeight: 600 }}>
                  {i === 0 ? 'Today' : new Date(d.date).toLocaleDateString([], { weekday: 'short' })}
                </div>
                <Icon name={weatherIcon(d.code)} size={24} style={{ color: 'var(--accent-2)' }} />
                <div className="num" style={{ fontSize: 15 }}>
                  {Math.round(d.max)}° <span className="muted">{Math.round(d.min)}°</span>
                </div>
                <div className="small" style={{ color: 'var(--accent)', minHeight: 18 }}>{d.snow > 0 ? `${d.snow.toFixed(0)} cm` : ''}</div>
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
