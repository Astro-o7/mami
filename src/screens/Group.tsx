import { useEffect, useMemo, useState } from 'react';
import { Panel, Seg, Words } from '../components/motion';
import { t, kmh, locale } from '../lib/i18n';
import { MeetupForm } from '../components/MeetupForm';
import { Icon, type IconName } from '../components/icons';
import { Avatar, EmptyState, Rank, Section } from '../components/ui';
import { difficultyColor, difficultyName, resort } from '../data/resort';
import type { Meetup, MemberStats, Rsvp } from '../lib/backend/types';
import { fmtKm, fmtRace, fmtTime, haversine } from '../lib/geo';
import { AT_SPOT_M, etaMinutes } from '../lib/meetup';
import { rsvp } from '../lib/services';
import { ls } from '../lib/safeStorage';
import { liftBuddies } from '../lib/fun';
import { BingoCard, BingoStandings, PhotoWall, VoteCard } from '../components/Games';
import { dateKey, speedOn, useStore } from '../lib/store';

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
  { id: 'speed', title: ['Fastest', 'Snelste'], icon: 'bolt', all: (s) => s.maxSpeed, today: (t) => t.maxSpeed, fmt: (v) => [`${Math.round(v * 3.6)}`, kmh()] },
  { id: 'distance', title: ['Most km', 'Meeste km'], icon: 'ski', all: (s) => s.skiDistance, today: (t) => t.skiDistance, fmt: (v) => [fmtKm(v), 'km'] },
  { id: 'vertical', title: ['Most vertical', 'Meeste hoogtemeters'], icon: 'descent', all: (s) => s.vertical, today: (t) => t.vertical, fmt: (v) => [Math.round(v).toLocaleString(), 'm'] },
  { id: 'runs', title: ['Most runs', 'Meeste afdalingen'], icon: 'repeat', all: (s) => s.runs, today: (t) => t.runs, fmt: (v) => [String(v), ''] },
  { id: 'lifts', title: ['Most lift rides', 'Meeste liftritten'], icon: 'lift', all: (s) => Object.values(s.liftCounts).reduce((a, b) => a + b, 0), today: (t) => t.lifts ?? 0, fmt: (v) => [String(v), ''] },
  { id: 'avg', title: ['Best average speed', 'Hoogste gemiddelde'], icon: 'gauge', all: (s) => (s.skiTime ? s.skiDistance / (s.skiTime / 1000) : 0), today: (t) => t.avgSpeed ?? 0, fmt: (v) => [`${Math.round(v * 3.6)}`, kmh()] },
  { id: 'air', title: ['Longest airtime', 'Langste airtime'], icon: 'sparkle', all: (s) => s.air?.best ?? 0, today: (t) => t.air?.best ?? 0, fmt: (v) => [(v / 1000).toFixed(2), 's'] },
  { id: 'day', title: ['Biggest day', 'Grootste dag'], icon: 'calendar', all: (s) => s.bestDay ?? 0, fmt: (v) => [fmtKm(v), 'km'] }
];

const SPEED_METRICS = new Set(['speed', 'avg', 'air']); // off for parents, like jumps

type Tab = 'together' | 'ranks' | 'bingo';
const TAB_ORDER: Tab[] = ['together', 'ranks', 'bingo'];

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
  const fast = useStore(speedOn);
  const metrics = METRICS.filter((m) => (scope === 'all' || m.today) && (fast || !SPEED_METRICS.has(m.id)));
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


  const segBtn = { padding: '5px 10px', fontSize: 12 };
  const scopeToggle = (
    <Seg style={{ padding: 2 }}>
      <button className={scope === 'today' ? 'on' : ''} onClick={() => setScope('today')} style={segBtn}>
        {t('Today', 'Vandaag')}
      </button>
      <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')} style={segBtn}>
        {t('Trip', 'Reis')}
      </button>
    </Seg>
  );

  return (
    <div className="screen">
      <div className="topbar">
        <div>
          <div className="muted small" style={{ fontWeight: 500 }}>
            Snow happy together · {stats.length} {t('in the crew', 'in de crew')}
          </div>
          <Words as="h1" text="Crew" />
        </div>
        <button className="btn sm primary" onClick={() => setForm(true)}>
          <Icon name="plus" size={16} /> {t('Meetup', 'Afspraak')}
        </button>
      </div>

      <Seg style={{ marginBottom: 6 }}>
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
      </Seg>

      <Panel id={tab} index={TAB_ORDER.indexOf(tab)}>
        {tab === 'together' && (
          <>
            <OnMountain onMap={onShowMap} />
            <Section title={t('Meetups', 'Afspraken')}>
              {upcoming.length === 0 && (
                <div className="card">
                  <EmptyState icon="pin">{t('No meetups planned. Pick a spot and a time, and everyone gets a notification.', 'Nog geen afspraken. Kies een plek en tijd, en iedereen krijgt een melding.')}</EmptyState>
                </div>
              )}
              {upcoming.map((m) => (
                <MeetupCard key={m.id} m={m} me={me.uid} people={stats} onMap={onShowMap} onDelete={m.by === me.uid ? () => backend.deleteMeetup(m.id) : undefined} />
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

            {fast && (
            <Section
              title={t('Fastest per slope', 'Snelste per piste')}
              action={
                <Seg style={{ padding: 2 }}>
                  <button className={slopeBy === 'time' ? 'on' : ''} onClick={() => setSlopeBy('time')} style={{ padding: '5px 10px', fontSize: 12 }}>
                    {t('Time', 'Tijd')}
                  </button>
                  <button className={slopeBy === 'speed' ? 'on' : ''} onClick={() => setSlopeBy('speed')} style={{ padding: '5px 10px', fontSize: 12 }}>
                    {t('Top speed', 'Topsnelheid')}
                  </button>
                </Seg>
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
                    <div className="value-cell">
                      {slopeBy === 'time' ? (
                        fmtRace(v)
                      ) : (
                        <>
                          {Math.round(v * 3.6)}
                          <small>{kmh()}</small>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </Section>
            )}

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
                        <small>{n === 1 ? t('ride', 'rit') : t('rides', 'ritten')}</small>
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
                      {buddies[0][1]} {buddies[0][1] === 1 ? t('ride', 'rit') : t('rides', 'ritten')}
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
      </Panel>

      {form && <MeetupForm onClose={() => setForm(false)} />}
    </div>
  );
}

/** Faces overlapping in a row, with "+N" for the rest. */
function Faces({ people, max = 6 }: { people: { uid: string; name: string; color: string }[]; max?: number }) {
  return (
    <span className="faces">
      {people.slice(0, max).map((p) => (
        <Avatar key={p.uid} name={p.name} color={p.color} />
      ))}
      {people.length > max && <span className="avatar more">+{people.length - max}</span>}
    </span>
  );
}

/** Who's out there right now, at a glance; tap for the map. */
function OnMountain({ onMap }: { onMap: () => void }) {
  const me = useStore((s) => s.me)!;
  const locations = useStore((s) => s.locations);
  const here = locations.filter((l) => l.uid !== me.uid && Date.now() - l.t < 30 * 60_000);
  if (!here.length) return null;
  const n = (a: string) => here.filter((l) => l.activity === a).length;
  return (
    <button className="card list-item" style={{ marginTop: 4, padding: '14px 16px' }} onClick={onMap}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <b style={{ display: 'block', fontSize: 16 }}>
          {here.length} {t('on the mountain', 'op de berg')}
        </b>
        <span className="muted small">
          {n('ski')} {t('skiing', 'skiën')} · {n('lift')} {t('on a lift', 'in de lift')} · {n('idle')} {t('on a break', 'pauze')}
        </span>
      </span>
      <Faces people={here} max={4} />
      <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
    </button>
  );
}

/** Close to meetup time: who's there already and who's still on the way (from live positions). */
function Arrivals({ m, me }: { m: Meetup; me: string }) {
  const locations = useStore((s) => s.locations);
  const live = useStore((s) => s.live);
  const going = Object.entries(m.rsvp).filter(([, r]) => r !== 'no').map(([uid]) => uid);
  const pos = (uid: string) => (uid === me && live ? { lat: live.lat, lng: live.lng, name: t('You', 'Jij') } : locations.find((l) => l.uid === uid));
  const rows = going
    .map((uid) => {
      const p = pos(uid);
      return p && { uid, name: uid === me ? t('You', 'Jij') : p.name.split(' ')[0], d: haversine(p.lat, p.lng, m.lat, m.lng) };
    })
    .filter((x): x is { uid: string; name: string; d: number } => !!x);
  if (!rows.length) return null;
  const there = rows.filter((r) => r.d <= AT_SPOT_M);
  const away = rows.filter((r) => r.d > AT_SPOT_M).sort((a, b) => b.d - a.d);
  return (
    <div className="arrivals">
      {there.length > 0 && (
        <div>
          <Icon name="check" size={14} style={{ color: 'var(--good)' }} /> {t('There', 'Er al')}: {there.map((r) => r.name).join(', ')}
        </div>
      )}
      {away.length > 0 && (
        <div>
          <Icon name="clock" size={14} style={{ color: 'var(--warn)' }} /> {t('On the way', 'Onderweg')}:{' '}
          {away.slice(0, 4).map((r, i) => (
            <span key={r.uid}>
              {i ? ', ' : ''}
              {r.name} <span className="muted">~{Math.max(1, etaMinutes(r.d))} min</span>
            </span>
          ))}
          {away.length > 4 ? ` +${away.length - 4}` : ''}
        </div>
      )}
    </div>
  );
}

function MeetupCard({ m, me, people, onMap, onDelete }: { m: Meetup; me: string; people: MemberStats[]; onMap: () => void; onDelete?: () => void }) {
  const mins = Math.round((m.at - Date.now()) / 60_000);
  const time = fmtTime(m.at);
  const today = new Date(m.at).toDateString() === new Date().toDateString();
  const when = today ? time : `${new Date(m.at).toLocaleDateString(locale(), { weekday: 'short' })} ${time}`;
  const who = (r: Rsvp) => Object.entries(m.rsvp).filter(([, v]) => v === r).map(([uid]) => people.find((p) => p.uid === uid) ?? { uid, name: uid === me ? t('You', 'Jij') : '?', color: '#94a3b8' });
  const coming = who('yes');
  const late = who('late').length;
  const mine = m.rsvp[me];
  const sos = m.kind === 'sos';
  const countdown = mins <= 0 ? t('Now', 'Nu') : !today ? when : mins >= 60 ? t(`in ${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}`, `over ${Math.floor(mins / 60)}u${String(mins % 60).padStart(2, '0')}`) : t(`in ${mins} min`, `over ${mins} min`);
  return (
    <div className="card meetup" style={sos ? { borderColor: 'var(--bad)' } : undefined}>
      <div className="between">
        <span className={`pill ${sos ? 'bad' : mins <= 10 ? 'warn' : ''}`}>
          <Icon name={sos ? 'alert' : 'clock'} size={14} /> {sos ? t('Help needed', 'Hulp nodig') : countdown}
        </span>
        <span className="muted small">{m.by === me ? t('by you', 'door jou') : `${t('by', 'door')} ${m.byName}`}</span>
      </div>
      <div style={{ fontSize: 18, fontWeight: 700, marginTop: 10 }}>{sos ? t(`${m.byName} needs help`, `${m.byName} heeft hulp nodig`) : m.title}</div>
      <div className="muted">
        {m.place} · {when}
      </div>
      {m.note && <div style={{ marginTop: 8 }}>{m.note}</div>}
      {!sos && mins <= 25 && mins > -30 && <Arrivals m={m} me={me} />}
      {!sos && (
        <>
          <div className="flex" style={{ gap: 10, marginTop: 12 }}>
            {coming.length > 0 && <Faces people={coming} max={5} />}
            <span className="muted small">
              {coming.length ? `${coming.length} ${t('coming', 'komen')}` : t('Nobody has answered yet', 'Nog niemand heeft gereageerd')}
              {late ? ` · ${late} ${t('late', 'later')}` : ''}
            </span>
          </div>
          <Seg style={{ marginTop: 12 }}>
            {(['yes', 'late', 'no'] as const).map((r) => (
              <button key={r} className={mine === r ? 'on' : ''} onClick={() => rsvp(m.id, r)} aria-pressed={mine === r}>
                {r === 'yes' ? t('Coming', 'Ik kom') : r === 'late' ? t('Late', 'Later') : t('Can’t', 'Kan niet')}
              </button>
            ))}
          </Seg>
        </>
      )}
      <div className="flex" style={{ marginTop: 8 }}>
        <button className="btn sm ghost" onClick={onMap} style={{ paddingLeft: 0 }}>
          <Icon name="map" size={15} /> {t('Show on map', 'Toon op kaart')}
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
