import { useMemo, useState } from 'react';
import { t } from '../lib/i18n';
import { Icon } from './icons';
import { Avatar, EmptyState, Modal } from './ui';
import type { MemberStats, Photo, VoteCat } from '../lib/backend/types';
import { bingoLines, SQUARES, squareFor, VOTE_CATS } from '../lib/fun';
import { castVote, lifetime, toggleBingo } from '../lib/services';
import { pickPhoto } from '../lib/photos';
import { speedOn, store, useStore } from '../lib/store';
import { fmtTime } from '../lib/geo';

// ---------- photo wall ----------

export function PhotoWall({ photos, limit }: { photos: Photo[]; limit?: number }) {
  const shown = limit ? photos.slice(0, limit) : photos;
  return (
    <div className="photo-grid">
      <button className="photo-tile add" onClick={pickPhoto} aria-label={t('Add a photo', 'Foto toevoegen')}>
        <Icon name="plus" size={22} />
        <span>{t('Photo', 'Foto')}</span>
      </button>
      {shown.map((p) => (
        <button key={p.id} className="photo-tile" onClick={() => store.set({ viewPhoto: p.id })}>
          <img src={p.data} alt={p.caption ?? ''} loading="lazy" />
          <i style={{ background: p.color }} />
        </button>
      ))}
    </div>
  );
}

export function PhotoViewer({ id, onClose, onMap }: { id: string; onClose: () => void; onMap?: (lat: number, lng: number) => void }) {
  const photo = useStore((s) => s.photos.find((p) => p.id === id));
  const me = useStore((s) => s.me)!;
  const backend = useStore((s) => s.backend)!;
  if (!photo) return null;
  return (
    <div className="photo-viewer" onClick={onClose}>
      <img src={photo.data} alt={photo.caption ?? ''} onClick={(e) => e.stopPropagation()} />
      <div className="photo-meta" onClick={(e) => e.stopPropagation()}>
        <Avatar name={photo.byName} color={photo.color} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{photo.by === me.uid ? t('You', 'Jij') : photo.byName}</b>
          <div className="muted small">
            {new Date(photo.t).toLocaleDateString([], { weekday: 'short' })} {fmtTime(photo.t)}
            {photo.caption ? ` · ${photo.caption}` : ''}
          </div>
        </div>
        {onMap && photo.lat != null && (
          <button className="btn sm" onClick={() => (onClose(), onMap(photo.lat!, photo.lng!))}>
            <Icon name="map" size={15} />
          </button>
        )}
        {photo.by === me.uid && (
          <button className="btn sm ghost" style={{ color: 'var(--bad)' }} onClick={() => (onClose(), backend.deletePhoto(photo.id))}>
            {t('Delete', 'Verwijder')}
          </button>
        )}
        <button className="btn sm" onClick={onClose} aria-label={t('Close', 'Sluiten')}>
          <Icon name="close" size={15} />
        </button>
      </div>
    </div>
  );
}

// ---------- evening vote ----------

export function VoteCard({ date }: { date: string }) {
  const me = useStore((s) => s.me)!;
  const stats = useStore((s) => s.stats);
  const votes = useStore((s) => s.votes);
  const [open, setOpen] = useState<VoteCat | null>(null);
  const today = votes.filter((v) => v.date === date);
  const mine = today.find((v) => v.voter === me.uid)?.picks ?? {};
  const first = (uid?: string) => (uid === me.uid ? t('You', 'Jij') : stats.find((s) => s.uid === uid)?.name.split(' ')[0] ?? '?');

  return (
    <div className="card tight">
      <div className="muted small" style={{ padding: '10px 4px 4px' }}>
        {today.length} {t('of', 'van de')} {stats.length} {t('have voted', 'hebben gestemd')} · {t('results show once you’ve voted', 'uitslag zie je na het stemmen')}
      </div>
      {VOTE_CATS.map((c) => {
        const tally = new Map<string, number>();
        for (const v of today) if (v.picks[c.id]) tally.set(v.picks[c.id]!, (tally.get(v.picks[c.id]!) ?? 0) + 1);
        const top = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
        return (
          <button key={c.id} className="list-item" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen(c.id)}>
            <div className="ico-tile" style={{ color: 'var(--gold)', background: 'rgba(245,200,106,.12)' }}>
              <Icon name={c.icon} size={18} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{t(...c.title)}</div>
              <div className="muted small">
                {mine[c.id]
                  ? top.map(([u, n]) => `${first(u)} ${n}`).join(' · ')
                  : t('Tap to vote', 'Tik om te stemmen')}
              </div>
            </div>
            {mine[c.id] ? <span className="chip on" style={{ padding: '3px 10px' }}>{first(mine[c.id])}</span> : <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />}
          </button>
        );
      })}
      {open && (
        <VotePicker
          title={t(...VOTE_CATS.find((c) => c.id === open)!.title)}
          people={stats.filter((s) => s.uid !== me.uid)}
          current={mine[open]}
          onPick={(uid) => {
            void castVote(date, { ...mine, [open]: uid });
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/** Searchable list, because with 50 people a row of chips doesn't work. */
function VotePicker({ title, people, current, onPick, onClose }: { title: string; people: MemberStats[]; current?: string; onPick: (uid: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const list = people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Modal onClose={onClose}>
      <h2 style={{ margin: '0 0 10px' }}>{title}</h2>
      <input className="input" placeholder={t('Search the crew', 'Zoek in de crew')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus={people.length > 8} />
      <div style={{ maxHeight: '50vh', overflowY: 'auto', marginTop: 8 }}>
        {list.map((p) => (
          <button key={p.uid} className={`list-item ${current === p.uid ? 'me-row' : ''}`} style={{ width: '100%', textAlign: 'left' }} onClick={() => onPick(p.uid)}>
            <Avatar name={p.name} color={p.color} />
            <b style={{ flex: 1 }}>{p.name}</b>
            {current === p.uid && <Icon name="check" size={16} style={{ color: 'var(--accent)' }} />}
          </button>
        ))}
        {!list.length && <div className="empty small">{t('Nobody by that name', 'Niemand met die naam')}</div>}
      </div>
    </Modal>
  );
}

/** Winner per category for a day (most votes; ties go to whoever got their first vote earliest). */
export function voteWinners(votes: { date: string; picks: Partial<Record<VoteCat, string>> }[], date: string) {
  const out: Partial<Record<VoteCat, { uid: string; n: number }>> = {};
  for (const c of VOTE_CATS) {
    const tally = new Map<string, number>();
    for (const v of votes) if (v.date === date && v.picks[c.id]) tally.set(v.picks[c.id]!, (tally.get(v.picks[c.id]!) ?? 0) + 1);
    const lead = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
    if (lead) out[c.id] = { uid: lead[0], n: lead[1] };
  }
  return out;
}

// ---------- holiday bingo ----------

export function BingoCard() {
  const days = useStore((s) => s.days);
  const manual = useStore((s) => s.bingo);
  const photos = useStore((s) => s.photos);
  const air = useStore((s) => s.air);
  const fast = useStore(speedOn);
  const ticks = useMemo(() => lifetime().bingo ?? [], [days, manual, photos, air, fast]);
  const lines = bingoLines(ticks);
  return (
    <div className="card">
      <div className="between" style={{ marginBottom: 10 }}>
        <span className="muted small">
          {ticks.length}/16 · {lines} {lines === 1 ? t('line', 'rij') : t('lines', 'rijen')}
        </span>
        {lines > 0 && <span className="chip" style={{ color: 'var(--gold)' }}>BINGO</span>}
      </div>
      <div className="bingo">
        {SQUARES.map((_, i) => {
          const sq = squareFor(i, fast);
          const on = ticks.includes(i);
          return (
            <button
              key={i}
              className={`bingo-sq ${on ? 'on' : ''} ${sq.auto ? 'auto' : ''}`}
              onClick={() => !sq.auto && toggleBingo(i)}
              aria-pressed={on}
              title={sq.auto ? t('Ticks itself', 'Gaat vanzelf') : t('Tap when it happened', 'Tik als het gebeurd is')}
            >
              {on && <Icon name="check" size={14} />}
              <span>{t(...sq.title)}</span>
              {sq.auto && !on && <Icon name="gauge" size={11} className="auto-ico" />}
            </button>
          );
        })}
      </div>
      <div className="muted small" style={{ marginTop: 8 }}>
        {t('Squares with a meter tick themselves from your tracking; tap the others when they happen.', 'Vakjes met een meter gaan vanzelf via je tracking; tik de rest aan als het gebeurd is.')}
      </div>
    </div>
  );
}

export function BingoStandings({ stats, meUid }: { stats: MemberStats[]; meUid: string }) {
  const ranked = stats
    .map((s) => ({ s, n: s.bingo?.length ?? 0, lines: bingoLines(s.bingo ?? []) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.lines - a.lines || b.n - a.n);
  if (!ranked.length) return <div className="card"><EmptyState icon="target">{t('Nobody has ticked a square yet.', 'Nog niemand heeft een vakje.')}</EmptyState></div>;
  return (
    <div className="card tight">
      {ranked.slice(0, 8).map(({ s, n, lines }) => (
        <div key={s.uid} className={`list-item ${s.uid === meUid ? 'me-row' : ''}`}>
          <Avatar name={s.name} color={s.color} />
          <div style={{ flex: 1, fontWeight: 600 }}>{s.uid === meUid ? t('You', 'Jij') : s.name}</div>
          {lines > 0 && <span className="chip" style={{ color: 'var(--gold)', padding: '2px 8px', fontSize: 11 }}>{lines}× BINGO</span>}
          <span className="value-cell">
            {n}
            <small>/16</small>
          </span>
        </div>
      ))}
    </div>
  );
}
