import { useMemo } from 'react';
import { Icon, type IconName } from '../components/icons';
import { Avatar, Page, PisteName, Section, Stat } from '../components/ui';
import type { MemberStats } from '../lib/backend/types';
import { challengeFor } from '../lib/challenges';
import { fmtKm, fmtRace, fmtTime } from '../lib/geo';
import { useStore } from '../lib/store';

type Today = NonNullable<MemberStats['today']>;
interface Award {
  icon: IconName;
  title: string;
  pick: (t: Today) => number | undefined;
  lowest?: boolean;
  fmt: (v: number) => string;
}

// Crew awards for the day; each goes to whoever leads that category.
const AWARDS: Award[] = [
  { icon: 'bolt', title: 'Speed of the day', pick: (t) => t.maxSpeed, fmt: (v) => `${Math.round(v * 3.6)} km/h` },
  { icon: 'ski', title: 'Most kilometres', pick: (t) => t.skiDistance, fmt: (v) => `${fmtKm(v)} km` },
  { icon: 'repeat', title: 'Lap machine', pick: (t) => t.runs, fmt: (v) => `${v} runs` },
  { icon: 'sunrise', title: 'First up', pick: (t) => t.firstLift, lowest: true, fmt: (v) => fmtTime(v) },
  { icon: 'sunset', title: 'Last down', pick: (t) => t.lastRun, fmt: (v) => fmtTime(v) },
  { icon: 'kids', title: 'Pannenkoeken champion', pick: (t) => t.liftCounts?.['bidner'] || undefined, fmt: (v) => `${v} rides` }
];

/** End-of-day summary: your day, the daily challenge and the crew awards. */
export function Recap({ date, onBack, openDay }: { date: string; onBack: () => void; openDay: (d: string) => void }) {
  const day = useStore((s) => s.days[date]);
  const stats = useStore((s) => s.stats);
  const me = useStore((s) => s.me)!;
  const challenge = challengeFor(date);
  const cp = challenge.progress(day);

  const fastest = day?.runs.slice().sort((a, b) => b.maxSpeed - a.maxSpeed)[0];
  const bestTime = Object.entries(day?.bestTimeByPiste ?? {}).sort((a, b) => a[1].ms - b[1].ms)[0];

  const awards = useMemo(() => {
    const today = stats.filter((s) => s.today?.date === date);
    return AWARDS.map((a) => {
      const ranked = today
        .map((s) => ({ s, v: a.pick(s.today!) }))
        .filter((x): x is { s: MemberStats; v: number } => x.v != null && x.v > 0)
        .sort((x, y) => (a.lowest ? x.v - y.v : y.v - x.v));
      return { a, winner: ranked[0] };
    }).filter((x) => x.winner);
  }, [stats, date]);
  const doneCount = stats.filter((s) => s.today?.date === date && s.today.challengeDone).length;

  return (
    <Page title={`Recap · ${new Date(date).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short' })}`} onBack={onBack}>
      {day ? (
        <>
          <div className="card" style={{ textAlign: 'center', padding: '20px 16px' }}>
            <div className="eyebrow">You skied</div>
            <div className="num" style={{ fontSize: 60, fontWeight: 600, lineHeight: 1.05, marginTop: 6 }}>
              {fmtKm(day.skiDistance)}
              <span style={{ fontSize: 18, color: 'var(--muted)', fontFamily: 'var(--font-ui)', fontWeight: 600 }}> km</span>
            </div>
            <div className="grid3 mt2">
              <Stat label="Top speed" value={Math.round(day.maxSpeed * 3.6)} unit="km/h" />
              <Stat label="Vertical" value={Math.round(day.vertical).toLocaleString()} unit="m" />
              <Stat label="Runs" value={day.runs.length} />
            </div>
          </div>

          {(fastest || bestTime) && (
            <div className="card tight mt">
              {fastest?.primary && (
                <div className="list-item">
                  <div className="ico-tile">
                    <Icon name="bolt" size={18} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="muted small">Fastest run</div>
                    <PisteName id={fastest.primary} size="sm" />
                  </div>
                  <span className="value-cell">
                    {Math.round(fastest.maxSpeed * 3.6)}
                    <small>km/h</small>
                  </span>
                </div>
              )}
              {bestTime && (
                <div className="list-item">
                  <div className="ico-tile">
                    <Icon name="timer" size={18} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="muted small">Best race time</div>
                    <PisteName id={bestTime[0]} size="sm" />
                  </div>
                  <span className="value-cell">{fmtRace(bestTime[1].ms)}</span>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="card empty">No runs recorded on this day.</div>
      )}

      <Section title="Daily challenge">
        <div className="card flex" style={{ gap: 12 }}>
          <div className="ico-tile" style={cp.p >= 1 ? { color: 'var(--gold)', background: 'rgba(245,200,106,.14)' } : undefined}>
            <Icon name={cp.p >= 1 ? 'check' : challenge.icon} size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700 }}>{challenge.title}</div>
            <div className="muted small">
              {challenge.desc} · {cp.p >= 1 ? 'done' : cp.label}
            </div>
          </div>
          <span className="muted small">{doneCount} in the crew</span>
        </div>
      </Section>

      {awards.length > 0 && (
        <Section title="Crew awards">
          <div className="card tight">
            {awards.map(({ a, winner }) => (
              <div key={a.title} className={`list-item ${winner.s.uid === me.uid ? 'me-row' : ''}`}>
                <div className="ico-tile" style={{ color: 'var(--gold)', background: 'rgba(245,200,106,.12)' }}>
                  <Icon name={a.icon} size={18} />
                </div>
                <Avatar name={winner.s.name} color={winner.s.color} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="muted small">{a.title}</div>
                  <div style={{ fontWeight: 700 }}>{winner.s.uid === me.uid ? 'You' : winner.s.name}</div>
                </div>
                <span className="value-cell" style={{ fontSize: 16 }}>
                  {a.fmt(winner.v)}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {day && (
        <button className="btn block mt2" onClick={() => openDay(date)}>
          <Icon name="chart" size={18} /> Speed graph and map
        </button>
      )}
    </Page>
  );
}
