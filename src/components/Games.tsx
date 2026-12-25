import { useEffect, useState } from 'react';
import { t, locale } from '../lib/i18n';
import { Icon } from './icons';
import { Avatar, Modal } from './ui';
import { PollBars } from './PollBars';
import type { MemberStats, Photo, VoteCat } from '../lib/backend/types';
import { VOTE_CATS } from '../lib/fun';
import { castVote, deletePhoto } from '../lib/services';
import { pickClip, pickPhoto } from '../lib/photos';
import { dateKey, extraOn, store, useStore } from '../lib/store';
import { fmtTime } from '../lib/geo';

// ---------- photo wall ----------

export function PhotoWall({ photos, limit }: { photos: Photo[]; limit?: number }) {
  const shown = limit ? photos.slice(0, limit) : photos;
  return (
    <div className="photo-grid">
      <div className="photo-tile add-pair">
        <button onClick={pickPhoto} aria-label={t('Add a photo', 'Foto toevoegen')}>
          <Icon name="camera" size={18} />
          <span>{t('Photo', 'Foto')}</span>
        </button>
        <button onClick={pickClip} aria-label={t('Add a clip of up to 5 seconds', 'Clip van max. 5 seconden toevoegen')}>
          <Icon name="play" size={18} />
          <span>{t('Clip', 'Clip')}</span>
        </button>
      </div>
      {shown.map((p) => (
        <button key={p.id} className="photo-tile" onClick={() => store.set({ viewPhoto: p.id })} aria-label={p.clip ? t(`Clip by ${p.byName}`, `Clip van ${p.byName}`) : undefined}>
          <img src={p.data} alt={p.caption ?? ''} loading="lazy" />
          <i style={{ background: p.color }} />
          {p.clip && (
            <b className="clip-badge">
              <Icon name="play" size={11} />
              {Math.round(p.clip.ms / 1000)}s
            </b>
          )}
        </button>
      ))}
    </div>
  );
}

export function PhotoViewer({ id, onClose, onMap }: { id: string; onClose: () => void; onMap?: (lat: number, lng: number) => void }) {
  const photo = useStore((s) => s.photos.find((p) => p.id === id));
  const me = useStore((s) => s.me)!;
  if (!photo) return null;
  return (
    <div className="photo-viewer" onClick={onClose}>
      {photo.clip ? <ClipPlayer id={photo.clip.id} poster={photo.data} /> : <img src={photo.data} alt={photo.caption ?? ''} onClick={(e) => e.stopPropagation()} />}
      <div className="photo-meta" onClick={(e) => e.stopPropagation()}>
        <Avatar uid={photo.by} name={photo.byName} color={photo.color} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>{photo.by === me.uid ? t('You', 'Jij') : photo.byName}</b>
          <div className="muted small">
            {new Date(photo.t).toLocaleDateString(locale(), { weekday: 'short' })} {fmtTime(photo.t)}
            {photo.caption ? ` · ${photo.caption}` : ''}
          </div>
        </div>
        {onMap && photo.lat != null && (
          <button className="btn sm" onClick={() => (onClose(), onMap(photo.lat!, photo.lng!))}>
            <Icon name="map" size={15} />
          </button>
        )}
        {photo.by === me.uid && (
          <button className="btn sm ghost" style={{ color: 'var(--bad)' }} onClick={() => (onClose(), deletePhoto(photo))}>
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

/** A clip's video is only fetched when someone opens it, then it loops without sound. */
export function ClipPlayer({ id, poster, small }: { id: string; poster: string; small?: boolean }) {
  const backend = useStore((s) => s.backend);
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let on = true;
    setSrc(undefined);
    void backend
      ?.getClip(id)
      .then((d) => on && setSrc(d))
      .catch(() => on && setSrc(null));
    return () => {
      on = false;
    };
  }, [id, backend]);
  return (
    <div className={`clip-player ${small ? 'small' : ''}`} onClick={(e) => e.stopPropagation()}>
      {src ? <video src={src} poster={poster} autoPlay loop muted playsInline /> : <img src={poster} alt="" />}
      {src === undefined && <span className="clip-state">{t('Loading…', 'Laden…')}</span>}
      {src === null && <span className="clip-state">{t('Clip not found', 'Clip niet gevonden')}</span>}
    </div>
  );
}

// ---------- evening vote ----------

export function VoteCard({ date }: { date: string }) {
  const me = useStore((s) => s.me)!;
  const stats = useStore((s) => s.stats);
  const votes = useStore((s) => s.votes);
  const photos = useStore((s) => s.photos);
  const clipsOn = useStore((s) => extraOn(s, 'photos'));
  const [open, setOpen] = useState<VoteCat | null>(null);
  const today = votes.filter((v) => v.date === date);
  const mine = today.find((v) => v.voter === me.uid)?.picks ?? {};
  const clips = photos.filter((p) => p.clip && dateKey(p.t) === date);
  const cats = VOTE_CATS.filter((c) => c.id !== 'clip' || (clipsOn && clips.length > 0));
  const first = (uid?: string) => (uid === me.uid ? t('You', 'Jij') : stats.find((s) => s.uid === uid)?.name.split(' ')[0] ?? '?');
  /** a clip is named after whoever filmed it */
  const label = (cat: VoteCat, id?: string) => {
    if (cat !== 'clip') return first(id);
    const p = photos.find((x) => x.id === id);
    return p ? `${t('clip', 'clip')} ${p.by === me.uid ? t('of yours', 'van jou') : `${t('by', 'van')} ${p.byName.split(' ')[0]}`}` : '?';
  };

  return (
    <div className="card tight">
      <div className="muted small" style={{ padding: '10px 4px 4px' }}>
        {today.length} {t('of', 'van de')} {stats.length} {t('have voted', 'hebben gestemd')} · {t('results show once you’ve voted', 'uitslag zie je na het stemmen')}
      </div>
      {cats.map((c) => {
        const tally = new Map<string, number>();
        for (const v of today) if (v.picks[c.id] && (c.id !== 'clip' || clips.some((p) => p.id === v.picks[c.id]))) tally.set(v.picks[c.id]!, (tally.get(v.picks[c.id]!) ?? 0) + 1);
        const top = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
        const leader = c.id === 'clip' && mine[c.id] ? clips.find((p) => p.id === top[0]?.[0]) : undefined;
        return (
          <div key={c.id} className="vote-cat">
          <button className="list-item" style={{ width: '100%', textAlign: 'left' }} onClick={() => setOpen(c.id)}>
            <div className="ico-tile" style={{ color: 'var(--gold)', background: 'rgba(245,200,106,.12)' }}>
              <Icon name={c.icon} size={18} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{t(...c.title)}</div>
              <div className="muted small">{mine[c.id] ? t('Results so far · tap to change', 'Uitslag tot nu toe · tik om te wijzigen') : c.id === 'clip' ? t(`${clips.length} clips today · tap to vote`, `${clips.length} clips vandaag · tik om te stemmen`) : t('Tap to vote', 'Tik om te stemmen')}</div>
            </div>
            {mine[c.id] ? <span className="chip on" style={{ padding: '3px 10px' }}>{label(c.id, mine[c.id])}</span> : <Icon name="chevron" size={16} style={{ color: 'var(--faint)' }} />}
          </button>
          {mine[c.id] && top.length > 0 && <PollBars rows={top.map(([u, n]) => ({ id: u, label: label(c.id, u), votes: n, mine: u === mine[c.id] }))} />}
          {leader?.clip && (
            <div className="vote-clip-lead">
              <ClipPlayer id={leader.clip.id} poster={leader.data} small />
            </div>
          )}
          </div>
        );
      })}
      {open && open !== 'clip' && (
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
      {open === 'clip' && (
        <ClipPicker
          clips={clips.filter((p) => p.by !== me.uid)}
          current={mine.clip}
          onPick={(id) => {
            void castVote(date, { ...mine, clip: id });
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

/** Today's clips as a grid: tap one to watch it, tap "vote" to pick it. Your own aren't there. */
function ClipPicker({ clips, current, onPick, onClose }: { clips: Photo[]; current?: string; onPick: (id: string) => void; onClose: () => void }) {
  const [watch, setWatch] = useState<string | null>(current ?? clips[0]?.id ?? null);
  const shown = clips.find((p) => p.id === watch);
  return (
    <Modal onClose={onClose}>
      <h2 style={{ margin: '0 0 10px' }}>{t('Clip of the day', 'Clip van de dag')}</h2>
      {!clips.length && <div className="empty small">{t('Only your own clips today: you can’t vote for those.', 'Vandaag alleen eigen clips: daar kun je niet op stemmen.')}</div>}
      {shown?.clip && (
        <>
          <ClipPlayer id={shown.clip.id} poster={shown.data} small />
          <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'center', margin: '8px 0 12px' }}>
            <span className="muted small">
              {shown.byName} · {fmtTime(shown.t)}
            </span>
            <button className="btn sm primary" onClick={() => onPick(shown.id)}>
              {current === shown.id ? t('Your pick', 'Jouw keuze') : t('Vote for this one', 'Stem op deze')}
            </button>
          </div>
        </>
      )}
      <div className="photo-grid">
        {clips.map((p) => (
          <button key={p.id} className={`photo-tile ${watch === p.id ? 'picked' : ''}`} onClick={() => setWatch(p.id)} aria-label={t(`Clip by ${p.byName}`, `Clip van ${p.byName}`)}>
            <img src={p.data} alt="" loading="lazy" />
            <i style={{ background: p.color }} />
            {current === p.id && <b className="clip-badge"><Icon name="check" size={11} /></b>}
          </button>
        ))}
      </div>
    </Modal>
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
            <Avatar uid={p.uid} name={p.name} color={p.color} />
            <b style={{ flex: 1 }}>{p.name}</b>
            {current === p.uid && <Icon name="check" size={16} style={{ color: 'var(--accent)' }} />}
          </button>
        ))}
        {!list.length && <div className="empty small">{t('Nobody by that name', 'Niemand met die naam')}</div>}
      </div>
    </Modal>
  );
}

/**
 * Winner per category for a day (most votes; ties go to whoever got their first vote earliest).
 * The clip category is won by whoever filmed the winning clip (`photo` is that clip); a clip
 * that has since been deleted wins nothing.
 */
export function voteWinners(votes: { date: string; picks: Partial<Record<VoteCat, string>> }[], date: string, photos: Pick<Photo, 'id' | 'by'>[] = []) {
  const out: Partial<Record<VoteCat, { uid: string; n: number; photo?: string }>> = {};
  for (const c of VOTE_CATS) {
    const tally = new Map<string, number>();
    for (const v of votes) if (v.date === date && v.picks[c.id]) tally.set(v.picks[c.id]!, (tally.get(v.picks[c.id]!) ?? 0) + 1);
    const lead = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!lead) continue;
    if (c.id !== 'clip') out[c.id] = { uid: lead[0], n: lead[1] };
    else {
      const p = photos.find((x) => x.id === lead[0]);
      if (p) out.clip = { uid: p.by, n: lead[1], photo: p.id };
    }
  }
  return out;
}
