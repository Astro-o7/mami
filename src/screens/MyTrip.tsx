import { useMemo } from 'react';
import { t, kmh, locale } from '../lib/i18n';
import { MapView } from '../components/MapView';
import { Icon } from '../components/icons';
import { EmptyState, PisteName, Section, Stat } from '../components/ui';
import { difficultyColor, liftById, resort, difficultyName } from '../data/resort';
import { fmtKm, fmtRace } from '../lib/geo';
import { lifetime } from '../lib/services';
import { speedOn, useStore } from '../lib/store';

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

      {Object.keys(stats.bestTimeByPiste ?? {}).length > 0 && (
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

      <Section title={t('Days', 'Dagen')}>
        <div className="card tight">
          {list.map((d) => (
            <button key={d.date} className="list-item" onClick={() => openDay(d.date)}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{new Date(d.date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' })}</div>
                <div className="muted small">
                  {d.runs.length} {t('runs', 'afdalingen')} · {fast ? `top ${Math.round(d.maxSpeed * 3.6)} ${kmh()}` : `${fmtKm(d.skiDistance)} km`}{d.simulated ? t(' · simulated', ' · gesimuleerd') : ''}
                </div>
              </div>
              <span className="value-cell">
                {fmtKm(d.skiDistance)}
                <small>km</small>
              </span>
              <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
            </button>
          ))}
        </div>
      </Section>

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
