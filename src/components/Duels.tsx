// Duels on screen: the list of today's duels (rankings tab) and the "challenge" block (You vs …).
import { useMemo, useState } from 'react';
import { t } from '../lib/i18n';
import { Icon } from './icons';
import { Avatar, PisteName, Section } from './ui';
import { resort } from '../data/resort';
import { fmtRace } from '../lib/geo';
import { standing, type Duel } from '../lib/duels';
import { isSprint } from '../lib/segments';
import { challenge, declineDuel, duelsLeftToday, todaysDuels } from '../lib/services';
import { store, useStore } from '../lib/store';
import type { MemberStats } from '../lib/backend/types';

function useDuels() {
  useStore((s) => s.duelTick);
  const stats = useStore((s) => s.stats);
  const key = useStore((s) => s.todayKey);
  return useMemo(() => todaysDuels(), [stats, key, store.get().duelTick]);
}

/** One duel: both avatars, both times today, who's ahead. */
function DuelRow({ d, me, stats }: { d: Duel; me: string; stats: MemberStats[] }) {
  const other = stats.find((s) => s.uid === (d.from === me ? d.to : d.from));
  const s = standing(d, stats, me);
  const name = other?.name.split(' ')[0] ?? '?';
  return (
    <div className="list-item duel-row">
      <PisteName id={d.piste} />
      <button className="grow duel-mid" onClick={() => other && store.set({ overlay: { kind: 'compare', uid: other.uid } })}>
        <span className="flex" style={{ gap: 6, alignItems: 'center' }}>
          {other && <Avatar uid={other.uid} name={other.name} color={other.color} />}
          <b>{d.from === me ? t(`You vs ${name}`, `Jij vs ${name}`) : t(`${name} vs you`, `${name} vs jij`)}</b>
        </span>
        <span className="muted small num">
          {s.mine != null ? fmtRace(s.mine) : '–'} <span className="faint">vs</span> {s.theirs != null ? fmtRace(s.theirs) : '–'}
        </span>
      </button>
      {d.to === me && s.mine == null ? (
        <button className="btn sm ghost" onClick={() => declineDuel(d.id)}>
          {t('No thanks', 'Nee')}
        </button>
      ) : (
        <span className={`duel-lead ${s.lead ?? 'none'}`}>{s.lead === 'me' ? t('Ahead', 'Voor') : s.lead === 'them' ? t('Behind', 'Achter') : s.lead === 'tie' ? t('Tie', 'Gelijk') : t('Open', 'Open')}</span>
      )}
    </div>
  );
}

/** Today's duels, on top of the rankings; nothing when there are none. */
export function DuelList() {
  const me = useStore((s) => s.me)!;
  const stats = useStore((s) => s.stats);
  const duels = useDuels();
  if (!duels.length) return null;
  return (
    <Section title={t('Duels today', 'Duels vandaag')} action={<span className="muted small">{t('fastest today wins', 'snelste vandaag wint')}</span>}>
      <div className="card tight">
        {duels.map((d) => (
          <DuelRow key={d.id} d={d} me={me.uid} stats={stats} />
        ))}
      </div>
    </Section>
  );
}

/** The pistes worth racing: real top-to-bottom ones, the ones you both ski most first. */
function racePistes(a?: Record<string, number>, b?: Record<string, number>) {
  return resort.pistes
    .filter((p) => !isSprint(p.id) && p.difficulty !== 'green')
    .map((p) => ({ id: p.id, n: (a?.[p.id] ?? 0) + (b?.[p.id] ?? 0) }))
    .sort((x, y) => y.n - x.n);
}

/** On "You vs …": the duel you have with them today, or a way to start one. */
export function DuelWith({ them, mine }: { them: MemberStats; mine: Record<string, number> }) {
  const me = useStore((s) => s.me)!;
  const stats = useStore((s) => s.stats);
  const duels = useDuels().filter((d) => d.from === them.uid || d.to === them.uid);
  const [pick, setPick] = useState<string | null>(null);
  const pistes = racePistes(mine, them.pisteCounts);
  const left = duelsLeftToday();
  const name = them.name.split(' ')[0];
  return (
    <>
      <div className="section-title">
        <h2>{t('Duel', 'Duel')}</h2>
      </div>
      <div className="card tight">
        {duels.map((d) => (
          <DuelRow key={d.id} d={d} me={me.uid} stats={stats} />
        ))}
        {!duels.some((d) => d.from === me.uid) &&
          (left > 0 ? (
            <div style={{ padding: '10px 4px' }}>
              <div className="muted small" style={{ marginBottom: 8 }}>
                {t(`Pick a piste: whoever of you is fastest on it today wins. ${name} gets a ping.`, `Kies een piste: wie van jullie vandaag het snelst is, wint. ${name} krijgt een melding.`)}
              </div>
              <div className="chips duel-pistes">
                {pistes.map((p) => (
                  <button key={p.id} className={`chip ${pick === p.id ? 'on' : ''}`} onClick={() => setPick(p.id)} aria-pressed={pick === p.id}>
                    <PisteName id={p.id} size="sm" />
                  </button>
                ))}
              </div>
              <button className="btn primary block" style={{ marginTop: 10 }} disabled={!pick} onClick={() => pick && (challenge(them.uid, pick), setPick(null))}>
                <Icon name="bolt" size={16} /> {t(`Challenge ${name}`, `Daag ${name} uit`)}
              </button>
            </div>
          ) : (
            <div className="muted small" style={{ padding: '10px 4px' }}>
              {t('You threw 3 duels today. Tomorrow again.', 'Je hebt vandaag al 3 duels uitgedeeld. Morgen weer.')}
            </div>
          ))}
      </div>
    </>
  );
}
