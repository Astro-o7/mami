import { locale, t, kmh } from '../lib/i18n';
import { Avatar, Page, PisteName } from '../components/ui';
import { compareRows, headToHeadTimes, score, sharedRides, type CompareRow } from '../lib/compare';
import { fmtKm, fmtRace } from '../lib/geo';
import { lifetime } from '../lib/services';
import { speedOn, useStore } from '../lib/store';
import { DuelWith } from '../components/Duels';

const fmt = (r: CompareRow, v: number) => {
  if (!v) return '–'; // no data is not the same as zero
  switch (r.id) {
    case 'km':
    case 'run':
    case 'day':
      return `${fmtKm(v)} km`;
    case 'vert':
      return `${Math.round(v).toLocaleString(locale())} m`;
    case 'speed':
      return `${Math.round(v * 3.6)} ${kmh()}`;
    case 'air':
      return `${(v / 1000).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s`;
    default:
      return String(v);
  }
};

/** You against one crew member: every category side by side, and the pistes you both raced. */
export function Compare({ uid, onBack }: { uid: string; onBack: () => void }) {
  const me = useStore((s) => s.me)!;
  const stats = useStore((s) => s.stats);
  useStore((s) => s.days); // your own numbers follow your days
  const fast = useStore(speedOn);
  const them = stats.find((s) => s.uid === uid);
  const mine = lifetime();
  if (!them)
    return (
      <Page title={t('Compare', 'Vergelijken')} onBack={onBack}>
        <div className="empty">{t('No numbers from them yet.', 'Nog geen cijfers van deze persoon.')}</div>
      </Page>
    );
  const rows = compareRows(mine, them).filter((r) => fast || !r.sporty);
  const sc = score(rows);
  const times = fast ? headToHeadTimes(mine, them) : [];
  const together = sharedRides(mine, them);
  const name = them.name.split(' ')[0];

  return (
    <Page title={`${t('You', 'Jij')} vs ${name}`} onBack={onBack}>
      <div className="card vs-head">
        <div className="vs-side">
          <Avatar uid={me.uid} name={me.name} color={me.color} size="lg" />
          <b>{t('You', 'Jij')}</b>
        </div>
        <div className="vs-score num">
          <span className={sc.a > sc.b ? 'win' : ''}>{sc.a}</span>
          <small>–</small>
          <span className={sc.b > sc.a ? 'win' : ''}>{sc.b}</span>
        </div>
        <div className="vs-side">
          <Avatar uid={them.uid} name={them.name} color={them.color} size="lg" />
          <b>{name}</b>
        </div>
      </div>
      <div className="muted small center" style={{ margin: '8px 0 4px' }}>
        {together > 0 ? t(`${together} lift rides together`, `${together} liftritten samen`) : t('No lift rides together yet', 'Nog geen liftritten samen')}
      </div>

      <div className="card tight" style={{ marginTop: 10 }}>
        {rows.map((r) => {
          const total = r.a + r.b;
          const share = total ? r.a / total : 0.5;
          const contest = r.a !== r.b && !!r.a && !!r.b;
          const aWins = contest && r.a > r.b !== !!r.lowerWins;
          const bWins = contest && !aWins;
          return (
            <div key={r.id} className="vs-row">
              <div className="between">
                <b className={aWins ? 'win' : ''}>{fmt(r, r.a)}</b>
                <span className="muted small">{t(...r.title)}</span>
                <b className={bWins ? 'win' : ''}>{fmt(r, r.b)}</b>
              </div>
              <div className="vs-bar" aria-hidden="true">
                <i className="mine" style={{ width: `${share * 100}%` }} />
                <i className="theirs" style={{ width: `${(1 - share) * 100}%` }} />
              </div>
            </div>
          );
        })}
      </div>

      {fast && <DuelWith them={them} mine={mine.pisteCounts} />}

      {times.length > 0 && (
        <>
          <div className="section-title">
            <h2>{t('Race times', 'Racetijden')}</h2>
          </div>
          <div className="card tight">
            {times.map((x) => (
              <div key={x.id} className="list-item">
                <PisteName id={x.id} />
                <span className="grow num">
                  {fmtRace(x.a)} <span className="muted">vs</span> {fmtRace(x.b)}
                </span>
                <b className={`num ${x.gap < 0 ? 'win' : 'lose'}`}>
                  {x.gap < 0 ? '−' : '+'}
                  {(Math.abs(x.gap) / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s
                </b>
              </div>
            ))}
          </div>
        </>
      )}
      <div style={{ height: 24 }} />
    </Page>
  );
}
