import { reportSnow, SNOW_STATES, snowEmoji, snowLabel, todaySnow } from '../lib/snow';
import { PocketButton } from '../components/PocketMode';
import { InstallTip } from '../components/InstallTip';
import { isNative } from '../lib/power';
import { useEffect, useMemo, useState } from 'react';
import { PocketCheck } from '../components/PocketCheck';
import { t, locale, kmh } from '../lib/i18n';
import { Icon } from '../components/icons';
import { Modal, PisteName, Stat } from '../components/ui';
import { Rolling, Swap, Words } from '../components/motion';
import { difficultyColor, liftById, pisteById, resort } from '../data/resort';
import { SEG, isSprint, sprintName } from '../lib/segments';
import { fmtDuration, fmtKm, fmtRace, fmtTime, haversine, pathLength } from '../lib/geo';
import { EVENING_HOUR, startTracking, stopTracking } from '../lib/services';
import { extraOn, speedOn, store, useStore } from '../lib/store';
import { challengeFor } from '../lib/challenges';
import { useWeather, weatherIcon, weatherWarnings } from '../lib/weather';
import { WeatherSheet, warningText } from '../components/WeatherSheet';
import { hutName } from '../lib/fun';
import { pickPhoto } from '../lib/photos';
import { nearPark } from '../lib/park';
import { liftQueues, NO_QUEUE } from '../lib/queue';
import { DEFAULT_LIFT_ALERTS, lastRideAt, lastRideOf, reportLift, stateLabel, todayStatus } from '../lib/liftAlerts';
import { ago } from '../lib/place';

export function Track({ openDay, openCrew }: { openDay: (date: string) => void; openCrew: () => void }) {
  const extras = useStore((s) => !!s.settings.extras);
  const me = useStore((s) => s.me)!;
  const tracking = useStore((s) => s.tracking);
  const demo = useStore((s) => s.demo);
  const standby = useStore((s) => s.standby);
  const autoTrack = useStore((s) => s.settings.autoTrack);
  const live = useStore((s) => s.live);
  const activity = useStore((s) => s.activity);
  const gpsError = useStore((s) => s.gpsError);
  const [pocket, setPocket] = useState(false);
  const todayKey = useStore((s) => s.todayKey);
  const day = useStore((s) => s.days[s.todayKey]);
  const autoStop = useStore((s) => s.settings.autoStop);
  const wx = useWeather();
  const [wxOpen, setWxOpen] = useState(false);
  const fast = useStore(speedOn);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!tracking) return;
    // the recording clock; skipped while the app is in the background
    const id = setInterval(() => document.visibilityState === 'visible' && tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [tracking]);

  const hour = new Date().getHours();
  const greet = hour < 11 ? t('Good morning', 'Goedemorgen') : hour < 17 ? t('Good afternoon', 'Goedemiddag') : t('Good evening', 'Goedenavond');
  const onLift = tracking && !standby && activity === 'lift' && !!live?.lf;
  const today = new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' });

  return (
    <div className="screen">
      {pocket && <PocketCheck onClose={() => setPocket(false)} />}
      <div className="topbar" style={{ alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div className="muted small" style={{ fontWeight: 500 }}>
            {today} · Zettersfeld
          </div>
          <Words as="h1" text={`${greet}, ${me.name.split(' ')[0]}`} />
        </div>
        <div className="flex" style={{ gap: 8 }}>
          {wx && (
            <button className="chip" onClick={() => setWxOpen(true)} aria-label={t('Weather & snow', 'Weer en sneeuw')} style={{ height: 40, padding: '0 12px' }}>
              <Icon name={weatherIcon(wx.code)} size={16} style={{ color: 'var(--accent)' }} />
              <span className="num">{Math.round(wx.temp)}°</span>
              {wx.fresh > 0 && <span className="muted">· {wx.fresh} cm</span>}
              {weatherWarnings(wx).length > 0 && <Icon name="alert" size={14} style={{ color: 'var(--warn)' }} />}
            </button>
          )}
          {extras && (
            <button className="icon-btn" aria-label={t('Take a photo', 'Foto maken')} onClick={pickPhoto} style={{ width: 40, height: 40 }}>
              <Icon name="camera" size={19} />
            </button>
          )}
        </div>
      </div>

      {wx && weatherWarnings(wx).map((k) => (
        <button key={k} className="weather-warn" onClick={() => setWxOpen(true)}>
          <Icon name="alert" size={16} /> {warningText(k)}
        </button>
      ))}

      {onLift ? <LiftView /> : <Hero />}
      {wxOpen && wx && <WeatherSheet w={wx} onClose={() => setWxOpen(false)} />}

      {gpsError && (
        <div className="notice">
          <Icon name="locate" size={18} />
          <div className="grow">
            <b>{gpsError === 'denied' ? t('Mami can’t see your location', 'Mami ziet je locatie niet') : t('No GPS signal yet', 'Nog geen GPS-signaal')}</b>
            <div className="sub">
              {gpsError === 'denied'
                ? t('Allow location for Mami in your phone settings (“always” keeps measuring in your pocket).', 'Sta locatie toe voor Mami in je telefooninstellingen (“altijd” blijft meten in je zak).')
                : t('Step outside or wait a moment; it usually finds you within a minute.', 'Ga even naar buiten of wacht even; meestal vindt hij je binnen een minuut.')}
            </div>
            {gpsError === 'denied' && (
              <button className="btn sm" style={{ marginTop: 8, marginRight: 8 }} onClick={() => setPocket(true)}>
                {t('Fix it', 'Los het op')}
              </button>
            )}
            <button
              className="btn sm ghost"
              style={{ paddingLeft: 0, marginTop: 4 }}
              onClick={async () => {
                await stopTracking();
                await startTracking({ demo: true });
              }}
            >
              {t('Try a demo ride meanwhile', 'Probeer intussen een demorit')}
            </button>
          </div>
        </div>
      )}

      {!onLift && (
        <div className="statblock">
          {fast ? (
            <div>
              <span>{t('Skied', 'Geskied')}</span>
              <b>
                <Rolling text={fmtKm(day?.skiDistance ?? 0)} />
                <small>km</small>
              </b>
            </div>
          ) : (
            <div>
              <span>{t('Lift rides', 'Liftritten')}</span>
              <b>
                <Rolling text={String(day?.lifts.length ?? 0)} />
              </b>
            </div>
          )}
          <div>
            <span>{t('Vertical', 'Hoogtemeters')}</span>
            <b>
              {Math.round(day?.vertical ?? 0).toLocaleString(locale())}
              <small>m</small>
            </b>
          </div>
          <div>
            <span>{t('Runs', 'Afdalingen')}</span>
            <b>
              <Rolling text={String(day?.runs.length ?? 0)} />
            </b>
          </div>
        </div>
      )}

      {!tracking && (
        <div style={{ marginTop: 16 }}>
          <button className="btn primary block xl" onClick={() => startTracking()}>
            <Icon name="play" size={18} /> {t('Start ski day', 'Start skidag')}
          </button>
          <div className="center muted small" style={{ marginTop: 10 }}>
            {autoTrack ? t('Or let it start by itself on your first lift', 'Of laat hem vanzelf starten bij je eerste lift') : t('Start in the morning, stop after your last run', 'Start ’s ochtends, stop na je laatste afdaling')}
          </div>
        </div>
      )}

      {/* the web app on a phone without Mami's app: a black screen in the pocket keeps it sharing */}
      <InstallTip />
      {!isNative() && !demo && <PocketButton />}

      {!onLift && new Date().getHours() >= EVENING_HOUR && (
        <button className="card next-up evening-card" style={{ marginTop: 12 }} onClick={() => store.set({ overlay: { kind: 'evening', date: todayKey } })}>
          <span className="count">
            <Icon name="sunset" size={26} />
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <b style={{ display: 'block', fontSize: 16 }}>{t('Evening summary', 'Avondoverzicht')}</b>
            <span className="muted small">{t('The crew’s day, the winners and tomorrow’s weather', 'De dag van de crew, de winnaars en het weer van morgen')}</span>
          </span>
          <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
        </button>
      )}
      {!onLift && <ParkCard />}
      {!onLift && <LiftsCard />}
      {!onLift && <NextUp onOpen={openCrew} />}
      <Collected />
      <ChallengeCard />

      {!tracking && !!day?.runs.length && (
        <button className="btn block" style={{ marginTop: 10 }} onClick={() => store.set({ overlay: { kind: 'recap', date: todayKey } })}>
          <Icon name="trophy" size={18} /> {t('Today’s recap and crew awards', 'Dagoverzicht en crew-awards')}
        </button>
      )}

      {!!day?.runs.length && (
        <button className="card list-item" style={{ marginTop: 10, padding: '12px 14px' }} onClick={() => openDay(todayKey)}>
          <div className="ico-tile">
            <Icon name="chart" size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{fast ? t('Speed graph and runs', 'Snelheidsgrafiek en afdalingen') : t('Today’s runs on the map', 'Afdalingen van vandaag op de kaart')}</div>
            <div className="muted small">{t('Replay, map and every run', 'Terugkijken, kaart en elke afdaling')}</div>
          </div>
          <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
        </button>
      )}

      {tracking ? (
        <div style={{ marginTop: 22 }}>
          <button className={`btn quiet block ${standby ? '' : 'xl'}`} onClick={() => stopTracking(demo ? t('Demo ride ended.', 'Demorit gestopt.') : standby ? t('Auto-tracking is paused for today.', 'Automatisch meten staat vandaag uit.') : t('Your day is saved.', 'Je dag is opgeslagen.'), { manual: !demo })}>
            {demo ? t('End demo ride', 'Stop demorit') : standby ? t('Not skiing today', 'Vandaag niet skiën') : t('End ski day', 'Skidag afsluiten')}
          </button>
          {standby && !demo && <div className="center muted small" style={{ marginTop: 8 }}>{t('Mami is waiting for your first lift to start measuring. Not skiing? Tap above and it stops waiting for today.', 'Mami wacht op je eerste lift om te gaan meten. Ski je vandaag niet? Tik hierboven, dan stopt het wachten voor vandaag.')}</div>}
          {!demo && !standby && autoStop && <div className="center muted small" style={{ marginTop: 8 }}>{t(`Or it stops by itself at ${autoStop}`, `Of hij stopt vanzelf om ${autoStop}`)}</div>}
        </div>
      ) : (
        <button className="btn sm ghost block" style={{ marginTop: 14 }} onClick={() => startTracking({ demo: true })}>
          {t('No snow nearby? Watch a live demo ride', 'Geen sneeuw in de buurt? Bekijk een demorit')}
        </button>
      )}
    </div>
  );
}

/**
 * The top of the Ski screen: one big number (speed, or km for people who switched speed off),
 * one line saying where you are, and the recording status. Readable in a two-second glance.
 */
function Hero() {
  const tracking = useStore((s) => s.tracking);
  const demo = useStore((s) => s.demo);
  const standby = useStore((s) => s.standby);
  const since = useStore((s) => s.trackingSince);
  const live = useStore((s) => s.live);
  const activity = useStore((s) => s.activity);
  const day = useStore((s) => s.days[s.todayKey]);
  const fast = useStore(speedOn);
  const stale = !live || Date.now() - live.t > 20_000;
  const speed = tracking && !standby && !stale ? Math.round(live!.v * 3.6) : 0;
  const top = Math.round((day?.maxSpeed ?? 0) * 3.6);
  const stats = useStore((s) => s.stats);
  const meId = useStore((s) => s.me?.uid);
  const todayKey = useStore((s) => s.todayKey);
  // the one to beat: the crew's fastest today, not you
  const rival = useMemo(() => {
    let best: { name: string; kmh: number } | null = null;
    for (const m of stats) {
      if (m.uid === meId || m.today?.date !== todayKey || !m.today.maxSpeed) continue;
      const v = Math.round(m.today.maxSpeed * 3.6);
      if (!best || v > best.kmh) best = { name: m.name, kmh: v };
    }
    return best;
  }, [stats, meId, todayKey]);
  const nearest =
    live &&
    resort.lifts
      .filter((l) => l.kind !== 'gondola')
      .map((l) => ({ l, d: haversine(live.lat, live.lng, l.path[0][0], l.path[0][1]) }))
      .sort((a, b) => a.d - b.d)[0];
  const dist = (m: number) => (m > 1000 ? `${fmtKm(m)} km` : `${Math.round(m / 10) * 10} m`);
  // the piste you're on gives the instrument its colour: meaning, not decoration
  const diff = tracking && !standby && live?.pi ? pisteById.get(live.pi)?.difficulty : undefined;
  const runColor = diff ? difficultyColor[diff] : undefined;

  return (
    <div className={`hero ${diff ? `on-${diff}` : ''}`} style={runColor ? ({ '--run': runColor } as React.CSSProperties) : undefined}>
      <div className="hero-status">
        <span className="live">
          {tracking ? (
            <>
              <i />
              {standby ? t('Waiting for your first lift', 'Wacht op je eerste lift') : `${demo ? t('Demo ride', 'Demorit') : t('Recording', 'Opnemen')} · ${since ? fmtDuration(Date.now() - since) : ''}`}
            </>
          ) : (
            t('Not recording', 'Niet aan het opnemen')
          )}
        </span>
        {tracking && !demo && <GpsChip />}
      </div>

      <div className="hero-number" style={tracking ? undefined : { color: 'var(--faint)' }}>
        {fast ? (
          <>
            <b>
              <Rolling text={String(speed)} />
            </b>
            <span>{kmh()}</span>
          </>
        ) : (
          <>
            <b>
              <Rolling text={((day?.skiDistance ?? 0) / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} />
            </b>
            <span>{t('km today', 'km vandaag')}</span>
          </>
        )}
      </div>

      {fast && (tracking || top > 0) && <SpeedScale v={speed} top={top} rival={rival?.kmh} />}
      {fast && rival && (tracking || top > 0) && (
        <div className="hero-rival">
          {top > rival.kmh
            ? t(`Fastest in the crew today · ${rival.name} has ${rival.kmh}`, `Snelste van de crew vandaag · ${rival.name} staat op ${rival.kmh}`)
            : top === rival.kmh
              ? t(`Level with ${rival.name} at ${rival.kmh} ${kmh()}`, `Gelijk met ${rival.name} op ${rival.kmh} ${kmh()}`)
              : t(`To beat: ${rival.name} ${rival.kmh} ${kmh()} · ${rival.kmh - top} to go`, `Te verslaan: ${rival.name} ${rival.kmh} ${kmh()} · nog ${rival.kmh - top}`)}
        </div>
      )}

      <div className="hero-where">
        {tracking && live && !standby ? (
          live.pi ? (
            <>
              <PisteName id={live.pi} />
              <span>
                <strong>
                  <Swap>{activity === 'idle' ? t('Paused', 'Pauze') : t('Skiing', 'In afdaling')}</Swap>
                </strong>
                {fast && top > 0 ? ` · ${t('top today', 'top vandaag')} ${top} ${kmh()}` : ''}
              </span>
            </>
          ) : (
            <span>
              <strong>{t('Off piste', 'Buiten de piste')}</strong>
              {nearest ? ` · ${nearest.l.name} ${dist(nearest.d)}` : ''}
            </span>
          )
        ) : fast && top > 0 ? (
          <span>
            {t('Top speed today', 'Topsnelheid vandaag')} <strong>{top} {kmh()}</strong>
          </span>
        ) : (
          <span>{t('Ready when you are', 'Klaar als jij het bent')}</span>
        )}
      </div>
    </div>
  );
}

/**
 * The speed as an instrument: a flat dial with a tick every 10 km/h, the speed now as a bar in
 * the colour of the piste you're on, and a mark where today's top speed stands.
 */
function SpeedScale({ v, top, rival }: { v: number; top: number; rival?: number }) {
  const max = Math.max(60, Math.ceil((Math.max(top, v, rival ?? 0) + 5) / 20) * 20);
  const ticks = Array.from({ length: max / 10 + 1 }, (_, i) => i * 10);
  const pct = (x: number) => `${Math.min(100, (x / max) * 100)}%`;
  return (
    <div className="speed-scale" aria-hidden="true">
      <div className="track">
        <i className="fill" style={{ width: pct(v) }} />
        {!!rival && <i className="rival" style={{ left: pct(rival) }} />}
        {top > 0 && <i className="top" style={{ left: pct(top) }} />}
      </div>
      <div className="ticks">
        {ticks.map((k) => (
          <span key={k} style={{ left: pct(k) }} className={k % 20 ? 'minor' : ''}>
            {k % 20 ? '' : k}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * How the GPS is doing, in a word: its accuracy, resting while you stand still, or how long
 * it has been without a fix (a gully, a building) so you know the numbers have a gap.
 */
function GpsChip() {
  const live = useStore((s) => s.live);
  const still = useStore((s) => s.gpsStill);
  const standby = useStore((s) => s.standby);
  const since = useStore((s) => s.trackingSince);
  const quiet = (Date.now() - (live?.t ?? since ?? Date.now())) / 1000;
  const acc = live?.acc;
  let tone = '';
  let text: string;
  if (still) text = t('GPS resting', 'GPS rust');
  else if (!live) text = t('GPS searching', 'GPS zoeken');
  else if (quiet > 30 && !standby) {
    tone = 'bad';
    text = quiet < 90 ? t(`No signal · ${Math.round(quiet)} s`, `Geen signaal · ${Math.round(quiet)} s`) : t(`No signal · ${Math.round(quiet / 60)} min`, `Geen signaal · ${Math.round(quiet / 60)} min`);
  } else {
    tone = !acc ? '' : acc <= 10 ? 'good' : acc <= 25 ? 'warn' : 'bad';
    text = `GPS ±${acc} m`;
  }
  return (
    <span className={`chip ${tone}`} style={{ padding: '3px 9px', fontSize: 11.5 }} title={still ? t('Standing still: the GPS wakes up when you move', 'Stilstand: de GPS wordt wakker als je beweegt') : undefined}>
      <i className="dot" />
      <span style={{ color: 'var(--text)' }}>{text}</span>
    </span>
  );
}

/** The next meetup with a countdown: the one thing worth knowing between runs. */
function NextUp({ onOpen }: { onOpen: () => void }) {
  const meetups = useStore((s) => s.meetups);
  const next = meetups.filter((m) => m.kind === 'meetup' && m.at > Date.now() - 5 * 60_000 && m.at - Date.now() < 12 * 3600_000).sort((a, b) => a.at - b.at)[0];
  if (!next) return null;
  const mins = Math.max(0, Math.round((next.at - Date.now()) / 60_000));
  const coming = Object.values(next.rsvp).filter((r) => r === 'yes').length;
  return (
    <button className="card next-up" style={{ marginTop: 12 }} onClick={onOpen}>
      <span className="count">
        {mins >= 60 ? `${Math.floor(mins / 60)}u` : mins}
        <small>{mins >= 60 ? `${mins % 60} min` : 'min'}</small>
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <b style={{ display: 'block', fontSize: 16 }}>
          {next.title} · {fmtTime(next.at)}
        </b>
        <span className="muted small">
          {next.place} · {coming} {t('coming', 'komen')}
        </span>
      </span>
      <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
    </button>
  );
}

/**
 * The lifts right now, from the crew: closed or stopped (reported, or noticed by a phone in
 * the chair) and how long the queue is. Tap a lift to report it.
 */
function LiftsCard() {
  const stats = useStore((s) => s.stats);
  const locations = useStore((s) => s.locations);
  const all = useStore((s) => s.liftStatus);
  const watched = useStore((s) => s.settings.liftAlerts) ?? DEFAULT_LIFT_ALERTS;
  const [pick, setPick] = useState<string | null>(null);
  const qs = new Map(liftQueues(stats, locations).map((q) => [q.lift, q]));
  const status = todayStatus(all);
  const ids = resort.lifts.map((l) => l.id).filter((id) => !NO_QUEUE.has(id)).filter((id) => watched.includes(id) || qs.has(id) || (status.get(id)?.state ?? 'open') !== 'open');
  // the next last ride among the lifts you follow, from an hour before
  const soonest = watched
    .map((id) => ({ hhmm: lastRideOf(id), ms: lastRideAt(lastRideOf(id)) - Date.now() }))
    .filter((x) => x.ms > 0 && x.ms <= 60 * 60_000)
    .sort((a, b) => a.ms - b.ms)[0];
  if (!ids.length) return null;
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="between" style={{ marginBottom: 6 }}>
        <b>{t('Lifts now', 'Liften nu')}</b>
        <span className="muted small">{t('tap to report', 'tik om te melden')}</span>
      </div>
      {soonest && (
        <div className="last-ride-note">
          <Icon name="clock" size={14} /> {t('Last ride', 'Laatste rit')} {soonest.hhmm} · {t('in', 'over')} {Math.ceil(soonest.ms / 60_000)} min
        </div>
      )}
      {ids.map((id) => {
        const q = qs.get(id);
        const st = status.get(id);
        const down = st && st.state !== 'open';
        return (
          <button key={id} className="queue-row" onClick={() => setPick(id)}>
            <span className={`queue-dot ${down ? 'long' : q?.level ?? 'none'}`} aria-hidden="true" />
            <span className="grow" style={{ minWidth: 0 }}>
              <b>{liftById.get(id)?.name ?? id}</b>
              <span className="muted small">
                {down ? ` · ${st.how === 'auto' ? t('noticed', 'gezien') : t('reported', 'gemeld')} ${ago(st.t)}` : q ? ` · ${ago(q.t)}${q.n > 1 ? ` · ${q.n}×` : ''}` : ''}
              </span>
            </span>
            <span className={`queue-time ${down ? 'long' : q?.level ?? 'none'}`}>
              <Swap>{down ? stateLabel(st.state) : q ? (q.s < 60 ? t('no wait', 'geen wachttijd') : `~${Math.round(q.s / 60)} min`) : t('no news', 'geen nieuws')}</Swap>
            </span>
          </button>
        );
      })}
      {pick && (
        <Modal onClose={() => setPick(null)}>
          <h3>
            <Icon name="lift" /> {liftById.get(pick)?.name}
          </h3>
          <div className="sub" style={{ marginBottom: 12 }}>{t('What do you see? The crew gets a ping.', 'Wat zie je? De crew krijgt een melding.')}</div>
          <div className="report-pick">
            {(
              [
                ['open', 'check', t('Running', 'Draait')],
                ['stopped', 'bars', t('Stopped', 'Staat stil')],
                ['closed', 'close', t('Closed', 'Dicht')]
              ] as const
            ).map(([s, icon, label]) => (
              <button
                key={s}
                className={`report-btn ${s}`}
                onClick={() => {
                  navigator.vibrate?.(15);
                  void reportLift(pick, s);
                  setPick(null);
                }}
              >
                <Icon name={icon} size={20} />
                {label}
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}

/**
 * Standing at the fun park: offer the park tracker. Elsewhere, a small way back in when the
 * crew has been jumping today.
 */
function ParkCard() {
  const fast = useStore(speedOn);
  const live = useStore((s) => s.live);
  const activity = useStore((s) => s.activity);
  const backend = useStore((s) => s.backend);
  const todayKey = useStore((s) => s.todayKey);
  const [count, setCount] = useState(0);
  useEffect(() => backend?.onJumps(todayKey, (j) => setCount(j.length)), [backend, todayKey]);
  const atPark = !!live && activity !== 'lift' && live.v < 1.5 && nearPark(live.lat, live.lng);
  const mine = useStore((s) => s.air[s.todayKey]) ?? [];
  const jumpsLive = useStore((s) => s.jumpsLive);
  const open = () => store.set({ overlay: { kind: 'park' } });
  if (!fast) return null; // jumps are part of the sporty bits parents switched off
  if (atPark)
    return (
      <button className="card next-up park-prompt" style={{ marginTop: 12 }} onClick={open}>
        <span className="count">
          <Icon name="park" size={26} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: 'block', fontSize: 16 }}>{t('At the Speeltuin?', 'Bij de Speeltuin?')}</b>
          <span className="muted small">{t('Turn on the park tracker and see your jumps in 3D', 'Zet de park tracker aan en zie je sprongen in 3D')}</span>
        </span>
        <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
      </button>
    );
  if (!count && !mine.length && !jumpsLive) return null;
  const best = Math.max(0, ...mine.map((j) => j.ms));
  return (
    <button className="card row" style={{ marginTop: 12, width: '100%', textAlign: 'left', padding: '12px 16px', borderBottom: 0 }} onClick={() => store.set({ overlay: { kind: 'jumps' } })}>
      <span className="ico-tile">
        <Icon name="park" size={18} />
      </span>
      <span className="grow" style={{ minWidth: 0 }}>
        <b>{t('Jumps', 'Sprongen')}</b>{' '}
        <span className="muted small">
          ·{' '}
          {mine.length
            ? `${mine.length} ${t('today', 'vandaag')} · ${t('best', 'beste')} ${(best / 1000).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`
            : count
              ? `${count} ${t('in the crew today', 'in de crew vandaag')}`
              : t('measuring, go and jump', 'meten aan, ga springen')}
        </span>
      </span>
      <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
    </button>
  );
}

/** Today's pistes as round signs, in the order you first skied them (like stamps on a pass). */
function Collected() {
  const day = useStore((s) => s.days[s.todayKey]);
  const ids: string[] = [];
  for (const r of day?.runs ?? []) for (const id of [...r.pistes, r.primary ?? '']) if (id && pisteById.has(id) && !ids.includes(id)) ids.push(id);
  if (!ids.length) return null;
  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="between" style={{ marginBottom: 12 }}>
        <b>{t('Skied today', 'Vandaag gedaan')}</b>
        <span className="muted small">
          {ids.length} {t('of', 'van')} {resort.pistes.length}
        </span>
      </div>
      <div className="collected">
        {ids.map((id) => (
          <PisteName key={id} id={id} />
        ))}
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
          <div className="muted small">{t('Today’s challenge', 'Uitdaging van vandaag')}</div>
          <div style={{ fontWeight: 700 }}>{c.title}</div>
          <div className="muted small">{c.desc}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="num" style={{ fontSize: 15, color: p >= 1 ? 'var(--gold)' : 'var(--text)' }}>{p >= 1 ? t('Done', 'Gehaald') : label}</div>
          <div className="muted small">{done} {t('in crew', 'in de crew')}</div>
        </div>
      </div>
      <div className="bar" style={{ marginTop: 10 }}>
        <i style={{ width: `${p * 100}%`, background: p >= 1 ? 'var(--gold)' : undefined }} />
      </div>
    </div>
  );
}

const EIFFEL = 330;

/**
 * On a lift there's nothing to see on a speedometer, so the Ski screen turns into this:
 * the run you just did (race time against the crew, records, fun numbers) and what's next.
 */
function LiftView() {
  const extras = useStore((s) => extraOn(s, 'snow'));
  const live = useStore((s) => s.live)!;
  const me = useStore((s) => s.me)!;
  const day = useStore((s) => s.days[s.todayKey]);
  const days = useStore((s) => s.days);
  const stats = useStore((s) => s.stats);
  const meetups = useStore((s) => s.meetups);
  const autoStop = useStore((s) => s.settings.autoStop);
  const since = useStore((s) => s.trackingSince);
  const fast = useStore(speedOn);
  const wx = useWeather();
  const lift = liftById.get(live.lf!)!;
  const liftLen = pathLength(lift.path);
  const progress = Math.min(1, Math.max(0, (live.la ?? 0) / liftLen));
  const minsLeft = Math.max(0, Math.round(((1 - progress) * liftLen) / Math.max(live.v, 2.5) / 60));
  const top = lift.path[lift.path.length - 1][2];

  const runs = day?.runs ?? [];
  const run = runs[runs.length - 1];
  const fresh = run && Date.now() - run.end < 25 * 60_000;
  const others = stats.filter((s) => s.uid !== me.uid);

  // race time for the run, against the crew's best times on that piste
  const timed = run ? Object.entries(run.timeByPiste ?? {}).filter(([k]) => !isSprint(k)).sort((a, b) => (a[0] === run.primary ? -1 : b[0] === run.primary ? 1 : a[1] - b[1]))[0] : undefined;
  let race: { piste: string; ms: number; rank: number; of: number; leader?: { name: string; ms: number }; pb: boolean; prev?: number; board: { name: string; ms: number; me?: boolean }[] } | undefined;
  if (timed) {
    const [piste, ms] = timed;
    const crew: { name: string; ms: number; me?: boolean }[] = others.filter((s) => s.bestTimeByPiste?.[piste]).map((s) => ({ name: s.name.split(' ')[0], ms: s.bestTimeByPiste![piste].ms }));
    let prev: number | undefined;
    for (const d of Object.values(days)) for (const r of d.runs) if (r.start !== run.start && r.timeByPiste?.[piste] != null) prev = Math.min(prev ?? Infinity, r.timeByPiste[piste]);
    const board = [...crew, { name: t('You', 'Jij'), ms, me: true }].sort((a, b) => a.ms - b.ms);
    const leader = crew.sort((a, b) => a.ms - b.ms)[0];
    race = { piste, ms, rank: board.findIndex((b) => b.me) + 1, of: board.length, leader, pb: prev == null || ms < prev, prev, board };
  }
  // the sprint (steepest 300 m) in this run, and where it puts you in the crew
  const sprintHit = run ? Object.entries(run.timeByPiste ?? {}).filter(([k]) => isSprint(k)).sort((a, b) => a[1] - b[1])[0] : undefined;
  const sprint = sprintHit && {
    piste: sprintHit[0].slice(SEG.length),
    ms: sprintHit[1],
    rank: others.filter((s) => (s.bestTimeByPiste?.[sprintHit[0]]?.ms ?? Infinity) < sprintHit[1]).length + 1,
    of: others.filter((s) => s.bestTimeByPiste?.[sprintHit[0]]).length + 1
  };
  const speedRank = run ? runs.filter((r) => r.maxSpeed > run.maxSpeed).length + 1 : 0;

  const next = meetups.filter((m) => m.at > Date.now() && m.kind === 'meetup').sort((a, b) => a.at - b.at)[0];
  const lunched = day?.huts?.length ? [...new Set(day.huts.map((h) => hutName(h.id)))].join(', ') : null;
  const hour = new Date().getHours() + new Date().getMinutes() / 60;
  const hutVotes = new Map<string, number>();
  for (const s of stats) for (const [id, n] of Object.entries(s.huts ?? {})) hutVotes.set(id, (hutVotes.get(id) ?? 0) + n);
  const crewHut = [...hutVotes.entries()].sort((a, b) => b[1] - a[1])[0];
  const stopIn = (() => {
    if (!autoStop) return null;
    const [h, m] = autoStop.split(':').map(Number);
    const end = new Date().setHours(h, m, 0, 0) - Date.now();
    return end > 0 ? end : null;
  })();
  const kmRank = (() => {
    const today = stats.filter((s) => s.today?.date === day?.date && (s.today?.skiDistance ?? 0) > 0).sort((a, b) => b.today!.skiDistance - a.today!.skiDistance);
    const i = today.findIndex((s) => s.uid === me.uid);
    return i < 0 ? null : { n: i + 1, of: today.length };
  })();

  return (
    <>
      <div className="card lift-head">
        <div className="between">
          <div className="flex" style={{ gap: 10 }}>
            <div className="ico-tile">
              <Icon name="lift" size={18} />
            </div>
            <div>
              <div className="muted small">{t('Riding', 'In de')}</div>
              <b style={{ fontSize: 17 }}>{lift.name}</b>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="num" style={{ fontSize: 22 }}>{minsLeft < 1 ? t('almost', 'bijna') : `~${minsLeft} min`}</div>
            <div className="muted small">
              {t('to', 'naar')} {Math.round(top).toLocaleString(locale())} m
            </div>
          </div>
        </div>
        <div className="bar" style={{ marginTop: 12 }}>
          <i style={{ width: `${progress * 100}%` }} />
        </div>
        <div className="muted small" style={{ marginTop: 8 }}>
          <i style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: 'var(--good)', marginRight: 6 }} />
          {t('Recording', 'Opnemen')} · {since ? fmtDuration(Date.now() - since) : ''}
        </div>
      </div>

      {fresh && run ? (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="between">
            <div className="eyebrow">{t('Your last run', 'Je laatste afdaling')}</div>
            {run.primary ? <PisteName id={run.primary} /> : <span className="muted small">{t('off piste', 'buiten de piste')}</span>}
          </div>
          {run.primary && extras && <SnowAsk piste={run.primary} />}

          {fast && sprint && (
            <div className="muted small" style={{ margin: '6px 0 2px' }}>
              <Icon name="bolt" size={13} /> {sprintName(pisteById.get(sprint.piste)?.nick ?? pisteById.get(sprint.piste)?.name ?? '')}: <b className="num">{fmtRace(sprint.ms)}</b> · #{sprint.rank} {t('of', 'van')} {sprint.of} {t('in the crew', 'in de crew')}
            </div>
          )}
          {!fast ? null : race ? (
            <div className={`race-box ${race.rank === 1 && race.of > 1 ? 'gold' : ''}`}>
              <div className="between">
                <div>
                  <div className="muted small">
                    {t('Race time', 'Racetijd')} {race.piste !== run.primary && <PisteName id={race.piste} size="sm" />}
                  </div>
                  <div className="num" style={{ fontSize: 40, lineHeight: 1.05 }}>{fmtRace(race.ms)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="num" style={{ fontSize: 30, color: race.rank === 1 ? 'var(--gold)' : 'var(--text)' }}>#{race.rank}</div>
                  <div className="muted small">
                    {t('of', 'van')} {race.of}
                  </div>
                </div>
              </div>
              <div style={{ marginTop: 6, fontWeight: 700 }}>
                {race.rank === 1 && race.of > 1
                  ? t('Crew record', 'Crewrecord')
                  : race.leader
                    ? t(`${((race.ms - race.leader.ms) / 1000).toFixed(1)} s behind ${race.leader.name}`, `${((race.ms - race.leader.ms) / 1000).toFixed(1).replace('.', ',')} s achter ${race.leader.name}`)
                    : t('First time on the board', 'Eerste tijd op het bord')}
                {race.pb && race.prev != null && <span style={{ color: 'var(--good)' }}> · {t('personal best', 'persoonlijk record')}</span>}
                {!race.pb && race.prev != null && <span className="muted"> · {t(`your best ${fmtRace(race.prev)}`, `je record ${fmtRace(race.prev)}`)}</span>}
              </div>
              <div className="race-board">
                {race.board.slice(0, 3).map((b, i) => (
                  <span key={i} className={b.me ? 'me' : ''}>
                    {i + 1}. {b.name} <b>{fmtRace(b.ms)}</b>
                  </span>
                ))}
                {race.rank > 3 && (
                  <span className="me">
                    {race.rank}. {t('You', 'Jij')} <b>{fmtRace(race.ms)}</b>
                  </span>
                )}
              </div>
            </div>
          ) : (
            <div className="muted small" style={{ margin: '8px 0 2px' }}>{t('Not a full top-to-bottom run, so no race time this time.', 'Geen volledige afdaling van boven naar beneden, dus deze keer geen racetijd.')}</div>
          )}

          <div className="grid3 statgrid" style={{ marginTop: 10 }}>
            {fast ? (
              <>
                <Stat label={t('Top', 'Top')} value={Math.round(run.maxSpeed * 3.6)} unit={kmh()} />
                <Stat label={t('Avg', 'Gem.')} value={Math.round(run.avgSpeed * 3.6)} unit={kmh()} />
              </>
            ) : (
              <>
                <Stat label={t('Distance', 'Afstand')} value={fmtKm(run.distance)} unit="km" />
                <Stat label={t('Time', 'Tijd')} value={fmtDuration(run.end - run.start)} />
              </>
            )}
            <Stat label={t('Drop', 'Daling')} value={Math.round(run.drop)} unit="m" />
          </div>
          <div className="fun-facts">
            {fast && <span>{runs.length === 1 ? t('First run of the day', 'Eerste afdaling van vandaag') : speedRank === 1 ? t('Fastest run of the day', 'Snelste afdaling van vandaag') : t(`#${speedRank} of ${runs.length} runs today on speed`, `#${speedRank} van ${runs.length} afdalingen vandaag op snelheid`)}</span>}
            <span>
              {fmtKm(run.distance)} km {t('in', 'in')} {fmtDuration(run.end - run.start)}
            </span>
            {run.drop > 60 && <span>{t(`${(run.drop / EIFFEL).toFixed(1)}× the Eiffel Tower down`, `${(run.drop / EIFFEL).toFixed(1).replace('.', ',')}× de Eiffeltoren naar beneden`)}</span>}
          </div>
        </div>
      ) : (
        <div className="card muted small" style={{ marginTop: 10 }}>
          {t('Your first run of the day starts at the top.', 'Je eerste afdaling van de dag begint boven.')}
        </div>
      )}

      <div className="card tight" style={{ marginTop: 10 }}>
        <div className="list-item">
          <div className="ico-tile">
            <Icon name="chart" size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <div className="muted small">{t('Today so far', 'Vandaag tot nu toe')}</div>
            <b>
              {fmtKm(day?.skiDistance ?? 0)} km · {Math.round(day?.vertical ?? 0).toLocaleString(locale())} m · {runs.length} {runs.length === 1 ? t('run', 'afdaling') : t('runs', 'afdalingen')}
            </b>
          </div>
          {kmRank && <span className="chip" style={{ padding: '3px 9px' }}>#{kmRank.n}/{kmRank.of} km</span>}
        </div>
        {next && (
          <div className="list-item">
            <div className="ico-tile">
              <Icon name="pin" size={18} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="muted small">{t('Next meetup', 'Volgende afspraak')}</div>
              <b>
                {next.title} · {next.place}
              </b>
            </div>
            <span className="num" style={{ fontSize: 16 }}>
              {fmtTime(next.at)}
              <div className="muted small" style={{ textAlign: 'right' }}>
                {t('in', 'over')} {fmtDuration(next.at - Date.now())}
              </div>
            </span>
          </div>
        )}
        {wx && (
          <div className="list-item">
            <div className="ico-tile">
              <Icon name={weatherIcon(wx.code)} size={18} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="muted small">{t('At the top', 'Boven')}</div>
              <b>
                {Math.round(wx.temp)}° · {t('wind', 'wind')} {Math.round(wx.wind)} {kmh()}
                {wx.visibility < 1000 ? ` · ${t('visibility', 'zicht')} ${Math.round(wx.visibility / 50) * 50} m` : ''}
              </b>
            </div>
            {wx.fresh > 0 && <span className="chip" style={{ padding: '3px 9px' }}><Icon name="snow" size={12} /> {wx.fresh} cm</span>}
          </div>
        )}
        <div className="list-item">
          <div className="ico-tile">
            <Icon name="food" size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="muted small">{t('Lunch', 'Lunch')}</div>
            <b>
              {lunched
                ? `${t('Had lunch at', 'Geluncht bij')} ${lunched}`
                : hour < 11
                  ? t('Not yet, it’s still early', 'Nog niet, het is nog vroeg')
                  : t('Not yet', 'Nog niet')}
              {!lunched && crewHut && hour >= 11 ? ` · ${t('crew favourite', 'crewfavoriet')}: ${hutName(crewHut[0])}` : ''}
            </b>
          </div>
        </div>
        {stopIn && (
          <div className="list-item">
            <div className="ico-tile">
              <Icon name="sunset" size={18} />
            </div>
            <div style={{ flex: 1 }}>
              <div className="muted small">{t('Day ends', 'Einde van de dag')}</div>
              <b>
                {autoStop} · {t('still', 'nog')} {fmtDuration(stopIn)}
              </b>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

/** "How was it?" One tap on the lift tells the crew how the piste you just skied is. */
function SnowAsk({ piste }: { piste: string }) {
  const mine = useStore((s) => {
    const r = todaySnow(s.snow).get(piste);
    return r && r.by === s.me?.uid ? r.state : undefined;
  });
  return (
    <div className="snow-ask">
      <span className="muted small">{t('How was it?', 'Hoe was het?')}</span>
      <div className="snow-chips">
        {SNOW_STATES.map((st) => (
          <button key={st} className={`chip ${mine === st ? 'on' : ''}`} aria-pressed={mine === st} onClick={() => void reportSnow(piste, st)}>
            <span aria-hidden="true">{snowEmoji[st]}</span> {snowLabel(st)}
          </button>
        ))}
      </div>
    </div>
  );
}
