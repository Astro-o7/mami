import { useEffect, useMemo, useState } from 'react';
import { t } from '../lib/i18n';
import { MeetupForm } from '../components/MeetupForm';
import { Icon, type IconName } from '../components/icons';
import { Avatar, EmptyState, Rank, Section } from '../components/ui';
import { difficultyColor, difficultyName, resort } from '../data/resort';
import type { Meetup, MemberStats } from '../lib/backend/types';
import { fmtKm, fmtRace, fmtTime } from '../lib/geo';
import { rsvp } from '../lib/services';
import { ls } from '../lib/safeStorage';
import { hutName, liftBuddies, TREATS } from '../lib/fun';
import { armGhost } from '../lib/ghost';
import { BingoCard, BingoStandings, PhotoWall, VoteCard } from '../components/Games';
import { dateKey, useStore } from '../lib/store';

type Today = NonNullable<MemberStats['today']>;
interface MetricDef {
  id: string;
  title: [string, string];
  icon: IconName;
  all: (s: MemberStats) => number;
  today?: (t: Today) => number;
  fmt: (v: number) => [string, string];
}
const METRICS: MetricDef[] = [
  { id: 'speed', title: ['Fastest', 'Snelste'], icon: 'bolt', all: (s) => s.maxSpeed, today: (t) => t.maxSpeed, fmt: (v) => [`${Math.round(v * 3.6)}`, 'km/h'] },
  { id: 'distance', title: ['Most km', 'Meeste km'], icon: 'ski', all: (s) => s.skiDistance, today: (t) => t.skiDistance, fmt: (v) => [fmtKm(v), 'km'] },
  { id: 'vertical', title: ['Most vertical', 'Meeste hoogtemeters'], icon: 'descent', all: (s) => s.vertical, today: (t) => t.vertical, fmt: (v) => [Math.round(v).toLocaleString(), 'm'] },
  { id: 'runs', title: ['Most runs', 'Meeste afdalingen'], icon: 'repeat', all: (s) => s.runs, today: (t) => t.runs, fmt: (v) => [String(v), ''] },
  { id: 'lifts', title: ['Most lift rides', 'Meeste liftritten'], icon: 'lift', all: (s) => Object.values(s.liftCounts).reduce((a, b) => a + b, 0), today: (t) => t.lifts ?? 0, fmt: (v) => [String(v), ''] },
  { id: 'avg', title: ['Best average speed', 'Hoogste gemiddelde'], icon: 'gauge', all: (s) => (s.skiTime ? s.skiDistance / (s.skiTime / 1000) : 0), today: (t) => t.avgSpeed ?? 0, fmt: (v) => [`${Math.round(v * 3.6)}`, 'km/h'] },
  { id: 'air', title: ['Longest airtime', 'Langste airtime'], icon: 'sparkle', all: (s) => s.air?.best ?? 0, today: (t) => t.air?.best ?? 0, fmt: (v) => [(v / 1000).toFixed(2), 's'] },
  { id: 'day', title: ['Biggest day', 'Grootste dag'], icon: 'calendar', all: (s) => s.bestDay ?? 0, fmt: (v) => [fmtKm(v), 'km'] }
];

type Tab = 'together' | 'ranks' | 'bingo';

export function Group({ onShowMap }: { onShowMap: () => void }) {
  const me = useStore((s) => s.me)!;
  const stats = useStore((s) => s.stats);
  const meetups = useStore((s) => s.meetups);
  const photos = useStore((s) => s.photos);
  const backend = useStore((s) => s.backend)!;
  const [tab, setTabRaw] = useState<Tab>(() => (ls.get('mami.crewTab') as Tab) || 'together');
  const setTab = (x: Tab) => (ls.set('mami.crewTab', x), setTabRaw(x));
  const [scope, setScope] = useState<'today' | 'all'>('today');
  const [allMetrics, setAllMetrics] = useState(false);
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
  const isToday = (s: MemberStats) => s.today?.date === todayKey;
  const value = (s: MemberStats, m: MetricDef) => (scope === 'all' ? m.all(s) : isToday(s) && m.today ? m.today(s.today!) : 0);
  const metrics = METRICS.filter((m) => scope === 'all' || m.today);
  const name = (uid: string) => (uid === me.uid ? t('You', 'Jij') : stats.find((s) => s.uid === uid)?.name.split(' ')[0] ?? '?');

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

  const buddies = useMemo(() => {
    const since = scope === 'today' ? new Date().setHours(0, 0, 0, 0) : 0;
    return [...liftBuddies(stats, since).entries()].sort((a, b) => b[1] - a[1]);
  }, [stats, scope]);
  const myBuddies = buddies.filter(([k]) => k.split('|').includes(me.uid)).slice(0, 3);

  const hutTotals = new Map<string, number>();
  for (const s of stats) for (const [id, n] of Object.entries(s.huts ?? {})) hutTotals.set(id, (hutTotals.get(id) ?? 0) + n);
  const favHut = [...hutTotals.entries()].sort((a, b) => b[1] - a[1])[0];
  const treatsOf = (s: MemberStats) => (scope === 'all' ? s.treats ?? {} : isToday(s) ? s.today!.treats ?? {} : {});

  const segBtn = { padding: '5px 10px', fontSize: 12 };
  const scopeToggle = (
    <div className="seg" style={{ padding: 2 }}>
      <button className={scope === 'today' ? 'on' : ''} onClick={() => setScope('today')} style={segBtn}>
        {t('Today', 'Vandaag')}
      </button>
      <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')} style={segBtn}>
        {t('Trip', 'Reis')}
      </button>
    </div>
  );

  return (
    <div className="screen">
      <div className="topbar">
        <div>
          <div className="eyebrow">{t('Snow happy together', 'Snow happy together')}</div>
          <h1>Crew</h1>
        </div>
        <button className="btn sm primary" onClick={() => setForm(true)}>
          <Icon name="plus" size={16} /> {t('Meetup', 'Afspraak')}
        </button>
      </div>

      <div className="seg" style={{ marginBottom: 6 }}>
        {(
          [
            ['together', t('Together', 'Samen')],
            ['ranks', t('Rankings', 'Ranglijst')],
            ['bingo', 'Bingo']
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'together' && (
        <>
          <Section title={t('Meetups', 'Afspraken')}>
            {upcoming.length === 0 && (
              <div className="card">
                <EmptyState icon="pin">{t('No meetups planned. Pick a spot and a time, and everyone gets a notification.', 'Nog geen afspraken. Kies een plek en tijd, en iedereen krijgt een melding.')}</EmptyState>
              </div>
            )}
            {upcoming.map((m) => (
              <MeetupCard key={m.id} m={m} me={me.uid} total={stats.length} onMap={onShowMap} onDelete={m.by === me.uid ? () => backend.deleteMeetup(m.id) : undefined} />
            ))}
          </Section>

          <Section title={t('Tonight’s vote', 'Stemming van vanavond')}>
            <VoteCard date={todayKey} />
          </Section>

          <Section title={t('Photo wall', 'Fotomuur')} action={<span className="muted small">{photos.length}</span>}>
            <PhotoWall photos={photos} />
          </Section>
        </>
      )}

      {tab === 'ranks' && (
        <>
          <Section title={t('Podium', 'Podium')} action={scopeToggle}>
            <div className="card tight">
              {(allMetrics ? metrics : metrics.slice(0, 4)).map((m) => {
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
                      <div className="muted small">{t(...m.title)}</div>
                      <div style={{ fontWeight: 700 }}>{leader ? (leader.uid === me.uid ? t('You', 'Jij') : leader.name) : t('Nobody yet', 'Nog niemand')}</div>
                      {myRank > 0 && (
                        <div className="muted small">
                          {t('You', 'Jij')}: #{myRank + 1} · {m.fmt(value(ranked[myRank], m)).join(' ')}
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
              <button className="btn sm ghost block" onClick={() => setAllMetrics((x) => !x)}>
                {allMetrics ? t('Fewer', 'Minder') : t(`All ${metrics.length} categories`, `Alle ${metrics.length} categorieën`)}
              </button>
            </div>
          </Section>

          <Section
            title={t('Fastest per slope', 'Snelste per piste')}
            action={
              <div className="seg" style={{ padding: 2 }}>
                <button className={slopeBy === 'time' ? 'on' : ''} onClick={() => setSlopeBy('time')} style={{ padding: '5px 10px', fontSize: 12 }}>
                  {t('Time', 'Tijd')}
                </button>
                <button className={slopeBy === 'speed' ? 'on' : ''} onClick={() => setSlopeBy('speed')} style={{ padding: '5px 10px', fontSize: 12 }}>
                  {t('Top speed', 'Topsnelheid')}
                </button>
              </div>
            }
          >
            <div className="card tight" style={{ paddingTop: 12 }}>
              <div className="chips" style={{ padding: '2px 0 8px', flexWrap: 'wrap' }}>
                {resort.pistes.map((p) => (
                  <button key={p.id} className={`piste-badge ${p.difficulty} ${piste === p.id ? 'on' : ''}`} style={{ background: difficultyColor[p.difficulty], opacity: piste === p.id ? 1 : 0.55 }} onClick={() => setPiste(p.id)} aria-label={`${difficultyName[p.difficulty]} ${p.label}`}>
                    {p.label}
                  </button>
                ))}
              </div>
              {slope.length === 0 && <div className="empty small">{slopeBy === 'time' ? t('No full top-to-bottom runs on this piste yet.', 'Nog geen volledige afdaling op deze piste.') : t('Nobody has been clocked on this piste yet.', 'Nog niemand gemeten op deze piste.')}</div>}
              {slope.slice(0, 5).map(({ s, v, t: at }, i) => (
                <div key={s.uid} className={`list-item ${s.uid === me.uid ? 'me-row' : ''}`}>
                  <Rank i={i} />
                  <Avatar name={s.name} color={s.color} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{s.uid === me.uid ? t('You', 'Jij') : s.name}</div>
                    <div className="muted small">{new Date(at).toLocaleDateString([], { weekday: 'short' })} {fmtTime(at)}</div>
                  </div>
                  {slopeBy === 'time' && (
                    <button className="chip" style={{ padding: '4px 9px' }} onClick={() => armGhost({ piste, uid: s.uid, name: s.uid === me.uid ? t('your best', 'je eigen record') : s.name.split(' ')[0], ms: v })} aria-label={t('Ghost race', 'Ghost race')}>
                      <Icon name="ghost" size={14} /> {t('Race', 'Race')}
                    </button>
                  )}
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
              {slopeBy === 'time' && slope.length > 0 && <div className="muted small" style={{ padding: '4px 4px 8px' }}>{t('Race: ski against that time, with voice updates on the way down.', 'Race: skie tegen die tijd, met gesproken updates onderweg.')}</div>}
            </div>
          </Section>

          <Section title={t('Lift buddies', 'Liftmaatjes')} action={scopeToggle}>
            <div className="card tight">
              {myBuddies.length === 0 && <div className="empty small">{t('Ride a chair with someone and they show up here.', 'Neem een stoeltje samen met iemand en die verschijnt hier.')}</div>}
              {myBuddies.map(([k, n], i) => {
                const other = k.split('|').find((u) => u !== me.uid)!;
                const st = stats.find((s) => s.uid === other);
                return (
                  <div key={k} className="list-item">
                    <Rank i={i} />
                    {st && <Avatar name={st.name} color={st.color} />}
                    <div style={{ flex: 1, fontWeight: 600 }}>{name(other)}</div>
                    <span className="value-cell">
                      {n}
                      <small>{t('rides', 'ritten')}</small>
                    </span>
                  </div>
                );
              })}
              {buddies[0] && (
                <div className="list-item muted small">
                  <Icon name="heart" size={16} style={{ color: 'var(--bad)' }} />
                  <div style={{ flex: 1 }}>
                    {t('Most inseparable', 'Onafscheidelijk')}: <b style={{ color: 'var(--text)' }}>{buddies[0][0].split('|').map(name).join(' & ')}</b>
                  </div>
                  <span>
                    {buddies[0][1]} {t('rides', 'ritten')}
                  </span>
                </div>
              )}
            </div>
          </Section>

          <Section title={t('Hut life', 'Hüttenleven')} action={scopeToggle}>
            <div className="card tight">
              {TREATS.map((x) => {
                const ranked = stats.filter((s) => (treatsOf(s)[x.id] ?? 0) > 0).sort((a, b) => treatsOf(b)[x.id] - treatsOf(a)[x.id]);
                const total = ranked.reduce((a, s) => a + treatsOf(s)[x.id], 0);
                return (
                  <div key={x.id} className="list-item">
                    <span style={{ fontSize: 22, width: 36, textAlign: 'center' }}>{x.emoji}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="muted small">{t(...x.name)}</div>
                      <div style={{ fontWeight: 700 }}>{ranked[0] ? `${name(ranked[0].uid)} · ${treatsOf(ranked[0])[x.id]}` : t('Nobody yet', 'Nog niemand')}</div>
                    </div>
                    <span className="value-cell">
                      {total}
                      <small>{t('crew', 'crew')}</small>
                    </span>
                  </div>
                );
              })}
              {favHut && (
                <div className="list-item muted small">
                  <Icon name="food" size={16} />
                  <div style={{ flex: 1 }}>
                    {t('Crew favourite', 'Favoriet van de crew')}: <b style={{ color: 'var(--text)' }}>{hutName(favHut[0])}</b>
                  </div>
                  <span>
                    {favHut[1]}× {t('lunch', 'lunch')}
                  </span>
                </div>
              )}
            </div>
          </Section>
        </>
      )}

      {tab === 'bingo' && (
        <>
          <Section title={t('Holiday bingo', 'Vakantiebingo')}>
            <BingoCard />
          </Section>
          <Section title={t('Crew standings', 'Stand in de crew')}>
            <BingoStandings stats={stats} meUid={me.uid} />
          </Section>
        </>
      )}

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
          <div className="eyebrow" style={sos ? { color: 'var(--bad)' } : undefined}>{sos ? t('Help needed', 'Hulp nodig') : `${t('Meetup', 'Afspraak')} · ${t('by', 'door')} ${m.by === me ? t('you', 'jou') : m.byName}`}</div>
          <div style={{ fontSize: 17, fontWeight: 700, marginTop: 4 }}>{sos ? `${m.byName} needs help` : m.title}</div>
          <div className="muted">
            {m.place} · {when}
          </div>
        </div>
        <div style={{ textAlign: 'center', flex: 'none' }}>
          <div className="num" style={{ fontSize: 30, fontWeight: 600, lineHeight: 1, color: mins <= 10 ? 'var(--warn)' : 'var(--accent)' }}>
            {mins <= 0 ? t('Now', 'Nu') : mins >= 12 * 60 ? <Icon name="calendar" size={24} /> : mins >= 60 ? `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}` : mins}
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
            {yes} {t('coming', 'komen')}{late ? ` · ${late} ${t('running late', 'later')}` : ''}
          </div>
          <div className="flex mt">
            {(['yes', 'late', 'no'] as const).map((r) => (
              <button key={r} className="btn sm" style={{ flex: 1, ...(mine === r ? { background: 'var(--accent)', color: 'var(--accent-ink)', border: 0 } : {}) }} onClick={() => rsvp(m.id, r)}>
                {r === 'yes' ? t('Coming', 'Ik kom') : r === 'late' ? t('Late', 'Later') : t('Can’t', 'Kan niet')}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="flex mt">
        <button className="btn sm ghost" onClick={onMap}>
          {t('Show on map', 'Toon op kaart')}
        </button>
        <div className="spacer" />
        {onDelete && (
          <button className="btn sm ghost" style={{ color: 'var(--bad)' }} onClick={onDelete}>
            {sos ? t('I’m OK now', 'Het gaat weer') : t('Cancel', 'Annuleer')}
          </button>
        )}
      </div>
    </div>
  );
}
