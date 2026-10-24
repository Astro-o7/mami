import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { LogoMark } from '../brand/Logo';
import { Speedometer } from '../components/Speedometer';
import { Icon } from '../components/icons';
import { PisteName, Stat } from '../components/ui';
import { liftById, resort } from '../data/resort';
import { fmtDuration, fmtKm, fmtRace, fmtTime, haversine, pathLength } from '../lib/geo';
import { addTreat, startTracking, stopTracking } from '../lib/services';
import { store, useStore } from '../lib/store';
import { challengeFor } from '../lib/challenges';
import { useWeather, weatherIcon } from '../lib/weather';
import { hutName, TREATS } from '../lib/fun';
import { pickPhoto } from '../lib/photos';
import { jumpHeight } from '../lib/airtime';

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
  const greet = hour < 11 ? t('Good morning', 'Goedemorgen') : hour < 17 ? t('Good afternoon', 'Goedemiddag') : t('Good evening', 'Goedenavond');
  const kmh = (live?.v ?? 0) * 3.6;
  const stale = live && Date.now() - live.t > 20_000;
  const acc = live?.acc;
  const onLift = tracking && !standby && activity === 'lift' && !!live?.lf;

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
        <div className="flex" style={{ gap: 8 }}>
        <button className="icon-btn" aria-label={t('Take a photo', 'Foto maken')} onClick={pickPhoto} style={{ width: 40, height: 40 }}>
          <Icon name="camera" size={19} />
        </button>
        {wx && (
          <div className="chip" title={t('Weather at 2,000 m', 'Weer op 2.000 m')}>
            <Icon name={weatherIcon(wx.code)} size={16} style={{ color: 'var(--accent)' }} />
            <span className="num" style={{ fontSize: 15 }}>{Math.round(wx.temp)}°</span>
            {wx.snowToday > 0 && <span className="muted">· {wx.snowToday.toFixed(0)} {t('cm new', 'cm vers')}</span>}
          </div>
        )}
        </div>
      </div>

      {onLift ? (
        <LiftView />
      ) : (
      <div className="card" style={{ padding: '8px 16px 16px' }}>
        <Speedometer kmh={stale ? 0 : kmh} maxKmh={(day?.maxSpeed ?? 0) * 3.6} activity={activity} active={tracking} />
        <div className="between small" style={{ margin: '-4px 0 14px', minHeight: 26 }}>
          <span className="muted flex" style={{ gap: 6 }}>
            {tracking ? (
              <>
                <i style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--good)', animation: 'pulse 1.6s infinite' }} />
                {standby ? (
                  t('Waiting for your first lift', 'Wacht op je eerste lift')
                ) : (
                  <>
                    {demo ? t('Demo ride', 'Demorit') : t('Recording', 'Opnemen')} · <span className="num" style={{ fontSize: 14 }}>{since ? fmtDuration(Date.now() - since) : ''}</span>
                  </>
                )}
              </>
            ) : day?.maxSpeed ? (
              <>
                <i style={{ width: 8, height: 8, borderRadius: '50%', border: '2px solid var(--bad)' }} /> {t('Today’s top speed', 'Topsnelheid vandaag')} {Math.round(day.maxSpeed * 3.6)} km/h
              </>
            ) : (
              t('Ready when you are', 'Klaar als jij het bent')
            )}
          </span>
          {tracking && !demo && (
            <span className={`chip ${!acc ? '' : acc <= 10 ? 'good' : acc <= 25 ? 'warn' : 'bad'}`} style={{ padding: '3px 9px', fontSize: 11.5 }}>
              <i className="dot" />
              <span style={{ color: 'var(--text)' }}>GPS {acc ? `±${acc} m` : t('searching', 'zoeken')}</span>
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
              {t('Try a demo ride instead', 'Probeer een demorit')}
            </button>
          </div>
        )}
        {tracking ? (
          <button className="btn danger block" onClick={() => stopTracking(demo ? t('Demo ride ended.', 'Demorit gestopt.') : standby ? t('Auto-tracking is paused for today.', 'Automatisch meten staat vandaag uit.') : t('Your day is saved.', 'Je dag is opgeslagen.'), { manual: !demo })}>
            <Icon name="stop" size={18} /> {demo ? t('End demo ride', 'Stop demorit') : standby ? t('Not skiing today', 'Vandaag niet skiën') : t('End ski day', 'Skidag afsluiten')}
          </button>
        ) : (
          <button className="btn primary block" onClick={() => startTracking()}>
            <Icon name="play" size={18} /> {t('Start ski day', 'Start skidag')}
          </button>
        )}
        <div className="center muted small" style={{ marginTop: 10 }}>
          {tracking
            ? demo
              ? t('Simulated skier at Zettersfeld, in real time', 'Gesimuleerde skiër op Zettersfeld, live')
              : standby
                ? t('Recording starts by itself on your first lift', 'Opname start vanzelf bij je eerste lift')
                : autoStop
                  ? t(`Stops automatically at ${autoStop}`, `Stopt automatisch om ${autoStop}`)
                  : t('Tap End ski day after your last run', 'Tik op Skidag afsluiten na je laatste afdaling')
            : autoTrack
              ? t('Starts by itself on your first lift tomorrow', 'Start morgen vanzelf bij je eerste lift')
              : t('Start in the morning, stop after your last run', 'Start ’s ochtends, stop na je laatste afdaling')}
        </div>
        {!tracking && (
          <button className="btn sm ghost block" style={{ marginTop: 4 }} onClick={() => startTracking({ demo: true })}>
            {t('No snow nearby? Watch a live demo ride', 'Geen sneeuw in de buurt? Bekijk een demorit')}
          </button>
        )}
      </div>
      )}

      {tracking && live && !onLift && <NowLine />}

      <div className="grid3" style={{ marginTop: 10 }}>
        <Stat label={t('Skied', 'Geskied')} value={fmtKm(day?.skiDistance ?? 0)} unit="km" />
        <Stat label={t('Top speed', 'Topsnelheid')} value={Math.round((day?.maxSpeed ?? 0) * 3.6)} unit="km/h" />
        <Stat label={t('Runs', 'Afdalingen')} value={day?.runs.length ?? 0} />
      </div>

      <AirCard />
      <ChallengeCard />
      <TreatsCard />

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
            <div style={{ fontWeight: 600 }}>{t('Today’s speed graph and runs', 'Snelheidsgrafiek en afdalingen van vandaag')}</div>
            <div className="muted small flex" style={{ gap: 6, marginTop: 2 }}>
              {t('Last run', 'Laatste afdaling')} {day.runs[day.runs.length - 1].primary ? <PisteName id={day.runs[day.runs.length - 1].primary!} size="sm" /> : t('off piste', 'buiten de piste')} {Math.round(day.runs[day.runs.length - 1].maxSpeed * 3.6)} km/h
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
        <div style={{ fontWeight: 600 }}>{riding ? t(`Riding the ${riding.name}`, `In de ${riding.name}`) : live.pi ? <PisteName id={live.pi} /> : t('Off piste', 'Buiten de piste')}</div>
        {!riding && nearest && (
          <div className="muted small">
            {t('Nearest lift', 'Dichtstbijzijnde lift')}: {nearest.l.name} · {nearest.d > 1000 ? `${(nearest.d / 1000).toFixed(1)} km` : `${Math.round(nearest.d / 10) * 10} m`}
          </div>
        )}
        {riding && <div className="muted small">{t('Up to', 'Tot')} {Math.round(riding.path[riding.path.length - 1][2]).toLocaleString()} m</div>}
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

/** Jumps today, when airtime is switched on. */
function AirCard() {
  const on = useStore((s) => s.settings.airtime);
  const jumps = useStore((s) => s.air[s.todayKey]) ?? [];
  if (!on) return null;
  const best = Math.max(0, ...jumps.map((j) => j.ms));
  return (
    <div className="card flex" style={{ marginTop: 10, padding: '12px 14px', gap: 12 }}>
      <div className="ico-tile">
        <Icon name="sparkle" size={18} />
      </div>
      <div style={{ flex: 1 }}>
        <div className="muted small">{t('Airtime today', 'Airtime vandaag')}</div>
        <div style={{ fontWeight: 700 }}>
          {jumps.length ? t(`${jumps.length} jumps`, `${jumps.length} sprongen`) : t('No jumps yet', 'Nog geen sprongen')}
        </div>
      </div>
      {best > 0 && (
        <div style={{ textAlign: 'right' }}>
          <div className="num" style={{ fontSize: 20 }}>{(best / 1000).toFixed(2)} s</div>
          <div className="muted small">≈ {Math.round(jumpHeight(best) * 100)} cm</div>
        </div>
      )}
    </div>
  );
}

/** Hut treats: one tap per Kaiserschmarrn. Shows where you had lunch if the GPS spotted it. */
function TreatsCard() {
  const tally = useStore((s) => s.tally[s.todayKey]) ?? {};
  const huts = useStore((s) => s.days[s.todayKey]?.huts) ?? [];
  const [undo, setUndo] = useState(false);
  return (
    <div className="card" style={{ marginTop: 10, padding: '12px 14px' }}>
      <div className="between" style={{ marginBottom: 10 }}>
        <div>
          <b>{t('Hut tally', 'Hüttenteller')}</b>
          <div className="muted small">{huts.length ? `${t('Lunch at', 'Lunch bij')} ${[...new Set(huts.map((h) => hutName(h.id)))].join(', ')}` : t('Tap what you had', 'Tik aan wat je nam')}</div>
        </div>
        <button className={`chip ${undo ? 'on' : ''}`} onClick={() => setUndo((u) => !u)} style={{ padding: '4px 10px' }}>
          {undo ? t('Done', 'Klaar') : '−1'}
        </button>
      </div>
      <div className="flex" style={{ gap: 6 }}>
        {TREATS.map((x) => (
          <button key={x.id} className="treat-btn" onClick={() => addTreat(x.id, undo ? -1 : 1)} aria-label={`${t(...x.name)} ${undo ? '−1' : '+1'}`}>
            <span>{x.emoji}</span>
            <b>{tally[x.id] ?? 0}</b>
          </button>
        ))}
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
  const live = useStore((s) => s.live)!;
  const me = useStore((s) => s.me)!;
  const day = useStore((s) => s.days[s.todayKey]);
  const days = useStore((s) => s.days);
  const stats = useStore((s) => s.stats);
  const meetups = useStore((s) => s.meetups);
  const autoStop = useStore((s) => s.settings.autoStop);
  const tally = useStore((s) => s.tally[s.todayKey]) ?? {};
  const since = useStore((s) => s.trackingSince);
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
  const timed = run ? Object.entries(run.timeByPiste ?? {}).sort((a, b) => (a[0] === run.primary ? -1 : b[0] === run.primary ? 1 : a[1] - b[1]))[0] : undefined;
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
  const speedRank = run ? runs.filter((r) => r.maxSpeed > run.maxSpeed).length + 1 : 0;

  const next = meetups.filter((m) => m.at > Date.now() && m.kind === 'meetup').sort((a, b) => a.at - b.at)[0];
  const lunched = day?.huts?.length ? [...new Set(day.huts.map((h) => hutName(h.id)))].join(', ') : null;
  const hour = new Date().getHours() + new Date().getMinutes() / 60;
  const hutVotes = new Map<string, number>();
  for (const s of stats) for (const [id, n] of Object.entries(s.huts ?? {})) hutVotes.set(id, (hutVotes.get(id) ?? 0) + n);
  const crewHut = [...hutVotes.entries()].sort((a, b) => b[1] - a[1])[0];
  const treats = TREATS.filter((x) => tally[x.id]);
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
              {t('to', 'naar')} {Math.round(top).toLocaleString()} m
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

          {race ? (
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
                  ? t('Crew record! 🏆', 'Crewrecord! 🏆')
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

          <div className="grid3" style={{ marginTop: 10 }}>
            <Stat label={t('Top', 'Top')} value={Math.round(run.maxSpeed * 3.6)} unit="km/h" />
            <Stat label={t('Avg', 'Gem.')} value={Math.round(run.avgSpeed * 3.6)} unit="km/h" />
            <Stat label={t('Drop', 'Daling')} value={Math.round(run.drop)} unit="m" />
          </div>
          <div className="fun-facts">
            <span>{runs.length === 1 ? t('⚡ First run of the day', '⚡ Eerste afdaling van vandaag') : speedRank === 1 ? t('⚡ Fastest run of the day', '⚡ Snelste afdaling van vandaag') : t(`⚡ #${speedRank} of ${runs.length} runs today on speed`, `⚡ #${speedRank} van ${runs.length} afdalingen vandaag op snelheid`)}</span>
            <span>
              📏 {fmtKm(run.distance)} km {t('in', 'in')} {fmtDuration(run.end - run.start)}
            </span>
            {run.drop > 60 && <span>🗼 {t(`${(run.drop / EIFFEL).toFixed(1)}× the Eiffel Tower down`, `${(run.drop / EIFFEL).toFixed(1).replace('.', ',')}× de Eiffeltoren naar beneden`)}</span>}
          </div>
        </div>
      ) : (
        <div className="card muted small" style={{ marginTop: 10 }}>
          {t('Your first run of the day starts at the top. Have fun!', 'Je eerste afdaling van de dag begint boven. Veel plezier!')}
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
              {fmtKm(day?.skiDistance ?? 0)} km · {Math.round(day?.vertical ?? 0).toLocaleString()} m · {runs.length} {runs.length === 1 ? t('run', 'afdaling') : t('runs', 'afdalingen')}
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
            {treats.length > 0 && <div className="muted small">{treats.map((x) => `${x.emoji} ${tally[x.id]}`).join('  ')}</div>}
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
