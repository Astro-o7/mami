import { useEffect, useState } from 'react';
import { MeetupForm } from '../components/MeetupForm';
import { Icon } from '../components/icons';
import { Avatar, EmptyState, Rank, Section } from '../components/ui';
import { resort } from '../data/resort';
import type { Meetup, MemberStats } from '../lib/backend/types';
import { fmtKm } from '../lib/geo';
import { rsvp } from '../lib/services';
import { dateKey, useStore } from '../lib/store';

type Board = 'speed' | 'distance' | 'vertical' | 'runs' | 'lift';
const BOARDS: { id: Board; label: string; val: (s: MemberStats) => number; fmt: (v: number) => string }[] = [
  { id: 'speed', label: 'Top speed', val: (s) => s.maxSpeed, fmt: (v) => `${Math.round(v * 3.6)} km/h` },
  { id: 'distance', label: 'Distance', val: (s) => s.skiDistance, fmt: (v) => `${fmtKm(v)} km` },
  { id: 'vertical', label: 'Vertical', val: (s) => s.vertical, fmt: (v) => `${Math.round(v).toLocaleString()} m` },
  { id: 'runs', label: 'Runs', val: (s) => s.runs, fmt: (v) => `${v}` },
  { id: 'lift', label: 'Lift km', val: (s) => s.liftDistance, fmt: (v) => `${fmtKm(v)} km` }
];

export function Group({ onShowMap }: { onShowMap: () => void }) {
  const me = useStore((s) => s.me)!;
  const stats = useStore((s) => s.stats);
  const meetups = useStore((s) => s.meetups);
  const backend = useStore((s) => s.backend)!;
  const [board, setBoard] = useState<Board>('speed');
  const [scope, setScope] = useState<'all' | 'today'>('all');
  const [piste, setPiste] = useState(resort.pistes.find((p) => p.difficulty === 'black')?.id ?? resort.pistes[0].id);
  const [form, setForm] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const upcoming = meetups.filter((m) => m.at > Date.now() - 20 * 60_000);
  const b = BOARDS.find((x) => x.id === board)!;
  const todayKey = dateKey();
  const val = (s: MemberStats) => {
    if (scope === 'all') return b.val(s);
    const t = s.today?.date === todayKey ? s.today : undefined;
    if (!t) return 0;
    return board === 'speed' ? t.maxSpeed : board === 'distance' ? t.skiDistance : board === 'vertical' ? t.vertical : board === 'runs' ? t.runs : 0;
  };
  const ranked = stats.filter((s) => val(s) > 0).sort((x, y) => val(y) - val(x));
  const myRank = ranked.findIndex((s) => s.uid === me.uid);
  const top = showAll ? ranked : ranked.slice(0, 10);

  const slope = stats
    .filter((s) => s.bestByPiste[piste])
    .map((s) => ({ s, v: s.bestByPiste[piste].speed, t: s.bestByPiste[piste].t }))
    .sort((x, y) => y.v - x.v);

  return (
    <div className="screen">
      <div className="topbar">
        <div>
          <div className="eyebrow">Snow happy together</div>
          <h1>The Group</h1>
        </div>
        <button className="btn sm primary" onClick={() => setForm(true)}>
          <Icon name="plus" size={16} /> New meetup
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

      <Section title="Leaderboard">
        <div className="seg" style={{ marginBottom: 10 }}>
          <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
            Whole trip
          </button>
          <button className={scope === 'today' ? 'on' : ''} onClick={() => setScope('today')}>
            Today
          </button>
        </div>
        <div className="chips" style={{ marginBottom: 10 }}>
          {BOARDS.filter((x) => scope === 'all' || x.id !== 'lift').map((x) => (
            <button key={x.id} className={`chip ${board === x.id ? 'on' : ''}`} onClick={() => setBoard(x.id)}>
              {x.label}
            </button>
          ))}
        </div>
        <div className="card tight">
          {ranked.length === 0 && <div className="empty small">No one has skied yet{scope === 'today' ? ' today' : ''}.</div>}
          {top.map((s, i) => (
            <LeaderRow key={s.uid} i={i} s={s} me={me.uid} value={b.fmt(val(s))} max={val(ranked[0])} v={val(s)} />
          ))}
          {myRank >= 10 && !showAll && (
            <>
              <div className="center muted">⋯</div>
              <LeaderRow i={myRank} s={ranked[myRank]} me={me.uid} value={b.fmt(val(ranked[myRank]))} max={val(ranked[0])} v={val(ranked[myRank])} />
            </>
          )}
          {ranked.length > 10 && (
            <button className="btn sm ghost block" onClick={() => setShowAll((x) => !x)}>
              {showAll ? 'Show top 10' : `Show all ${ranked.length}`}
            </button>
          )}
        </div>
      </Section>

      <Section title="Fastest on the slope">
        <div className="card tight">
          <select className="input" value={piste} onChange={(e) => setPiste(e.target.value)} style={{ marginBottom: 6 }}>
            {resort.pistes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.number}. {p.name} ({p.difficulty === 'route' ? 'ski route' : p.difficulty})
              </option>
            ))}
          </select>
          {slope.length === 0 && <div className="empty small">Nobody has been clocked on this piste yet.</div>}
          {slope.slice(0, 10).map(({ s, v, t }, i) => (
            <div key={s.uid} className={`list-item ${s.uid === me.uid ? 'me-row' : ''}`}>
              <Rank i={i} />
              <Avatar name={s.name} color={s.color} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{s.uid === me.uid ? 'You' : s.name}</div>
                <div className="muted small">{new Date(t).toLocaleDateString([], { weekday: 'short' })} {new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</div>
              </div>
              <div className="value-cell">
                {Math.round(v * 3.6)}
                <small>km/h</small>
              </div>
            </div>
          ))}
        </div>
        
      </Section>

      {form && <MeetupForm onClose={() => setForm(false)} />}
    </div>
  );
}

function LeaderRow({ i, s, me, value, max, v }: { i: number; s: MemberStats; me: string; value: string; max: number; v: number }) {
  return (
    <div className={`list-item ${s.uid === me ? 'me-row' : ''}`}>
      <Rank i={i} />
      <Avatar name={s.name} color={s.color} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{s.uid === me ? 'You' : s.name}</div>
        <div className="bar" style={{ marginTop: 5 }}>
          <i style={{ width: `${max ? (v / max) * 100 : 0}%`, background: s.uid === me ? 'var(--accent)' : 'var(--surface-3)' }} />
        </div>
      </div>
      <div className="value-cell" style={{ minWidth: 72 }}>{value}</div>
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
