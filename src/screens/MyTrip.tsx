import { useMemo } from 'react';
import { MapView } from '../components/MapView';
import { Icon } from '../components/icons';
import { EmptyState, PisteName, Section, Stat } from '../components/ui';
import { difficultyColor, liftById, resort } from '../data/resort';
import { fmtKm, fmtRace } from '../lib/geo';
import { lifetime } from '../lib/services';
import { useStore } from '../lib/store';

/** Your own numbers for the holiday: totals, each day, and which pistes are still to do. */
export function MyTrip({ openDay }: { openDay: (d: string) => void }) {
  const days = useStore((s) => s.days);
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
      <Section title="My trip">
        <div className="card">
          <EmptyState icon="chart">Your trip stats appear after your first run.</EmptyState>
        </div>
      </Section>
    );

  return (
    <>
      <Section title="My trip">
        <div className="grid2">
          <Stat hero icon="ski" label="Skied" value={fmtKm(stats.skiDistance)} unit="km" />
          <Stat hero icon="lift" label="On lifts" value={fmtKm(stats.liftDistance)} unit="km" />
          <Stat icon="bolt" label="Top speed" value={Math.round(stats.maxSpeed * 3.6)} unit="km/h" />
          <Stat icon="descent" label="Vertical" value={Math.round(stats.vertical).toLocaleString()} unit="m" />
        </div>
        {(favPiste || favLift) && (
          <div className="card tight mt" style={{ marginTop: 8 }}>
            {favPiste && (
              <div className="row">
                <div className="grow">
                  <div className="sub">Favourite piste</div>
                  <div className="title">
                    <PisteName id={favPiste[0]} />
                  </div>
                </div>
                <span className="value-cell">
                  {favPiste[1]}
                  <small>runs</small>
                </span>
              </div>
            )}
            {favLift && (
              <div className="row">
                <div className="grow">
                  <div className="sub">Favourite lift</div>
                  <div className="title">{liftById.get(favLift[0])?.name ?? 'Lift'}</div>
                </div>
                <span className="value-cell">
                  {favLift[1]}
                  <small>rides</small>
                </span>
              </div>
            )}
          </div>
        )}
      </Section>

      {Object.keys(stats.bestTimeByPiste ?? {}).length > 0 && (
        <Section title="Best times">
          <div className="card tight">
            {resort.pistes
              .filter((p) => stats.bestTimeByPiste?.[p.id])
              .map((p) => (
                <div key={p.id} className="list-item">
                  <PisteName id={p.id} />
                  <div style={{ flex: 1 }} className="muted small">
                    {new Date(stats.bestTimeByPiste![p.id].t).toLocaleDateString([], { weekday: 'short' })}
                  </div>
                  <span className="value-cell">{fmtRace(stats.bestTimeByPiste![p.id].ms)}</span>
                </div>
              ))}
          </div>
        </Section>
      )}

      <Section title="Days">
        <div className="card tight">
          {list.map((d) => (
            <button key={d.date} className="list-item" onClick={() => openDay(d.date)}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{new Date(d.date).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}</div>
                <div className="muted small">
                  {d.runs.length} runs · top {Math.round(d.maxSpeed * 3.6)} km/h{d.simulated ? ' · simulated' : ''}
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

      <Section title="Pistes done" action={<span className="muted small num">{done.size} / {resort.pistes.length}</span>}>
        <div className="map-mini" style={{ height: 260 }}>
          <MapView pistesDone={done} />
        </div>
        <div className="legend">
          <span>
            <i style={{ background: difficultyColor.blue }} />
            <i style={{ background: difficultyColor.red, marginLeft: -2 }} />
            Skied
          </span>
          <span>
            <i style={{ background: '#6b7a99' }} />
            Still to do
          </span>
        </div>
        {todo.length > 0 && (
          <div className="flex" style={{ margin: '10px 2px 0', flexWrap: 'wrap', gap: 6 }}>
            <span className="muted small">Still to do</span>
            {todo.map((p) => (
              <PisteName key={p.id} id={p.id} size="sm" />
            ))}
          </div>
        )}
      </Section>
    </>
  );
}
