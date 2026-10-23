import { useState } from 'react';
import { resort } from '../data/resort';
import { createMeetup } from '../lib/services';
import { toast, useStore } from '../lib/store';
import { Modal } from './ui';
import { Icon } from './icons';

const QUICK = [15, 30, 45, 60, 90];

function nearestName(lat: number, lng: number) {
  let best = { name: 'Dropped pin', d: 250 };
  for (const p of resort.pois) {
    const d = Math.hypot((p.pos[0] - lat) * 111_320, (p.pos[1] - lng) * 76_000);
    if (d < best.d) best = { name: p.name, d };
  }
  return best.name;
}

export function MeetupForm({ at: preset, onClose, onPickOnMap }: { at?: [number, number]; onClose: () => void; onPickOnMap?: () => void }) {
  const live = useStore((s) => s.live);
  const [spot, setSpot] = useState<{ name: string; pos: [number, number] } | null>(
    preset ? { name: nearestName(preset[0], preset[1]), pos: preset } : { name: resort.pois[0].name, pos: resort.pois[0].pos }
  );
  const [title, setTitle] = useState('Meet up');
  const [mins, setMins] = useState(30);
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const at = () => {
    if (time) {
      const [h, m] = time.split(':').map(Number);
      const d = new Date();
      d.setHours(h, m, 0, 0);
      if (d.getTime() < Date.now() - 60_000) d.setDate(d.getDate() + 1);
      return d.getTime();
    }
    return Date.now() + mins * 60_000;
  };

  const send = async () => {
    if (!spot) return;
    setBusy(true);
    await createMeetup({ kind: 'meetup', title: title.trim() || 'Meet up', place: spot.name, lat: spot.pos[0], lng: spot.pos[1], at: at(), note: note.trim() || undefined });
    toast('megaphone', 'Sent to everyone', `${spot.name} at ${new Date(at()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`);
    onClose();
  };

  return (
    <Modal onClose={onClose}>
      <h3>New meetup</h3>
      <label className="field">
        <span>What</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="chips" style={{ marginBottom: 14 }}>
        {['Meet up', 'Lunch', 'Après-ski', 'Group photo', 'Last run together'].map((t) => (
          <button key={t} className="chip" onClick={() => setTitle(t)}>
            {t}
          </button>
        ))}
      </div>

      <div className="field">
        <span>Where</span>
        <div className="chips">
          {preset && (
            <button className="chip" style={spot?.pos === preset ? sel : undefined} onClick={() => setSpot({ name: nearestName(preset[0], preset[1]), pos: preset })}>
              <Icon name="pin" size={14} /> Picked on map
            </button>
          )}
          {live && (
            <button className="chip" style={spot?.name === 'My location' ? sel : undefined} onClick={() => setSpot({ name: 'My location', pos: [live.lat, live.lng] })}>
              <Icon name="locate" size={14} /> My location
            </button>
          )}
          {resort.pois.map((p) => (
            <button key={p.id} className="chip" style={spot?.name === p.name ? sel : undefined} onClick={() => setSpot({ name: p.name, pos: p.pos })}>
              {p.name}
            </button>
          ))}
          {resort.lifts.map((l) => (
            <button key={l.id} className="chip" style={spot?.name === `${l.name} bottom` ? sel : undefined} onClick={() => setSpot({ name: `${l.name} bottom`, pos: [l.path[0][0], l.path[0][1]] })}>
              <Icon name="lift" size={14} /> {l.name}
            </button>
          ))}
        </div>
        {onPickOnMap && (
          <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={onPickOnMap}>
            <Icon name="map" size={16} /> Pick a spot on the map
          </button>
        )}
      </div>

      <div className="field">
        <span>When</span>
        <div className="chips">
          {QUICK.map((m) => (
            <button key={m} className="chip" style={!time && mins === m ? sel : undefined} onClick={() => (setMins(m), setTime(''))}>
              in {m} min
            </button>
          ))}
        </div>
        <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} style={{ marginTop: 8 }} />
      </div>

      <label className="field">
        <span>Note (optional)</span>
        <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Table on the terrace, look for the blue hats" />
      </label>
      <button className="btn primary block" disabled={busy || !spot} onClick={send}>
        <Icon name="megaphone" size={18} /> Notify everyone
      </button>
    </Modal>
  );
}

const sel = { background: 'var(--accent)', color: 'var(--accent-ink)', borderColor: 'transparent' };

export function SosModal({ onClose }: { onClose: () => void }) {
  const live = useStore((s) => s.live);
  const [sent, setSent] = useState(false);
  const pos = live ? `${live.lat.toFixed(5)}, ${live.lng.toFixed(5)}` : null;
  const alert = async () => {
    if (!live) return;
    await createMeetup({ kind: 'sos', title: 'Needs help', place: nearestName(live.lat, live.lng), lat: live.lat, lng: live.lng, at: Date.now() });
    setSent(true);
  };
  return (
    <Modal onClose={onClose}>
      <h3>
        <span className="ico-tile" style={{ color: 'var(--bad)', background: 'rgba(248,113,113,.14)' }}>
          <Icon name="alert" size={18} />
        </span>
        Emergency
      </h3>
      <p className="muted" style={{ marginTop: -6 }}>
        In a real emergency call mountain rescue first. Then let the group know where you are.
      </p>
      <div className="grid2">
        <a className="btn danger" href="tel:140">
          <Icon name="phone" size={16} /> 140 Mountain rescue
        </a>
        <a className="btn danger" href="tel:112">
          <Icon name="phone" size={16} /> 112 Emergency
        </a>
      </div>
      <div className="card mt">
        <div className="eyebrow">Your position</div>
        <div className="num" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
          {pos ?? 'Start tracking to get a GPS fix'}
        </div>
        {live && <div className="muted small">Altitude ≈ {Math.round(live.alt)} m · ±{live.acc} m</div>}
      </div>
      <button className="btn block mt" disabled={!live || sent} onClick={alert}>
        {sent ? 'Group alerted' : 'Alert the whole group with my location'}
      </button>
    </Modal>
  );
}
