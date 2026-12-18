import { useMemo, useState } from 'react';
import { Seg } from '../components/motion';
import type { DaySummary } from '../lib/tracker/types';
import { t, kmh, locale, runsWord } from '../lib/i18n';
import { MapView } from '../components/MapView';
import { Icon, type IconName } from '../components/icons';
import { EmptyState, PisteName, Section, Stat } from '../components/ui';
import { difficultyColor, liftById, resort, difficultyName } from '../data/resort';
import { fmtKm, fmtRace } from '../lib/geo';
import { lifetime } from '../lib/services';
import { speedOn, useStore } from '../lib/store';
import { ls } from '../lib/safeStorage';
import { turnStats } from '../lib/turns';

/** Your own numbers for the holiday: totals, each day, and which pistes are still to do. */
export function MyTrip({ openDay }: { openDay: (d: string) => void }) {
  const days = useStore((s) => s.days);
  const fast = useStore(speedOn);
  const stats = useMemo(() => lifetime(), [days]);
  const list = Object.values(days)
    .filter((d) => d.runs.length)
    .sort((a, b) => b.date.localeCompare(a.date));
  const done = useMemo(() => new Set(Object.keys(stats.pisteCounts)), [stats]);
  const todo = resort.pistes.filter((p) => !done.has(p.id));
  const favLift = Object.entries(stats.liftCounts).sort((a, b) => b[1] - a[1])[0];
  const favPiste = Object.entries(stats.pisteCounts).sort((a, b) => b[1] - a[1])[0];
  const metric = useDayMetric(list);

  if (!list.length)
    return (
      <Section title={t('My trip', 'Mijn reis')}>
        <div className="card">
          <EmptyState icon="chart">{t('Your trip stats appear after your first run.', 'Je statistieken verschijnen na je eerste afdaling.')}</EmptyState>
        </div>
      </Section>
    );

  return (
    <>
      <Section title={t('My trip', 'Mijn reis')}>
        <div className="grid2">
          <Stat hero icon="ski" label={t('Skied', 'Geskied')} value={fmtKm(stats.skiDistance)} unit="km" />
          <Stat hero icon="lift" label={t('On lifts', 'In liften')} value={fmtKm(stats.liftDistance)} unit="km" />
          {fast ? (
            <Stat icon="bolt" label={t('Top speed', 'Topsnelheid')} value={Math.round(stats.maxSpeed * 3.6)} unit={kmh()} />
          ) : (
            <Stat icon="repeat" label={t('Runs', 'Afdalingen')} value={stats.runs} />
          )}
          <Stat icon="descent" label={t('Vertical', 'Hoogtemeters')} value={Math.round(stats.vertical).toLocaleString(locale())} unit="m" />
        </div>
        {(favPiste || favLift) && (
          <div className="card tight mt" style={{ marginTop: 8 }}>
            {favPiste && (
              <div className="row">
                <div className="grow">
                  <div className="sub">{t('Favourite piste', 'Favoriete piste')}</div>
                  <div className="title flex" style={{ gap: 10 }}>
                    <PisteName id={favPiste[0]} />
                    {(() => {
                      const p = resort.pistes.find((x) => x.id === favPiste[0]);
                      return p ? <span>{p.nick ?? difficultyName[p.difficulty]}</span> : null;
                    })()}
                  </div>
                </div>
                <span className="value-cell">
                  {favPiste[1]}
                  <small>{t('runs', 'keer')}</small>
                </span>
              </div>
            )}
            {favLift && (
              <div className="row">
                <div className="grow">
                  <div className="sub">{t('Favourite lift', 'Favoriete lift')}</div>
                  <div className="title">{liftById.get(favLift[0])?.name ?? t('Lift', 'Lift')}</div>
                </div>
                <span className="value-cell">
                  {favLift[1]}
                  <small>{t('rides', 'ritten')}</small>
                </span>
              </div>
            )}
          </div>
        )}
      </Section>

      {/* your days first: opening one is what this page is mostly for. One switch for the bars and the list */}
      <Section title={t('Per day', 'Per dag')} action={metric.switcher}>
        {list.length > 1 && <DayChart list={list} openDay={openDay} metric={metric} />}
        <div className="card tight" style={list.length > 1 ? { marginTop: 8 } : undefined}>
          {list.map((d) => (
            <button key={d.date} className="list-item" onClick={() => openDay(d.date)}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{new Date(d.date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' })}</div>
                <div className="muted small">
                  {d.runs.length} {runsWord(d.runs.length)} · {fast && metric.m !== 'speed' ? `top ${Math.round(d.maxSpeed * 3.6)} ${kmh()}` : `${fmtKm(d.skiDistance)} km`}{d.simulated ? t(' · simulated', ' · gesimuleerd') : ''}
                </div>
              </div>
              <span className="value-cell">
                {metric.label(metric.valueOf(d))}
                <small>{metric.unit.trim()}</small>
              </span>
              <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
            </button>
          ))}
        </div>
      </Section>

      <Records />

      {fast && Object.keys(stats.bestTimeByPiste ?? {}).length > 0 && (
        <Section title={t('Best times', 'Beste tijden')}>
          <div className="card tight">
            {resort.pistes
              .filter((p) => stats.bestTimeByPiste?.[p.id])
              .map((p) => (
                <div key={p.id} className="list-item">
                  <PisteName id={p.id} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{p.nick ?? difficultyName[p.difficulty]}</div>
                    <div className="muted small">{new Date(stats.bestTimeByPiste![p.id].t).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })}</div>
                  </div>
                  <span className="value-cell">{fmtRace(stats.bestTimeByPiste![p.id].ms)}</span>
                </div>
              ))}
          </div>
        </Section>
      )}


      <Section title={t('Pistes done', 'Pistes gedaan')} action={<span className="muted small num">{done.size} / {resort.pistes.length}</span>}>
        <div className="map-mini" style={{ height: 260 }}>
          <MapView pistesDone={done} />
        </div>
        <div className="legend">
          <span>
            <i style={{ background: difficultyColor.blue }} />
            <i style={{ background: difficultyColor.red, marginLeft: -2 }} />
            {t('Skied', 'Geskied')}
          </span>
          <span>
            <i style={{ background: '#6b7a99' }} />
            {t('Still to do', 'Nog te doen')}
          </span>
        </div>
        {todo.length > 0 && (
          <div className="flex" style={{ margin: '10px 2px 0', flexWrap: 'wrap', gap: 6 }}>
            <span className="muted small">{t('Still to do', 'Nog te doen')}</span>
            {todo.map((p) => (
              <PisteName key={p.id} id={p.id} size="sm" />
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

/** Your best of everything, each with the day it happened. */
function Records() {
  const days = useStore((s) => s.days);
  const air = useStore((s) => s.air);
  const fast = useStore(speedOn);
  const list = Object.values(days).filter((d) => d.runs.length);
  const top = <T,>(xs: T[], v: (x: T) => number) => xs.reduce<T | null>((b, x) => (!b || v(x) > v(b) ? x : b), null);
  const date = (t: number) => new Date(t).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' });
  const speedDay = top(list, (d) => d.maxSpeed);
  const runs = list.flatMap((d) => d.runs);
  const longRun = top(runs, (r) => r.distance);
  const bigDay = top(list, (d) => d.skiDistance);
  const vertDay = top(list, (d) => d.vertical);
  const holdDay = top(list, (d) => d.hold50 ?? 0);
  const jump = top(Object.values(air).flat(), (j) => j.ms);
  const rows: { icon: IconName; label: string; value: string; when: string; checked?: boolean }[] = [];
  if (fast && speedDay?.maxSpeed) rows.push({ icon: 'bolt', label: t('Top speed', 'Topsnelheid'), value: `${Math.round(speedDay.maxSpeed * 3.6)} ${kmh()}`, when: date(speedDay.maxAt?.t ?? speedDay.start), checked: speedDay.maxVerified });
  if (longRun) rows.push({ icon: 'ruler', label: t('Longest run', 'Langste afdaling'), value: `${fmtKm(longRun.distance)} km`, when: `${date(longRun.start)} · ${Math.round(longRun.drop)} m ${t('down', 'omlaag')}` });
  if (bigDay) rows.push({ icon: 'ski', label: t('Biggest day', 'Grootste dag'), value: `${fmtKm(bigDay.skiDistance)} km`, when: `${date(bigDay.start)} · ${bigDay.runs.length} ${runsWord(bigDay.runs.length)}` });
  if (vertDay) rows.push({ icon: 'descent', label: t('Most vertical in a day', 'Meeste hoogtemeters op een dag'), value: `${Math.round(vertDay.vertical).toLocaleString(locale())} m`, when: date(vertDay.start) });
  if (fast && holdDay?.hold50) rows.push({ icon: 'timer', label: t('Held 50 km/h for', '50 km/u vastgehouden'), value: `${holdDay.hold50} s`, when: date(holdDay.start) });
  if (fast && jump) rows.push({ icon: 'park', label: t('Longest jump', 'Langste sprong'), value: `${(jump.ms / 1000).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`, when: date(jump.t) });
  if (!rows.length) return null;
  return (
    <Section title={t('Personal records', 'Persoonlijke records')}>
      <div className="card tight">
        {rows.map((r) => (
          <div key={r.label} className="list-item">
            <div className="ico-tile" style={{ color: 'var(--gold)', background: 'rgba(245,200,106,.12)' }}>
              <Icon name={r.icon} size={18} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="muted small">{r.label}</div>
              <div className="small">{r.when}</div>
            </div>
            <span className="value-cell">
              {r.checked && <Icon name="check" size={13} className="verified" aria-label={t('checked against the GPS positions', 'gecontroleerd met de GPS-posities')} />}
              {r.value}
            </span>
          </div>
        ))}
      </div>
    </Section>
  );
}

type ChartMetric = 'speed' | 'km' | 'vert' | 'runs' | 'carve';
const CHART_KEY = 'mami.dayChart';

/** What the days are measured by: top speed first (when speed is on), the rest a tap away; one choice for the chart and the list. */
function useDayMetric(list: DaySummary[]) {
  const fast = useStore(speedOn);
  const turnsOn = useStore((s) => s.settings.turns !== false);
  const turns = useStore((s) => s.turns);
  const carve = useMemo(() => new Map(list.map((d) => [d.date, turns[d.date]?.length ? turnStats(turns[d.date])?.score ?? 0 : 0])), [turns, list]);
  const hasCarve = turnsOn && [...carve.values()].some((v) => v > 0);
  const options: ChartMetric[] = [...(fast ? (['speed'] as const) : []), 'km', 'vert', 'runs', ...(hasCarve ? (['carve'] as const) : [])];
  const [pick, setPick] = useState<ChartMetric | null>(() => (ls.get(CHART_KEY) as ChartMetric) || null);
  const m: ChartMetric = pick && options.includes(pick) ? pick : options[0];
  const setM = (k: ChartMetric) => (ls.set(CHART_KEY, k), setPick(k));
  const valueOf = (d: DaySummary) => (m === 'speed' ? d.maxSpeed * 3.6 : m === 'km' ? d.skiDistance / 1000 : m === 'vert' ? d.vertical : m === 'runs' ? d.runs.length : carve.get(d.date) ?? 0);
  const label = (v: number) => (m === 'km' ? fmtKm(v * 1000) : Math.round(v).toLocaleString(locale()));
  const unit = m === 'speed' ? ` ${kmh()}` : m === 'km' ? ' km' : m === 'vert' ? ' m' : m === 'carve' ? ' / 100' : '';
  const names: Record<ChartMetric, string> = { speed: t('top', 'top'), km: 'km', vert: t('vert', 'hoogte'), runs: t('runs', 'afd.'), carve: t('turns', 'bochten') };
  const opt = (k: ChartMetric) => (
    <button key={k} className={m === k ? 'on' : ''} onClick={() => setM(k)} style={{ padding: '5px 9px', fontSize: 12 }}>
      {names[k]}
    </button>
  );
  return { m, valueOf, label, unit, switcher: <Seg style={{ padding: 2 }}>{options.map(opt)}</Seg> };
}

type DayMetric = ReturnType<typeof useDayMetric>;

/** One bar per day; tap a bar to open that day. */
function DayChart({ list, openDay, metric }: { list: DaySummary[]; openDay: (d: string) => void; metric: DayMetric }) {
  const { valueOf, label, unit } = metric;
  const asc = list.slice().reverse().slice(-14);
  const vals = asc.map(valueOf);
  const top = Math.max(...vals, 1e-9);
  const best = vals.indexOf(Math.max(...vals));
  return (
      <div className="card day-chart" role="list">
        {asc.map((d, i) => (
          <button
            key={d.date}
            role="listitem"
            className={`dc-col ${i === best ? 'best' : ''}`}
            onClick={() => openDay(d.date)}
            aria-label={`${new Date(d.date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' })}: ${label(vals[i])}${unit}`}
          >
            <span className="dc-val num">{label(vals[i])}</span>
            <span className="dc-bar" style={{ height: `${Math.max(4, (vals[i] / top) * 100)}%` }} />
            <span className="dc-day">{new Date(d.date).toLocaleDateString(locale(), { weekday: 'narrow' })}</span>
          </button>
        ))}
      </div>
  );
}
