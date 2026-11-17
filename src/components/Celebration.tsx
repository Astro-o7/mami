import { AnimatePresence, m } from 'motion/react';
import { t } from '../lib/i18n';
import { ACHIEVEMENTS, rarity } from '../lib/achievements';
import { store, useStore } from '../lib/store';
import { Icon } from './icons';

const BURST = Array.from({ length: 14 }, (_, i) => (i / 14) * Math.PI * 2);

/**
 * A badge just unlocked: the medal springs in with a little burst, its tier and how rare it is
 * in the crew. One at a time; tap to carry on.
 */
export function Celebration() {
  const queue = useStore((s) => s.celebrate) ?? [];
  const crew = useStore((s) => s.stats);
  const a = ACHIEVEMENTS.find((x) => x.id === queue[0]);
  const next = () => store.set((s) => ({ celebrate: (s.celebrate ?? []).slice(1) }));
  const r = a ? rarity(a.id, crew) : null;
  return (
    <AnimatePresence>
      {a && (
        <m.div key={a.id} className="celebrate" role="dialog" aria-label={a.title} onClick={next} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.18 } }}>
          <m.div className="celebrate-card" initial={{ y: 30, scale: 0.92 }} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', bounce: 0.35, visualDuration: 0.45 }}>
            <div className="eyebrow">{t('Achievement unlocked', 'Prestatie behaald')}</div>
            <div className={`celebrate-medal tier-${a.tier}`}>
              {BURST.map((ang, i) => (
                <m.i key={i} initial={{ x: 0, y: 0, opacity: 1, scale: 1 }} animate={{ x: Math.cos(ang) * 86, y: Math.sin(ang) * 86, opacity: 0, scale: 0.4 }} transition={{ duration: 0.9, ease: [0.2, 0.8, 0.3, 1], delay: 0.15 }} />
              ))}
              <m.span initial={{ scale: 0.2, rotate: -25 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', bounce: 0.5, visualDuration: 0.55, delay: 0.08 }}>
                <Icon name={a.icon} size={46} />
              </m.span>
            </div>
            <h2>{a.title}</h2>
            <div className="muted">{a.desc}</div>
            <div className="flex" style={{ justifyContent: 'center', gap: 8, marginTop: 12 }}>
              <span className={`tier-pill ${a.tier}`}>{{ bronze: t('Bronze', 'Brons'), silver: t('Silver', 'Zilver'), gold: t('Gold', 'Goud') }[a.tier]}</span>
              {r && r.of > 1 && <span className={`rarity-pill ${r.rarity}`}>{r.have <= 1 ? t('First in the crew!', 'Als eerste van de crew!') : `${r.have} ${t('of', 'van')} ${r.of} ${t('in the crew', 'in de crew')}`}</span>}
            </div>
            <button className="btn primary block" style={{ marginTop: 18 }} onClick={next}>
              {queue.length > 1 ? t(`Next (${queue.length - 1} more)`, `Volgende (nog ${queue.length - 1})`) : t('Nice!', 'Mooi!')}
            </button>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
