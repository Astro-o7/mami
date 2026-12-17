import { t, locale } from '../lib/i18n';
import { turnStats, type DayTurn } from '../lib/turns';
import { Stat } from './ui';
import { TurnShapes } from './TurnShape';

/**
 * The turns of a day (or one run): the carve score, how far you lean into left and right
 * turns, your rhythm and turn size. Measured by the phone's motion sensors, backed by the GPS.
 */
export function TurnCard({ turns, run }: { turns: readonly DayTurn[]; run?: boolean }) {
  const st = turnStats(turns);
  if (!st) return null;
  const max = Math.max(st.leanLeft, st.leanRight, 1);
  const weak = st.symmetry < 85 ? (st.leanLeft < st.leanRight ? t('left', 'links') : t('right', 'rechts')) : null;
  const deg = (x: number) => `${x.toLocaleString(locale(), { maximumFractionDigits: 0 })}°`;
  return (
    <div className="card mt" style={{ padding: '14px 14px 12px' }}>
      <div className="between" style={{ marginBottom: 10 }}>
        <b style={{ fontWeight: 700 }}>{run ? t('Turns this run', 'Bochten deze afdaling') : t('Your turns', 'Je bochten')}</b>
        <span className="muted small">
          {st.count.toLocaleString(locale())} · {st.left.toLocaleString(locale())} {t('left', 'links')} · {st.right.toLocaleString(locale())} {t('right', 'rechts')}
        </span>
      </div>
      <div className="flex" style={{ gap: 14, alignItems: 'center' }}>
        <div style={{ textAlign: 'center', minWidth: 64 }}>
          <div className="num" style={{ fontSize: 34, fontWeight: 800, lineHeight: 1 }}>{st.score}</div>
          <div className="muted small">{t('carve score', 'carvescore')}</div>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          {([
            [t('Left', 'Links'), st.leanLeft],
            [t('Right', 'Rechts'), st.leanRight]
          ] as const).map(([label, v]) => (
            <div key={label} className="flex" style={{ gap: 8, alignItems: 'center', marginBottom: 6 }}>
              <span className="small" style={{ width: 46 }}>{label}</span>
              <span style={{ flex: 1, height: 8, borderRadius: 4, background: 'var(--line)', overflow: 'hidden' }}>
                <span style={{ display: 'block', height: '100%', width: `${(v / max) * 100}%`, background: 'var(--accent, #7cc4ff)', borderRadius: 4 }} />
              </span>
              <span className="num small" style={{ width: 34, textAlign: 'right' }}>{deg(v)}</span>
            </div>
          ))}
          <div className="muted small">{t('average lean into the turn', 'gemiddelde kanteling in de bocht')}</div>
        </div>
      </div>
      <TurnShapes avg={st.avg} max={st.max} />
      <div className="grid3 statgrid mt">
        <Stat label={t('Symmetry', 'Symmetrie')} value={st.symmetry} unit="%" />
        <Stat label={t('Rhythm', 'Ritme')} value={st.rhythm} unit="%" />
        <Stat label={t('Turn size', 'Bochtgrootte')} value={st.radius} unit="m" />
        <Stat label={t('Max lean', 'Max kanteling')} value={Math.round(st.max.lean)} unit="°" />
        <Stat label={t('Max g-force', 'Max g-kracht')} value={st.maxG.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} unit="g" />
        <Stat label={t('Turn time', 'Bochtduur')} value={(st.avg.ms / 1000).toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} unit="s" />
      </div>
      {weak && (
        <div className="muted small" style={{ marginTop: 8 }}>
          {t(`Your ${weak} turns lean less: something to work on.`, `Je bochten naar ${weak} kantel je minder: iets om op te oefenen.`)}
        </div>
      )}
    </div>
  );
}
