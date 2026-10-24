import { useEffect, useState } from 'react';
import { MeetupForm } from '../components/MeetupForm';
import { Icon, type IconName } from '../components/icons';
import { Avatar, EmptyState, Rank, Section } from '../components/ui';
import { difficultyColor, resort } from '../data/resort';
import type { Meetup, MemberStats } from '../lib/backend/types';
import { fmtKm, fmtRace, fmtTime } from '../lib/geo';
import { rsvp } from '../lib/services';
import { dateKey, useStore } from '../lib/store';

type Metric = 'speed' | 'distance' | 'vertical';
const METRICS: { id: Metric; title: string; icon: IconName; all: (s: MemberStats) => number; today: (t: NonNullable<MemberStats['today']>) => number; fmt: (v: number) => [string, string] }[] = [
  { id: 'speed', title: 'Fastest', icon: 'bolt', all: (s) => s.maxSpeed, today: (t) => t.maxSpeed, fmt: (v) => [`${Math.round(v * 3.6)}`, 'km/h'] },
  { id: 'distance', title: 'Most km', icon: 'ski', all: (s) => s.skiDistance, today: (t) => t.skiDistance, fmt: (v) => [fmtKm(v), 'km'] },
  { id: 'vertical', title: 'Most vertical', icon: 'descent', all: (s) => s.vertical, today: (t) => t.vertical, fmt: (v) => [Math.round(v).toLocaleString(), 'm'] }
];

export function Group({ onShowMap }: { onShowMap: () => void }) {
  const me = useStore((s) => s.me)!;
  const stats = useStore((s) => s.stats);
  const meetups = useStore((s) => s.meetups);
  const backend = useStore((s) => s.backend)!;
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [piste, setPiste] = useState(resort.pistes.find((p) => p.difficulty === 'black')?.id ?? resort.pistes[0].id);
  const [form, setForm] = useState(false);
  const [slopeBy, setSlopeBy] = useState<'time' | 'speed'>('time');
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const upcoming = meetups.filter((m) => m.at > Date.now() - 20 * 60_000);
  const todayKey = dateKey();
  const value = (s: MemberStats, m: (typeof METRICS)[number]) => (scope === 'all' ? m.all(s) : s.today?.date === todayKey ? m.today(s.today) : 0);

  const slope =
    slopeBy === 'time'
      ? stats
          .filter((s) => s.bestTimeByPiste?.[piste])
          .map((s) => ({ s, v: s.bestTimeByPiste![piste].ms, t: s.bestTimeByPiste![piste].t }))
          .sort((x, y) => x.v - y.v)
      : stats
          .filter((s) => s.bestByPiste[piste])
          .map((s) => ({ s, v: s.bestByPiste[piste].speed, t: s.bestByPiste[piste].t }))
          .sort((x, y) => y.v - x.v);

  return (
    <div className="screen">
      <div className="topbar">
        <div>
          <div className="eyebrow">Snow happy together</div>
          <h1>Crew</h1>
        </div>
        <button className="btn sm primary" onClick={() => setForm(true)}>
          <Icon name="plus" size={16} /> Meetup
        </button>
      </div>

      <Section title="Meetups">
        {upcoming.length === 0 && (
          <div className="card">
            <EmptyState icon="pin">No meetups planned. Pick a spot and a time, and everyone gets a notification.</EmptyState>
          </div>
        )}
        {upcoming.map((m) => (
          <MeetupCard key={m.id} m={m} me={me.uid} total={stats.length} onMap={onShowMap} onDelete={m.by === me.uid ? () => backend.deleteMeetup(m.id) : undefined} />
        ))}
      </Section>

      <Section
        title="Podium"
        action={
          <div className="seg" style={{ padding: 2 }}>
            <button className={scope === 'today' ? 'on' : ''} onClick={() => setScope('today')} style={{ padding: '5px 10px', fontSize: 12 }}>
              Today
            </button>
            <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')} style={{ padding: '5px 10px', fontSize: 12 }}>
              Trip
            </button>
          </div>
        }
      >
        <div className="card tight">
          {METRICS.map((m) => {
            const ranked = stats.filter((s) => value(s, m) > 0).sort((x, y) => value(y, m) - value(x, m));
            const leader = ranked[0];
            const myRank = ranked.findIndex((s) => s.uid === me.uid);
            const [v, unit] = leader ? m.fmt(value(leader, m)) : ['–', ''];
            return (
              <div key={m.id} className="list-item">
                <div className="ico-tile">
                  <Icon name={m.icon} size={18} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="muted small">{m.title}</div>
                  <div style={{ fontWeight: 700 }}>{leader ? (leader.uid === me.uid ? 'You' : leader.name) : 'Nobody yet'}</div>
                  {myRank > 0 && (
                    <div className="muted small">
                      You: #{myRank + 1} · {m.fmt(value(ranked[myRank], m)).join(' ')}
                    </div>
                  )}
                </div>
                <div className="value-cell">
                  {v}
                  <small>{unit}</small>
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      <Section
        title="Fastest per slope"
        action={
          <div className="seg" style={{ padding: 2 }}>
            <button className={slopeBy === 'time' ? 'on' : ''} onClick={() => setSlopeBy('time')} style={{ padding: '5px 10px', fontSize: 12 }}>
              Time
            </button>
            <button className={slopeBy === 'speed' ? 'on' : ''} onClick={() => setSlopeBy('speed')} style={{ padding: '5px 10px', fontSize: 12 }}>
              Top speed
            </button>
          </div>
        }
      >
        <div className="card tight" style={{ paddingTop: 12 }}>
          <div className="chips" style={{ padding: '2px 0 8px', flexWrap: 'wrap' }}>
            {resort.pistes.map((p) => (
              <button key={p.id} className={`piste-badge ${p.difficulty} ${piste === p.id ? 'on' : ''}`} style={{ background: difficultyColor[p.difficulty], opacity: piste === p.id ? 1 : 0.55 }} onClick={() => setPiste(p.id)} aria-label={`${p.difficulty} ${p.label}`}>
                {p.label}
              </button>
            ))}
          </div>
          {slope.length === 0 && <div className="empty small">{slopeBy === 'time' ? 'No full top-to-bottom runs on this piste yet.' : 'Nobody has been clocked on this piste yet.'}</div>}
          {slope.slice(0, 5).map(({ s, v, t }, i) => (
            <div key={s.uid} className={`list-item ${s.uid === me.uid ? 'me-row' : ''}`}>
              <Rank i={i} />
              <Avatar name={s.name} color={s.color} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{s.uid === me.uid ? 'You' : s.name}</div>
                <div className="muted small">{new Date(t).toLocaleDateString([], { weekday: 'short' })} {fmtTime(t)}</div>
              </div>
              <div className="value-cell">
                {slopeBy === 'time' ? (
                  fmtRace(v)
                ) : (
                  <>
                    {Math.round(v * 3.6)}
                    <small>km/h</small>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </Section>

      {form && <MeetupForm onClose={() => setForm(false)} />}
    </div>
  );
}

function MeetupCard({ m, me, total, onMap, onDelete }: { m: Meetup; me: string; total: number; onMap: () => void; onDelete?: () => void }) {
  const mins = Math.round((m.at - Date.now()) / 60_000);
  const time = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const when = new Date(m.at).toDateString() === new Date().toDateString() ? time : `${new Date(m.at).toLocaleDateString([], { weekday: 'short' })} ${time}`;
  const yes = Object.values(m.rsvp).filter((r) => r === 'yes').length;
  const late = Object.values(m.rsvp).filter((r) => r === 'late').length;
  const mine = m.rsvp[me];
  const sos = m.kind === 'sos';
  return (
    <div className="card" style={sos ? { borderColor: 'rgba(248,113,113,.45)' } : undefined}>
      <div className="between">
        <div style={{ minWidth: 0 }}>
          <div className="eyebrow" style={sos ? { color: 'var(--bad)' } : undefined}>{sos ? 'Help needed' : `Meetup · by ${m.by === me ? 'you' : m.byName}`}</div>
          <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>{sos ? `${m.byName} needs help` : m.title}</div>
          <div className="muted">
            {m.place} · {when}
          </div>
        </div>
        <div style={{ textAlign: 'center', flex: 'none' }}>
          <div className="num" style={{ fontSize: 30, fontWeight: 600, lineHeight: 1, color: mins <= 10 ? 'var(--warn)' : 'var(--accent)' }}>
            {mins <= 0 ? 'Now' : mins >= 12 * 60 ? <Icon name="calendar" size={24} /> : mins >= 60 ? `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}` : mins}
          </div>
          {mins > 0 && mins < 60 && <div className="muted small">min</div>}
          {mins >= 12 * 60 && <div className="muted small">{new Date(m.at).toLocaleDateString([], { weekday: 'short' })}</div>}
        </div>
      </div>
      {m.note && <div style={{ marginTop: 8 }}>{m.note}</div>}
      {!sos && (
        <>
          <div className="bar mt">
            <i style={{ width: `${total ? (yes / total) * 100 : 0}%` }} />
          </div>
          <div className="muted small" style={{ marginTop: 6 }}>
            {yes} coming{late ? ` · ${late} running late` : ''}
          </div>
          <div className="flex mt">
            {(['yes', 'late', 'no'] as const).map((r) => (
              <button key={r} className="btn sm" style={{ flex: 1, ...(mine === r ? { background: 'var(--accent)', color: 'var(--accent-ink)', border: 0 } : {}) }} onClick={() => rsvp(m.id, r)}>
                {r === 'yes' ? 'Coming' : r === 'late' ? 'Late' : 'Can’t'}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="flex mt">
        <button className="btn sm ghost" onClick={onMap}>
          Show on map
        </button>
        <div className="spacer" />
        {onDelete && (
          <button className="btn sm ghost" style={{ color: 'var(--bad)' }} onClick={onDelete}>
            {sos ? 'I’m OK now' : 'Cancel'}
          </button>
        )}
      </div>
    </div>
  );
}
