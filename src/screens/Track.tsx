import { useEffect, useState } from 'react';
import { LogoMark } from '../brand/Logo';
import { Speedometer } from '../components/Speedometer';
import { Icon } from '../components/icons';
import { PisteName, Stat } from '../components/ui';
import { liftById, resort } from '../data/resort';
import { fmtDuration, fmtKm, haversine } from '../lib/geo';
import { startTracking, stopTracking } from '../lib/services';
import { store, useStore } from '../lib/store';
import { challengeFor } from '../lib/challenges';
import { useWeather, weatherIcon } from '../lib/weather';

export function Track({ openDay }: { openDay: (date: string) => void }) {
  const me = useStore((s) => s.me)!;
  const tracking = useStore((s) => s.tracking);
  const demo = useStore((s) => s.demo);
  const standby = useStore((s) => s.standby);
  const autoTrack = useStore((s) => s.settings.autoTrack);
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
                {standby ? (
                  'Waiting for your first lift'
                ) : (
                  <>
                    {demo ? 'Demo ride' : 'Recording'} · <span className="num" style={{ fontSize: 14 }}>{since ? fmtDuration(Date.now() - since) : ''}</span>
                  </>
                )}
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
          <button className="btn danger block" onClick={() => stopTracking(demo ? 'Demo ride ended.' : standby ? 'Auto-tracking is paused for today.' : 'Your day is saved.', { manual: !demo })}>
            <Icon name="stop" size={18} /> {demo ? 'End demo ride' : standby ? 'Not skiing today' : 'End ski day'}
          </button>
        ) : (
          <button className="btn primary block" onClick={() => startTracking()}>
            <Icon name="play" size={18} /> Start ski day
          </button>
        )}
        <div className="center muted small" style={{ marginTop: 10 }}>
          {tracking
            ? demo
              ? 'Simulated skier at Zettersfeld, in real time'
              : standby
                ? 'Recording starts by itself on your first lift'
                : autoStop
                  ? `Stops automatically at ${autoStop}`
                  : 'Tap End ski day after your last run'
            : autoTrack
              ? 'Starts by itself on your first lift tomorrow'
              : 'Start in the morning, stop after your last run'}
        </div>
        {!tracking && (
          <button className="btn sm ghost block" style={{ marginTop: 4 }} onClick={() => startTracking({ demo: true })}>
            No snow nearby? Watch a live demo ride
          </button>
        )}
      </div>

      {tracking && live && <NowLine />}

      <div className="grid3" style={{ marginTop: 10 }}>
        <Stat label="Skied today" value={fmtKm(day?.skiDistance ?? 0)} unit="km" />
        <Stat label="Top speed" value={Math.round((day?.maxSpeed ?? 0) * 3.6)} unit="km/h" />
        <Stat label="Runs" value={day?.runs.length ?? 0} />
      </div>

      <ChallengeCard />

      {!tracking && !!day?.runs.length && (
        <button className="btn block" style={{ marginTop: 10 }} onClick={() => store.set({ overlay: { kind: 'recap', date: todayKey } })}>
          <Icon name="trophy" size={18} /> Today’s recap and crew awards
        </button>
      )}

      {!!day?.runs.length && (
        <button className="card list-item" style={{ marginTop: 10, padding: '12px 14px' }} onClick={() => openDay(todayKey)}>
          <div className="ico-tile">
            <Icon name="chart" size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>Today’s speed graph and runs</div>
            <div className="muted small flex" style={{ gap: 6, marginTop: 2 }}>
              Last run {day.runs[day.runs.length - 1].primary ? <PisteName id={day.runs[day.runs.length - 1].primary!} size="sm" /> : 'off piste'} {Math.round(day.runs[day.runs.length - 1].maxSpeed * 3.6)} km/h
            </div>
          </div>
          <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
        </button>
      )}
    </div>
  );
}

/** Where you are right now: the piste you're on (or lift you're riding) and the closest lift. */
function NowLine() {
  const live = useStore((s) => s.live)!;
  const activity = useStore((s) => s.activity);
  const riding = activity === 'lift' && live.lf ? liftById.get(live.lf) : undefined;
  const nearest = resort.lifts
    .filter((l) => l.kind !== 'gondola')
    .map((l) => ({ l, d: haversine(live.lat, live.lng, l.path[0][0], l.path[0][1]) }))
    .sort((a, b) => a.d - b.d)[0];
  return (
    <div className="card" style={{ marginTop: 10, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 12 }}>
      <div className="ico-tile">
        <Icon name={riding ? 'lift' : 'pin'} size={18} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{riding ? `Riding the ${riding.name}` : live.pi ? <PisteName id={live.pi} /> : 'Off piste'}</div>
        {!riding && nearest && (
          <div className="muted small">
            Nearest lift: {nearest.l.name} · {nearest.d > 1000 ? `${(nearest.d / 1000).toFixed(1)} km` : `${Math.round(nearest.d / 10) * 10} m`}
          </div>
        )}
        {riding && <div className="muted small">Up to {Math.round(riding.path[riding.path.length - 1][2]).toLocaleString()} m</div>}
      </div>
    </div>
  );
}

/** Today's crew challenge with live progress. */
function ChallengeCard() {
  const todayKey = useStore((s) => s.todayKey);
  const day = useStore((s) => s.days[s.todayKey]);
  const crew = useStore((s) => s.stats);
  const c = challengeFor(todayKey);
  const { p, label } = c.progress(day);
  const done = crew.filter((s) => s.today?.date === todayKey && s.today.challengeDone).length;
  return (
    <div className="card" style={{ marginTop: 10, padding: '12px 14px' }}>
      <div className="flex" style={{ gap: 12 }}>
        <div className="ico-tile" style={p >= 1 ? { color: 'var(--gold)', background: 'rgba(245,200,106,.14)' } : undefined}>
          <Icon name={p >= 1 ? 'check' : c.icon} size={18} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="muted small">Today’s challenge</div>
          <div style={{ fontWeight: 700 }}>{c.title}</div>
          <div className="muted small">{c.desc}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="num" style={{ fontSize: 15, color: p >= 1 ? 'var(--gold)' : 'var(--text)' }}>{p >= 1 ? 'Done' : label}</div>
          <div className="muted small">{done} in crew</div>
        </div>
      </div>
      <div className="bar" style={{ marginTop: 10 }}>
        <i style={{ width: `${p * 100}%`, background: p >= 1 ? 'var(--gold)' : undefined }} />
      </div>
    </div>
  );
}
