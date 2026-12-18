import { useEffect, useRef } from 'react';
import { haptic } from '../lib/haptics';
import { AnimatePresence, m } from 'motion/react';
import { t } from '../lib/i18n';
import { ACHIEVEMENTS, rarity } from '../lib/achievements';
import { store, useStore } from '../lib/store';
import { Icon } from './icons';

const TIER = { bronze: 0, silver: 1, gold: 2 } as const;

/**
 * Badges just unlocked: one quiet card, once. The best one large with its tier and how rare it is
 * in the crew; any others that came with it in a short list underneath. One tap closes all of
 * them: a day with four badges is one moment, not four pop-ups.
 */
export function Celebration() {
  const queue = useStore((s) => s.celebrate) ?? [];
  const crew = useStore((s) => s.stats);
  const got = queue.map((id) => ACHIEVEMENTS.find((x) => x.id === id)).filter((x): x is (typeof ACHIEVEMENTS)[number] => !!x);
  const sorted = [...got].sort((x, y) => TIER[y.tier] - TIER[x.tier]);
  const a = sorted[0];
  const rest = sorted.slice(1);
  const done = () => store.set({ celebrate: [] });
  const r = a ? rarity(a.id, crew) : null;
  // a distinct pattern, only for this: two short taps
  const buzzed = useRef('');
  useEffect(() => {
    if (a && buzzed.current !== a.id) {
      buzzed.current = a.id;
      haptic('record');
    }
  }, [a?.id]);
  return (
    <AnimatePresence>
      {a && (
        <m.div key="celebrate" className="celebrate" role="dialog" aria-label={a.title} onClick={done} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.18 } }}>
          <m.div className="celebrate-card" initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
            <div className="eyebrow">{got.length > 1 ? t(`${got.length} achievements`, `${got.length} prestaties`) : t('Achievement', 'Prestatie')}</div>
            <div className={`celebrate-medal tier-${a.tier}`}>
              <m.span initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1], delay: 0.06 }}>
                <Icon name={a.icon} size={46} />
              </m.span>
            </div>
            <h2>{a.title}</h2>
            <div className="muted">{a.desc}</div>
            <div className="flex" style={{ justifyContent: 'center', gap: 8, marginTop: 12 }}>
              <span className={`tier-pill ${a.tier}`}>{{ bronze: t('Bronze', 'Brons'), silver: t('Silver', 'Zilver'), gold: t('Gold', 'Goud') }[a.tier]}</span>
              {r && r.of > 1 && <span className={`rarity-pill ${r.rarity}`}>{r.have <= 1 ? t('First in the crew', 'Als eerste van de crew') : `${r.have} ${t('of', 'van')} ${r.of} ${t('in the crew', 'in de crew')}`}</span>}
            </div>
            {rest.length > 0 && (
              <ul className="celebrate-more" aria-label={t('Also', 'Ook behaald')}>
                {rest.map((x) => (
                  <li key={x.id}>
                    <span className={`celebrate-dot tier-${x.tier}`}>
                      <Icon name={x.icon} size={16} />
                    </span>
                    <b>{x.title}</b>
                    <span className="muted small">{{ bronze: t('Bronze', 'Brons'), silver: t('Silver', 'Zilver'), gold: t('Gold', 'Goud') }[x.tier]}</span>
                  </li>
                ))}
              </ul>
            )}
            <button className="btn primary block" style={{ marginTop: 18 }} onClick={done}>
              {t('Nice', 'Mooi')}
            </button>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
