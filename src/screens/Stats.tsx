import { useMemo, useState } from 'react';
import { Avatar, PisteName, Section, Stat } from '../components/ui';
import { difficultyColor, liftById, pisteById, resort } from '../data/resort';
import type { MemberStats } from '../lib/backend/types';
import { fmtDuration, fmtKm } from '../lib/geo';
import { lifetime } from '../lib/services';
import { useStore } from '../lib/store';

export function Stats({ openDay }: { openDay: (d: string) => void }) {
  const [tab, setTab] = useState<'me' | 'group'>('me');
  return (
    <div className="screen">
      <div className="topbar">
        <div>
          <div className="eyebrow">Zettersfeld Lienz</div>
          <h1>Stats</h1>
        </div>
      </div>
      <div className="seg">
        <button className={tab === 'me' ? 'on' : ''} onClick={() => setTab('me')}>
          Me
        </button>
        <button className={tab === 'group' ? 'on' : ''} onClick={() => setTab('group')}>
          Everyone
        </button>
      </div>
      {tab === 'me' ? <MyStats openDay={openDay} /> : <GroupStats />}
    </div>
  );
}

function Ring({ value, total, size = 92, color = 'var(--ice)' }: { value: number; total: number; size?: number; color?: string }) {
  const r = size / 2 - 7;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} style={{ flex: 'none' }}>
      <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(5,12,30,.7)" strokeWidth="9" fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="9" fill="none" strokeLinecap="round" strokeDasharray={`${(value / total) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" textAnchor="middle" dy="6" fill="#fff" fontWeight="800" fontSize="19">
        {value}/{total}
      </text>
    </svg>
  );
}

function Bars({ rows, unit = '×' }: { rows: { id: string; label: React.ReactNode; v: number; color?: string }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <div className="card tight">
      {rows.length === 0 && <div className="empty small">Nothing yet — go skiing! ⛷️</div>}
      {rows.map((r) => (
        <div key={r.id} style={{ padding: '8px 2px' }}>
          <div className="between" style={{ marginBottom: 5, fontWeight: 700, fontSize: 14 }}>
            <span style={{ minWidth: 0 }}>{r.label}</span>
            <span className="num muted">
              {r.v}
              {unit}
            </span>
          </div>
          <div className="bar">
            <i style={{ width: `${(r.v / max) * 100}%`, background: r.color }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function MyStats({ openDay }: { openDay: (d: string) => void }) {
  const days = useStore((s) => s.days);
  const stats = useMemo(() => lifetime(), [days]);
  const list = Object.values(days)
    .filter((d) => d.runs.length)
    .sort((a, b) => a.date.localeCompare(b.date));
  const skied = resort.pistes.filter((p) => stats.pisteCounts[p.id]).length;
  const runs = list.flatMap((d) => d.runs.map((r) => ({ ...r, date: d.date })));
  const longest = runs.slice().sort((a, b) => b.distance - a.distance)[0];
  const fastest = runs.slice().sort((a, b) => b.maxSpeed - a.maxSpeed)[0];
  const bigDay = list.slice().sort((a, b) => b.vertical - a.vertical)[0];
  const maxDayKm = Math.max(1, ...list.map((d) => d.skiDistance));

  if (!list.length)
    return (
      <div className="card empty mt2">
        <div className="big">📊</div>
        Your stats appear here after your first run. Start tracking on the Track tab, or try “Simulate a ski day” under Me.
      </div>
    );

  return (
    <>
      <div className="grid2 mt2">
        <Stat hero icon="⛷️" label="Total skied" value={fmtKm(stats.skiDistance)} unit="km" />
        <Stat hero icon="🚡" label="Total on lifts" value={fmtKm(stats.liftDistance)} unit="km" />
        <Stat icon="⚡" label="Top speed" value={Math.round(stats.maxSpeed * 3.6)} unit="km/h" />
        <Stat icon="📉" label="Vertical" value={Math.round(stats.vertical).toLocaleString()} unit="m" />
        <Stat icon="🔁" label="Runs" value={stats.runs} />
        <Stat icon="⏱️" label="Time skiing" value={fmtDuration(stats.skiTime).replace(/ \d+s$/, '')} />
      </div>

      <Section title="Piste collection">
        <div className="card flex" style={{ gap: 16 }}>
          <Ring value={skied} total={resort.pistes.length} />
          <div>
            <div style={{ fontWeight: 800, fontSize: 17 }}>{skied === resort.pistes.length ? 'Zettersfeld complete! 🏆' : `${resort.pistes.length - skied} pistes to go`}</div>
            <div className="muted small" style={{ marginTop: 4 }}>
              {resort.pistes
                .filter((p) => !stats.pisteCounts[p.id])
                .slice(0, 4)
                .map((p) => p.name)
                .join(', ')}
              {resort.pistes.length - skied > 4 ? '…' : ''}
            </div>
          </div>
        </div>
      </Section>

      <Section title="Your days">
        <div className="card tight" style={{ display: 'flex', gap: 8, alignItems: 'flex-end', height: 150, padding: '14px 12px 10px' }}>
          {list.map((d) => (
            <button key={d.date} onClick={() => openDay(d.date)} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, height: '100%', justifyContent: 'flex-end', maxWidth: 60 }}>
              <span className="num small" style={{ fontWeight: 800 }}>
                {fmtKm(d.skiDistance)}
              </span>
              <i style={{ width: '100%', height: `${(d.skiDistance / maxDayKm) * 70}%`, minHeight: 4, borderRadius: 8, background: 'linear-gradient(180deg, var(--ice-2), var(--ice))' }} />
              <span className="muted small">{new Date(d.date).toLocaleDateString([], { weekday: 'short' })}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Most skied pistes">
        <Bars
          rows={Object.entries(stats.pisteCounts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([id, v]) => ({ id, label: <PisteName id={id} />, v, color: difficultyColor[pisteById.get(id)?.difficulty ?? 'blue'] }))}
        />
      </Section>

      <Section title="Lifts ridden">
        <Bars rows={Object.entries(stats.liftCounts).sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ id, label: `🚡 ${liftById.get(id)?.name ?? 'Other lift'}`, v, color: '#FFC857' }))} />
      </Section>

      <Section title="Personal records">
        <div className="card tight">
          {fastest && <Record icon="⚡" label="Fastest run" value={`${Math.round(fastest.maxSpeed * 3.6)} km/h`} sub={fastest.primary ? pisteById.get(fastest.primary)?.name : undefined} />}
          {longest && <Record icon="📏" label="Longest run" value={`${fmtKm(longest.distance)} km`} sub={longest.primary ? pisteById.get(longest.primary)?.name : undefined} />}
          {bigDay && <Record icon="🏔️" label="Biggest day" value={`${Math.round(bigDay.vertical).toLocaleString()} m ↓`} sub={new Date(bigDay.date).toLocaleDateString([], { weekday: 'long' })} />}
          {Object.entries(stats.bestByPiste)
            .sort((a, b) => b[1].speed - a[1].speed)
            .slice(0, 5)
            .map(([id, b]) => (
              <Record key={id} icon="🏁" label={<PisteName id={id} />} value={`${Math.round(b.speed * 3.6)} km/h`} />
            ))}
        </div>
      </Section>
    </>
  );
}

function Record({ icon, label, value, sub }: { icon: string; label: React.ReactNode; value: string; sub?: string }) {
  return (
    <div className="list-item">
      <div style={{ fontSize: 22, width: 30, textAlign: 'center' }}>{icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700 }}>{label}</div>
        {sub && <div className="muted small">{sub}</div>}
      </div>
      <div className="num" style={{ fontWeight: 800 }}>
        {value}
      </div>
    </div>
  );
}

function GroupStats() {
  const stats = useStore((s) => s.stats);
  const me = useStore((s) => s.me)!;
  const active = stats.filter((s) => s.runs > 0);
  const sum = (f: (s: MemberStats) => number) => active.reduce((a, s) => a + f(s), 0);
  const total = sum((s) => s.skiDistance);
  const best = (f: (s: MemberStats) => number) => active.slice().sort((a, b) => f(b) - f(a))[0];
  const pisteTotals: Record<string, number> = {};
  const pisteSkiers: Record<string, number> = {};
  for (const s of active)
    for (const [id, n] of Object.entries(s.pisteCounts)) {
      pisteTotals[id] = (pisteTotals[id] ?? 0) + n;
      pisteSkiers[id] = (pisteSkiers[id] ?? 0) + 1;
    }
  const fav = Object.entries(pisteTotals).sort((a, b) => b[1] - a[1])[0];
  const avgTop = active.length ? sum((s) => s.maxSpeed) / active.length : 0;
  const myTop = stats.find((s) => s.uid === me.uid)?.maxSpeed ?? 0;
  const fastestPerson = best((s) => s.maxSpeed);
  const verticalPerson = best((s) => s.vertical);
  const lapPerson = best((s) => s.runs);
  const liftPerson = best((s) => s.liftDistance);

  // Lienz → Amsterdam is about 1,050 km by road
  const home = (total / 1000 / 1050) * 100;

  return (
    <>
      <div className="card mt2" style={{ textAlign: 'center', padding: '22px 16px', background: 'linear-gradient(160deg, rgba(124,196,255,.22), rgba(15,31,69,.85))' }}>
        <div className="eyebrow">Together we skied</div>
        <div className="num" style={{ fontSize: 52, fontWeight: 800, letterSpacing: '-0.05em', lineHeight: 1.1 }}>
          {fmtKm(total)}
          <span style={{ fontSize: 20, color: 'var(--muted)' }}> km</span>
        </div>
        <div className="muted">
          {home >= 100 ? `That’s further than driving home from Lienz! 🚗` : `${home.toFixed(0)}% of the drive from Lienz to Amsterdam 🚗`}
        </div>
        <div className="grid3 mt2">
          <Stat label="Skiers" value={active.length} />
          <Stat label="Runs" value={sum((s) => s.runs).toLocaleString()} />
          <Stat label="Vertical" value={`${(sum((s) => s.vertical) / 1000).toFixed(0)}k`} unit="m" />
        </div>
      </div>

      <Section title="Hall of fame">
        <div className="card tight">
          {fastestPerson && <Fame icon="⚡" title="Speed king/queen" s={fastestPerson} value={`${Math.round(fastestPerson.maxSpeed * 3.6)} km/h`} me={me.uid} />}
          {verticalPerson && <Fame icon="🏔️" title="Vertical monster" s={verticalPerson} value={`${Math.round(verticalPerson.vertical).toLocaleString()} m`} me={me.uid} />}
          {lapPerson && <Fame icon="🔁" title="Lap machine" s={lapPerson} value={`${lapPerson.runs} runs`} me={me.uid} />}
          {liftPerson && <Fame icon="🚡" title="Lift lover" s={liftPerson} value={`${fmtKm(liftPerson.liftDistance)} km`} me={me.uid} />}
        </div>
      </Section>

      <Section title="Fun facts">
        <div className="grid2">
          <Stat icon="🎯" label="Avg top speed" value={Math.round(avgTop * 3.6)} unit="km/h" />
          <Stat icon="🙋" label="You vs avg" value={`${myTop >= avgTop ? '+' : ''}${Math.round((myTop - avgTop) * 3.6)}`} unit="km/h" />
          <Stat icon="❤️" label="Group favourite" value={<span style={{ fontSize: 16 }}>{fav ? pisteById.get(fav[0])?.name : '–'}</span>} />
          <Stat icon="🚠" label="Lift km" value={fmtKm(sum((s) => s.liftDistance))} unit="km" />
        </div>
      </Section>

      <Section title="Most popular pistes">
        <Bars
          rows={Object.entries(pisteTotals)
            .sort((a, b) => b[1] - a[1])
            .map(([id, v]) => ({ id, label: <PisteName id={id} />, v, color: difficultyColor[pisteById.get(id)?.difficulty ?? 'blue'] }))}
          unit=" runs"
        />
        <div className="muted small" style={{ margin: '8px 4px' }}>
          Least explored: {resort.pistes
            .slice()
            .sort((a, b) => (pisteSkiers[a.id] ?? 0) - (pisteSkiers[b.id] ?? 0))
            .slice(0, 2)
            .map((p) => `${p.name} (${pisteSkiers[p.id] ?? 0} skiers)`)
            .join(', ')}
        </div>
      </Section>
    </>
  );
}

function Fame({ icon, title, s, value, me }: { icon: string; title: string; s: MemberStats; value: string; me: string }) {
  return (
    <div className="list-item">
      <div style={{ fontSize: 24, width: 32, textAlign: 'center' }}>{icon}</div>
      <Avatar name={s.name} color={s.color} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="muted small">{title}</div>
        <div style={{ fontWeight: 800 }}>{s.uid === me ? 'You! 🎉' : s.name}</div>
      </div>
      <div className="num" style={{ fontWeight: 800 }}>
        {value}
      </div>
    </div>
  );
}
