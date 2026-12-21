import { useMemo, useState } from 'react';
import { Words } from '../components/motion';
import { m } from 'motion/react';
import { locale, t } from '../lib/i18n';
import { EditProfile } from '../components/EditProfile';
import { Avatar, Modal, Section } from '../components/ui';
import { Icon } from '../components/icons';
import { MyTrip } from './MyTrip';
import { achievementsFor, COLLECTIONS, rarity, tierLabel, TIERS, type Achievement, type Tier } from '../lib/achievements';
import { achievementProgress } from '../lib/services';
import { speedOn, store, useStore } from '../lib/store';

export function Me({ openDay }: { openDay: (d: string) => void }) {
  const me = useStore((s) => s.me)!;
  const unlocked = useStore((s) => s.unlocked);
  const days = useStore((s) => s.days);
  const flags = useStore((s) => s.flags);
  const air = useStore((s) => s.air);
  const crew = useStore((s) => s.stats);
  const progress = useMemo(() => achievementProgress(), [days, flags, unlocked, air, crew]);
  const [edit, setEdit] = useState(false);
  const [detail, setDetail] = useState<Achievement | null>(null);
  // one collection open at a time; 60 medals at once buried everything under them
  const [openSet, setOpenSet] = useState<string | null>(null);
  // or one tier across all collections: "which bronze ones are left?"
  const [tier, setTier] = useState<Tier | null>(null);
  const fast = useStore(speedOn);
  const achs = useMemo(() => achievementsFor(fast), [fast]);
  const count = achs.filter((a) => unlocked[a.id]).length;

  const jumpCount = Object.values(air).flat().length;
  const jumpBest = Math.max(0, ...Object.values(air).flat().map((j) => j.ms));

  return (
    <div className="screen">
      <div className="topbar" style={{ marginBottom: 8 }}>
        <button className="brand" onClick={() => setEdit(true)} aria-label={t('Edit profile', 'Profiel wijzigen')} style={{ textAlign: 'left' }}>
          <Avatar uid={me.uid} name={me.name} color={me.color} size="lg" />
          <div style={{ minWidth: 0 }}>
            <Words as="h1" text={me.name} />
            <div className="muted small">
              {t(`${count} of ${achs.length} achievements`, `${count} van ${achs.length} prestaties`)}
            </div>
          </div>
        </button>
        <button className="icon-btn" onClick={() => store.set({ overlay: { kind: 'settings' } })} aria-label={t('Settings', 'Instellingen')}>
          <Icon name="settings" />
        </button>
      </div>

      {Object.values(days).some((d) => d.runs.length) && (
        <button className="wrapped-card" onClick={() => store.set({ overlay: { kind: 'wrapped' } })}>
          <Icon name="sparkle" size={22} />
          <span style={{ flex: 1, textAlign: 'left' }}>
            <b>{t('Your holiday Wrapped', 'Jouw vakantie Wrapped')}</b>
            <span>{t('Your trip as a story, so far', 'Je reis als verhaal, tot nu toe')}</span>
          </span>
          <Icon name="chevron" size={18} />
        </button>
      )}

      {fast && jumpCount > 0 && (
        <button className="card list-item" style={{ marginTop: 12, padding: '12px 14px' }} onClick={() => store.set({ overlay: { kind: 'jumps' } })}>
          <div className="ico-tile">
            <Icon name="park" size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{t('Your jumps', 'Jouw sprongen')}</div>
            <div className="muted small">
              {jumpCount} · {t('best', 'beste')} {(jumpBest / 1000).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} s {t('in the air', 'in de lucht')}
            </div>
          </div>
          <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
        </button>
      )}

      <MyTrip openDay={openDay} />

      <Section title={t('Achievements', 'Prestaties')} action={<span className="muted small num">{count} / {achs.length}</span>}>
        <div className="tier-row" role="group" aria-label={t('Filter by tier', 'Filter op niveau')}>
          {TIERS.map((x) => {
            const all = achs.filter((a) => a.tier === x);
            return (
              <button key={x} className={`tier-chip ${x} ${tier === x ? 'on' : ''}`} aria-pressed={tier === x} onClick={() => setTier(tier === x ? null : x)}>
                <i aria-hidden="true" />
                <b>{tierLabel(x)}</b>
                <span className="num">
                  {all.filter((a) => unlocked[a.id]).length}/{all.length}
                </span>
              </button>
            );
          })}
        </div>
        {tier ? (
          <div className="ach-grid">
            {achs
              .filter((a) => a.tier === tier)
              .sort((x, y) => Number(!!unlocked[x.id]) - Number(!!unlocked[y.id]) || (progress[y.id] ?? 0) - (progress[x.id] ?? 0))
              .map((a) => (
                <Medal key={a.id} a={a} p={unlocked[a.id] ? 1 : progress[a.id] ?? 0} onClick={() => setDetail(a)} />
              ))}
          </div>
        ) : COLLECTIONS.map((c) => {
          const list = achs.filter((a) => a.group === c.id);
          if (!list.length) return null;
          const got = list.filter((a) => unlocked[a.id]).length;
          return (
            <div key={c.id} className={`ach-collection ${openSet === c.id ? 'open' : ''}`}>
              <button className="ach-head" onClick={() => setOpenSet(openSet === c.id ? null : c.id)} aria-expanded={openSet === c.id}>
                <Icon name={c.icon} size={16} />
                <b>{t(...c.title)}</b>
                <span className="muted small num">
                  {got} / {list.length}
                </span>
                <span className="ach-bar" aria-hidden="true">
                  <i style={{ width: `${(got / list.length) * 100}%` }} />
                </span>
                <Icon name="chevron" size={14} className="ach-chev" />
              </button>
              {openSet === c.id && (
              <div className="ach-grid">
                {list
                  .slice()
                  .sort((x, y) => TIERS.indexOf(x.tier) - TIERS.indexOf(y.tier) || Number(!!unlocked[y.id]) - Number(!!unlocked[x.id]))
                  .map((a) => (
                    <Medal key={a.id} a={a} p={unlocked[a.id] ? 1 : progress[a.id] ?? 0} onClick={() => setDetail(a)} />
                  ))}
              </div>
              )}
            </div>
          );
        })}
      </Section>

      <Section title={t('Emergency', 'Noodgeval')}>
        <div className="card tight" style={{ padding: '4px 14px' }}>
          <a className="row" href="tel:140" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="grow">
              <div className="title">{t('Bergrettung (mountain rescue)', 'Bergrettung (bergredding)')}</div>
              <div className="sub">{t('Austria', 'Oostenrijk')}</div>
            </div>
            <b className="num" style={{ color: 'var(--bad)' }}>140</b>
          </a>
          <a className="row" href="tel:112" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="grow">
              <div className="title">{t('European emergency number', 'Europees alarmnummer')}</div>
              <div className="sub">{t('Works without a SIM', 'Werkt zonder simkaart')}</div>
            </div>
            <b className="num" style={{ color: 'var(--bad)' }}>112</b>
          </a>
        </div>
      </Section>

      <button className="card list-item" style={{ marginTop: 16, padding: '12px 14px' }} onClick={() => store.set({ overlay: { kind: 'settings' } })}>
        <div className="ico-tile">
          <Icon name="settings" size={18} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600 }}>{t('Settings', 'Instellingen')}</div>
          <div className="muted small">{t('Display, ski day, speed, privacy and more', 'Weergave, skidag, snelheid, privacy en meer')}</div>
        </div>
        <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />
      </button>

      {edit && <EditProfile onClose={() => setEdit(false)} />}
      {detail && (
        <Modal onClose={() => setDetail(null)}>
          <div className="center">
            <div className={`ach ${unlocked[detail.id] ? 'unlocked' : 'locked'}`} style={{ border: 0, background: 'none', padding: '4px 0 0' }}>
              <div className="medal" style={{ width: 80, height: 80 }}>
                <Icon name={detail.icon} size={36} />
              </div>
            </div>
            <h3 style={{ marginBottom: 4 }}>{detail.title}</h3>
            <div className="muted">{detail.desc}</div>
            <div className="flex" style={{ justifyContent: 'center', gap: 8, marginTop: 10 }}>
              <span className={`tier-pill ${detail.tier}`}>{tierLabel(detail.tier)}</span>
              {(() => {
                const r = rarity(detail.id, crew);
                const label = { common: t('Common', 'Gewoon'), rare: t('Rare', 'Zeldzaam'), epic: t('Epic', 'Episch'), legendary: t('Legendary', 'Legendarisch') }[r.rarity];
                return (
                  <span className={`rarity-pill ${r.rarity}`}>
                    {label} · {r.have} {t('of', 'van')} {r.of} {t('in the crew', 'in de crew')}
                  </span>
                );
              })()}
            </div>
            <div className="bar mt2" style={{ height: 10 }}>
              <i style={{ width: `${(unlocked[detail.id] ? 1 : progress[detail.id] ?? 0) * 100}%` }} />
            </div>
            <div className="small mt">{unlocked[detail.id] ? `${t('Unlocked', 'Behaald op')} ${new Date(unlocked[detail.id]).toLocaleDateString(locale(), { weekday: 'long', hour: '2-digit', minute: '2-digit' })}` : `${Math.floor((progress[detail.id] ?? 0) * 100)}% ${t('there', 'gehaald')}`}</div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Medal({ a, p, onClick }: { a: Achievement; p: number; onClick: () => void }) {
  const done = p >= 1;
  const r = 25;
  return (
    <button className={`ach ${done ? 'unlocked' : 'locked'} tier-${a.tier}`} onClick={onClick}>
      <div className="medal">
        <svg className="ring" viewBox="0 0 56 56">
          <circle cx="28" cy="28" r={r} stroke="var(--line)" strokeWidth="2.5" fill="none" />
          {p > 0 && (
            <m.circle
              cx="28"
              cy="28"
              r={r}
              stroke={done ? `var(--tier-${a.tier})` : 'var(--accent)'}
              strokeWidth="2.5"
              fill="none"
              strokeLinecap="round"
              transform="rotate(-90 28 28)"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: Math.min(1, p) }}
              transition={{ type: 'spring', stiffness: 120, damping: 24, delay: 0.15 }}
            />
          )}
        </svg>
        <Icon name={a.icon} size={24} />
      </div>
      <div className="t">{a.title}</div>
      <div className="d">{done ? a.desc : `${Math.floor(p * 100)}%`}</div>
      <span className={`tier-tag ${a.tier}`}>{tierLabel(a.tier)}</span>
    </button>
  );
}
