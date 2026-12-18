import { batterySamples, batteryUse, type BatterySample } from '../lib/batteryLog';
import { batteryNow } from '../lib/power';
import { useEffect, useMemo, useState } from 'react';
import { t, kmh, locale } from '../lib/i18n';
import { MapView, speedColor } from '../components/MapView';
import { SpeedChart } from '../components/SpeedChart';
import { Icon } from '../components/icons';
import { TurnCard } from '../components/TurnCard';
import { DayPass } from '../components/DayPass';
import { Page, PisteName, Stat } from '../components/ui';
import { liftById } from '../data/resort';
import { fmtDuration, fmtKm, fmtRace, fmtTime } from '../lib/geo';
import { loadPoints, deleteDay } from '../lib/services';
import { speedOn, store, useStore } from '../lib/store';
import { signalOf } from '../lib/signal';
import type { DaySummary, TrackPoint } from '../lib/tracker/types';

export function DayDetail({ date: initial, onBack }: { date: string; onBack: () => void }) {
  const days = useStore((s) => s.days);
  const livePts = useStore((s) => (s.todayKey === initial ? s.live : null));
  const [date, setDate] = useState(initial);
  const [points, setPoints] = useState<TrackPoint[]>([]);
  const [runIdx, setRunIdx] = useState<number | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const day = days[date];
  const fast = useStore(speedOn);
  const dayTurns = useStore((s) => s.turns[date]);
  const me = useStore((s) => s.me);
  const measuring = useStore((s) => s.tracking && s.todayKey === date);

  useEffect(() => {
    let alive = true;
    loadPoints(date).then((p) => alive && setPoints(p.slice()));
    return () => {
      alive = false;
    };
  }, [date, livePts?.t && Math.floor(livePts.t / 30_000)]);

  const run = runIdx != null ? day?.runs[runIdx] : null;
  const range: [number, number] | undefined = run ? [run.i0, Math.min(run.i1, points.length - 1)] : undefined;
  const signal = useMemo(() => signalOf(points), [points]);
  const shown = useMemo(() => (range ? points.slice(range[0], range[1] + 1) : points), [points, range?.[0], range?.[1]]);
  const segs = useMemo(() => (range ? [] : day?.segments ?? []), [day, range?.[0]]);
  const dayList = Object.keys(days)
    .filter((d) => days[d].runs.length || days[d].lifts.length)
    .sort()
    .reverse();

  const maxAt = run ? run.maxAt : day?.maxAt;
  const maxSpeed = run ? run.maxSpeed : day?.maxSpeed ?? 0;

  return (
    <Page title={new Date(date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })} onBack={onBack}>
      {dayList.length > 1 && (
        <div className="chips" style={{ marginBottom: 12 }}>
          {dayList.map((d) => (
            <button key={d} className={`chip ${d === date ? 'on' : ''}`} onClick={() => (setDate(d), setRunIdx(null))}>
              {new Date(d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric' })}
            </button>
          ))}
        </div>
      )}

      {day && !run && points.length > 1 && day.runs.length > 0 && <DayPass day={day} points={points} name={me?.name ?? ''} fast={fast} />}

      <div className="map-mini">
        {points.length > 1 && (
          <MapView
            key={date}
            track={points}
            trackRange={range}
            fitTrack
            scrub={scrub != null ? shown[scrub] : null}
            maxAt={fast && maxAt && maxSpeed ? { ...maxAt, label: `${Math.round(maxSpeed * 3.6)} ${kmh()}` } : null}
          />
        )}
        {points.length < 2 && <div className="empty">{t('No track recorded for this day.', 'Geen route opgenomen op deze dag.')}</div>}
      </div>
      {points.length > 1 && (
        <button className="btn block" style={{ marginTop: 8 }} onClick={() => store.set({ overlay: { kind: 'replay', date } })}>
          <Icon name="play" size={16} /> {t('Replay in 3D with the crew', 'Terugkijken in 3D met de crew')}
        </button>
      )}
      <div className="legend">
        {fast && (
          <>
            {[10, 25, 40, 55, 70].map((k) => (
              <span key={k}>
                <i style={{ background: speedColor(k / 3.6) }} />
                {k}
              </span>
            ))}
            <span>{kmh()}</span>
          </>
        )}
        <span style={{ marginLeft: 'auto' }}>
          <i style={{ background: 'rgba(255,200,87,.35)' }} />
          {t('lift', 'lift')}
        </span>
      </div>

      {fast && (
      <div className="card mt" style={{ padding: '14px 12px 12px' }}>
        <div className="between" style={{ margin: '0 2px 10px' }}>
          <b style={{ fontWeight: 700 }}>{run ? t('Run speed', 'Snelheid afdaling') : t('Speed through the day', 'Snelheid door de dag')}</b>
          {run && (
            <button className="chip" onClick={() => setRunIdx(null)}>
              {t('Whole day', 'Hele dag')} <Icon name="close" size={12} />
            </button>
          )}
        </div>
        <SpeedChart points={shown} segments={segs} onScrub={setScrub} />
        {!run && signal.n > 50 && (
          <div className="muted small" style={{ marginTop: 8 }}>
            {t('Recording', 'Meting')}: {signal.n.toLocaleString(locale())} {t('fixes', 'metingen')} · {t('every', 'om de')} {signal.every.toLocaleString(locale(), { maximumFractionDigits: 1 })} s ·{' '}
            {signal.gaps ? `${signal.gaps} ${signal.gaps === 1 ? t('gap', 'gat') : t('gaps', 'gaten')} (${t('longest', 'langste')} ${signal.longest} s)` : t('no gaps', 'geen gaten')}
          </div>
        )}
      </div>
      )}

      {day && !run && (
        <div className="grid3 statgrid mt">
          <Stat label={t('Skied', 'Geskied')} value={fmtKm(day.skiDistance)} unit="km" />
          <Stat label={t('Lifts', 'Liften')} value={fmtKm(day.liftDistance)} unit="km" />
          <Stat label={t('Vertical', 'Hoogtemeters')} value={Math.round(day.vertical).toLocaleString(locale())} unit="m" />
          {fast ? (
            <>
              <Stat label={t('Top', 'Top')} value={Math.round(day.maxSpeed * 3.6)} unit={day.maxAt?.sa != null ? `${kmh()} ±${Math.max(1, Math.round(day.maxAt.sa * 3.6))}` : kmh()} />
              <Stat label={t('Avg', 'Gem.')} value={Math.round(day.avgSpeed * 3.6)} unit={kmh()} />
            </>
          ) : (
            <>
              <Stat label={t('Ski time', 'Skitijd')} value={fmtDuration(day.skiTime)} />
              <Stat label={t('Lift time', 'Lifttijd')} value={fmtDuration(day.liftTime)} />
            </>
          )}
          <Stat label={t('Runs', 'Afdalingen')} value={day.runs.length} />
        </div>
      )}
      {day && !run && <BatteryLine date={day.date} />}
      {run && (
        <div className="grid3 statgrid mt">
          <Stat label={t('Distance', 'Afstand')} value={fmtKm(run.distance)} unit="km" />
          <Stat label={t('Drop', 'Daling')} value={Math.round(run.drop)} unit="m" />
          <Stat label={t('Time', 'Tijd')} value={fmtDuration(run.end - run.start)} />
        </div>
      )}

      {dayTurns && <TurnCard turns={run ? dayTurns.filter((x) => x.t > run.start && x.t <= run.end + 1000) : dayTurns} run={!!run} />}

      {day && (
        <>
          <div className="section-title">
            <h2>{t('Timeline', 'Tijdlijn')}</h2>
          </div>
          <div className="card tight">
            {timeline(day).map((e, i) =>
              e.kind === 'run' ? (
                <button key={i} className="list-item" style={{ width: '100%', textAlign: 'left', ...(runIdx === e.idx ? { background: 'rgba(124,196,255,.1)', borderRadius: 12 } : {}) }} onClick={() => setRunIdx(e.idx)}>
                  <div style={{ width: 44 }} className="muted small num">
                    {fmtTime(e.t)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0, fontWeight: 700 }}>{e.piste ? <PisteName id={e.piste} /> : t('Off piste', 'Buiten de piste')}</div>
                  {fast && e.time != null && <span className="muted num" style={{ fontSize: 14 }}>{fmtRace(e.time)}</span>}
                  <div className="value-cell">
                    {fast ? Math.round(e.speed * 3.6) : fmtKm(day.runs[e.idx].distance)}
                    <small>{fast ? kmh() : 'km'}</small>
                  </div>
                </button>
              ) : (
                <div key={i} className="list-item muted small">
                  <div style={{ width: 44 }} className="num">
                    {fmtTime(e.t)}
                  </div>
                  <div className="flex" style={{ gap: 8 }}>
                    <Icon name="lift" size={15} /> {e.name}
                  </div>
                </div>
              )
            )}
          </div>
        </>
      )}
      {day && !measuring && (
        <button className="btn ghost block day-delete" onClick={() => (deleteDay(date), onBack())}>
          <Icon name="trash" size={17} /> {t('Delete this day', 'Deze dag verwijderen')}
        </button>
      )}
    </Page>
  );
}

type TL = { kind: 'run'; t: number; idx: number; piste?: string; speed: number; time?: number } | { kind: 'lift'; t: number; name: string };
function timeline(day: DaySummary): TL[] {
  const out: TL[] = [
    ...day.runs.map((r, idx) => ({ kind: 'run' as const, t: r.start, idx, piste: r.primary, speed: r.maxSpeed, time: r.primary ? r.timeByPiste?.[r.primary] : undefined })),
    ...day.lifts.map((l) => ({ kind: 'lift' as const, t: l.start, name: liftById.get(l.liftId)?.name ?? t('Lift', 'Lift') }))
  ];
  return out.sort((a, b) => a.t - b.t);
}

/** What measuring this day cost the battery, from the phone's own percentage. */
function BatteryLine({ date }: { date: string }) {
  const tracking = useStore((s) => s.tracking && s.todayKey === date);
  const [now, setNow] = useState<BatterySample | null>(null);
  // a day still running: also count up to the battery as it is now (a sample is only written
  // when the percentage changes, so the last one can be a while ago)
  useEffect(() => {
    if (!tracking) return setNow(null);
    let alive = true;
    const read = () => void batteryNow().then((b) => alive && b && setNow([Date.now(), b.level, b.charging ? 1 : 0]));
    read();
    const id = setInterval(read, 60_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [tracking]);
  const stored = batterySamples(date);
  const samples = tracking && now && stored.length && now[0] > stored[stored.length - 1][0] ? [...stored, now] : stored;
  const u = batteryUse(samples);
  if (!u) {
    if (!tracking) return null; // a day from before the measurement, or under half an hour
    const since = stored.length ? Math.round((Date.now() - stored[0][0]) / 60_000) : 0;
    return (
      <div className="card battery-line mt">
        <Icon name="bolt" size={18} />
        <div className="muted small" style={{ flex: 1 }}>
          {stored.length
            ? t(`Measuring the battery for ${since} min. After half an hour you'll see the use per hour here.`, `Batterij wordt ${since} min gemeten. Na een half uur zie je hier het verbruik per uur.`)
            : t("Measuring the battery. After half an hour you'll see the use per hour here.", 'Batterij wordt gemeten. Na een half uur zie je hier het verbruik per uur.')}
        </div>
      </div>
    );
  }
  const pct = (n: number) => n.toLocaleString(locale(), { maximumFractionDigits: 1 });
  const hours = u.hours.toLocaleString(locale(), { maximumFractionDigits: 1 });
  return (
    <div className="card battery-line mt">
      <Icon name="bolt" size={18} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div>
          <b className="num">{pct(u.perHour)}%</b> {t('battery per hour', 'batterij per uur')}
          {tracking ? <span className="muted small"> · {t('so far', 'tot nu toe')}</span> : null}
        </div>
        <div className="muted small">
          {u.startLevel}% → {u.endLevel}% · {t(`${pct(u.used)}% in ${hours} h of measuring`, `${pct(u.used)}% in ${hours} u meten`)}
          {u.charged ? ` · ${t('charging time not counted', 'oplaadtijd niet meegeteld')}` : ''}
        </div>
        {tracking && now && !now[2] && u.perHour > 0.5 && <BatteryLeft level={now[1]} perHour={u.perHour} />}
      </div>
    </div>
  );
}

/** Battery honesty: at this rate, when does it reach 10 %? Said plainly, with the last lift as yardstick. */
function BatteryLeft({ level, perHour }: { level: number; perHour: number }) {
  const hoursLeft = Math.max(0, (level - 10) / perHour);
  const until = new Date(Date.now() + hoursLeft * 3_600_000);
  const close = new Date();
  close.setHours(16, 30, 0, 0);
  const time = until.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const enough = until >= close || hoursLeft > 12;
  return (
    <div className={`small battery-left ${enough ? '' : 'short'}`}>
      {enough
        ? t('At this rate it lasts the whole ski day.', 'In dit tempo houdt hij de hele skidag vol.')
        : t(`At this rate it reaches 10% around ${time}. The map in 2D and the screen off save the most.`, `In dit tempo zit je rond ${time} op 10%. Kaart in 2D en scherm uit sparen het meest.`)}
    </div>
  );
}
