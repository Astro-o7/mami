import { useMemo } from 'react';
import { t, kmh, locale, runsWord } from '../lib/i18n';
import { Icon, type IconName } from '../components/icons';
import { Avatar, CountUp, Page, PisteName, Section, Stat } from '../components/ui';
import type { MemberStats } from '../lib/backend/types';
import { challengeFor } from '../lib/challenges';
import { fmtKm, fmtRace, fmtTime } from '../lib/geo';
import { dateKey, extraOn, speedOn, store, useStore } from '../lib/store';
import { liftBuddies } from '../lib/fun';
import { PhotoWall, VoteCard } from '../components/Games';

type Today = NonNullable<MemberStats['today']>;
interface Award {
  icon: IconName;
  title: [string, string];
  pick: (t: Today) => number | undefined;
  lowest?: boolean;
  /** hidden for people who switched speed off */
  speed?: boolean;
  fmt: (v: number) => string;
}

// Crew awards for the day; each goes to whoever leads that category.
export const AWARDS: Award[] = [
  { icon: 'bolt', title: ['Speed of the day', 'Snelste van de dag'], pick: (t) => t.maxSpeed, speed: true, fmt: (v) => `${Math.round(v * 3.6)} ${kmh()}` },
  { icon: 'ski', title: ['Most kilometres', 'Meeste kilometers'], pick: (t) => t.skiDistance, fmt: (v) => `${fmtKm(v)} km` },
  { icon: 'repeat', title: ['Lap machine', 'Rondjesmachine'], pick: (d) => d.runs, fmt: (v) => `${v} ${runsWord(v)}` },
  { icon: 'sunrise', title: ['First up', 'Eerste in de lift'], pick: (t) => t.firstLift, lowest: true, fmt: (v) => fmtTime(v) },
  { icon: 'sunset', title: ['Last down', 'Laatste beneden'], pick: (t) => t.lastRun, fmt: (v) => fmtTime(v) },
  { icon: 'kids', title: ['Pannenkoeken champion', 'Pannenkoekenkampioen'], pick: (d) => d.liftCounts?.['bidner'] || undefined, fmt: (v) => `${v} ${t('rides', 'ritten')}` }
];

/** End-of-day summary: your day, the daily challenge and the crew awards. */
export function Recap({ date, onBack, openDay }: { date: string; onBack: () => void; openDay: (d: string) => void }) {
  const vote = useStore((s) => extraOn(s, 'vote'));
  const showPhotos = useStore((s) => extraOn(s, 'photos'));
  const day = useStore((s) => s.days[date]);
  const stats = useStore((s) => s.stats);
  const me = useStore((s) => s.me)!;
  const fast = useStore(speedOn);
  const challenge = challengeFor(date);
  const cp = challenge.progress(day);

  const fastest = day?.runs.slice().sort((a, b) => b.maxSpeed - a.maxSpeed)[0];
  const bestTime = Object.entries(day?.bestTimeByPiste ?? {}).filter(([k]) => !k.startsWith('seg:')).sort((a, b) => a[1].ms - b[1].ms)[0];

  const awards = useMemo(() => {
    const today = stats.filter((s) => s.today?.date === date);
    return AWARDS.filter((a) => fast || !a.speed).map((a) => {
      const ranked = today
        .map((s) => ({ s, v: a.pick(s.today!) }))
        .filter((x): x is { s: MemberStats; v: number } => x.v != null && x.v > 0)
        .sort((x, y) => (a.lowest ? x.v - y.v : y.v - x.v));
      return { a, winner: ranked[0] };
    }).filter((x) => x.winner);
  }, [stats, date, fast]);
  const doneCount = stats.filter((s) => s.today?.date === date && s.today.challengeDone).length;
  const photos = useStore((s) => s.photos).filter((p) => dateKey(p.t) === date);
  const duo = useMemo(() => {
    const start = new Date(`${date}T00:00:00`).getTime();
    const top = [...liftBuddies(stats, start).entries()].sort((a, b) => b[1] - a[1])[0];
    return top && { names: top[0].split('|').map((u) => (u === me.uid ? t('You', 'Jij') : stats.find((s) => s.uid === u)?.name.split(' ')[0] ?? '?')), n: top[1] };
  }, [stats, date]);

  return (
    <Page title={`${t('Recap', 'Dagoverzicht')} · ${new Date(date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' })}`} onBack={onBack}>
      {day ? (
        <>
          <div className="card" style={{ textAlign: 'center', padding: '20px 16px' }}>
            <div className="eyebrow">{t('You skied', 'Je skiede')}</div>
            <div className="num" style={{ fontSize: 60, fontWeight: 600, lineHeight: 1.05, marginTop: 6 }}>
              <CountUp value={day.skiDistance} format={(v) => fmtKm(v)} />
              <span style={{ fontSize: 18, color: 'var(--muted)', fontFamily: 'var(--font-ui)', fontWeight: 600 }}> km</span>
            </div>
            <div className="grid3 statgrid mt2">
              {fast ? (
                <Stat label={t('Top speed', 'Topsnelheid')} value={Math.round(day.maxSpeed * 3.6)} unit={kmh()} />
              ) : (
                <Stat label={t('Lift rides', 'Liftritten')} value={day.lifts.length} />
              )}
              <Stat label={t('Vertical', 'Hoogtemeters')} value={Math.round(day.vertical).toLocaleString(locale())} unit="m" />
              <Stat label={t('Runs', 'Afdalingen')} value={day.runs.length} />
            </div>
          </div>

          {fast && (fastest || bestTime) && (
            <div className="card tight mt">
              {fastest?.primary && (
                <div className="list-item">
                  <div className="ico-tile">
                    <Icon name="bolt" size={18} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="muted small">{t('Fastest run', 'Snelste afdaling')}</div>
                    <PisteName id={fastest.primary} size="sm" />
                  </div>
                  <span className="value-cell">
                    {Math.round(fastest.maxSpeed * 3.6)}
                    <small>{kmh()}</small>
                  </span>
                </div>
              )}
              {bestTime && (
                <div className="list-item">
                  <div className="ico-tile">
                    <Icon name="timer" size={18} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="muted small">{t('Best race time', 'Beste racetijd')}</div>
                    <PisteName id={bestTime[0]} size="sm" />
                  </div>
                  <span className="value-cell">{fmtRace(bestTime[1].ms)}</span>
                </div>
              )}
            </div>
          )}
        </>
      ) : (
        <div className="card empty">{t('No runs recorded on this day.', 'Geen afdalingen op deze dag.')}</div>
      )}

      <Section title={t('Daily challenge', 'Dagelijkse uitdaging')}>
        <div className="card flex" style={{ gap: 12 }}>
          <div className="ico-tile" style={cp.p >= 1 ? { color: 'var(--gold)', background: 'rgba(245,200,106,.14)' } : undefined}>
            <Icon name={cp.p >= 1 ? 'check' : challenge.icon} size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700 }}>{challenge.title}</div>
            <div className="muted small">
              {challenge.desc} · {cp.p >= 1 ? t('done', 'gehaald') : cp.label}
            </div>
          </div>
          <span className="muted small">{doneCount} {t('in the crew', 'in de crew')}</span>
        </div>
      </Section>

      {awards.length > 0 && (
        <Section title={t('Crew awards', 'Crew-awards')}>
          <div className="card tight">
            {awards.map(({ a, winner }) => (
              <div key={a.icon} className={`list-item ${winner.s.uid === me.uid ? 'me-row' : ''}`}>
                <div className="ico-tile" style={{ color: 'var(--gold)', background: 'rgba(245,200,106,.12)' }}>
                  <Icon name={a.icon} size={18} />
                </div>
                <Avatar uid={winner.s.uid} name={winner.s.name} color={winner.s.color} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="muted small">{t(...a.title)}</div>
                  <div style={{ fontWeight: 700 }}>{winner.s.uid === me.uid ? t('You', 'Jij') : winner.s.name}</div>
                </div>
                <span className="value-cell" style={{ fontSize: 16 }}>
                  {a.fmt(winner.v)}
                </span>
              </div>
            ))}
          </div>
        </Section>
      )}

      {duo && (
        <Section title={t('Lift buddies of the day', 'Liftmaatjes van de dag')}>
          <div className="card flex" style={{ gap: 12 }}>
            <div className="ico-tile" style={{ color: 'var(--bad)' }}>
              <Icon name="heart" size={18} />
            </div>
            <b style={{ flex: 1 }}>{duo.names.join(' & ')}</b>
            <span className="value-cell">
              {duo.n}
              <small>{t('rides', 'ritten')}</small>
            </span>
          </div>
        </Section>
      )}

      {vote && (
        <Section title={t('Vote', 'Stemmen')}>
          <VoteCard date={date} />
        </Section>
      )}
      {showPhotos && (
        <Section title={t('Photos of the day', 'Foto’s van de dag')}>
          <PhotoWall photos={photos} />
        </Section>
      )}

      {day && (
        <button className="btn block mt2" onClick={() => store.set({ overlay: { kind: 'replay', date } })}>
          <Icon name="play" size={18} /> {t('Replay the day in 3D', 'Bekijk de dag terug in 3D')}
        </button>
      )}
      {day && (
        <button className="btn block mt2" onClick={() => openDay(date)}>
          <Icon name="chart" size={18} /> {t('Speed graph and map', 'Snelheidsgrafiek en kaart')}
        </button>
      )}
    </Page>
  );
}
