import { useState } from 'react';
import { t, locale } from '../lib/i18n';
import { resort } from '../data/resort';
import { createMeetup } from '../lib/services';
import { store, toast, useStore } from '../lib/store';
import { quickMeetups, type QuickMeetup } from '../lib/meetup';
import { fmtTime } from '../lib/geo';
import { Modal } from './ui';
import { Icon } from './icons';

const QUICK = [15, 30, 45, 60, 90];

function nearestName(lat: number, lng: number) {
  let best = { name: t('Dropped pin', 'Gekozen plek'), d: 250 };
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
  const [title, setTitle] = useState(t('Meet up', 'Afspreken'));
  const [mins, setMins] = useState(30);
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<QuickMeetup | null>(null);
  const quick = preset ? [] : quickMeetups(new Date(), live ?? undefined);

  // one tap sends it; the confirmation keeps an undo for a mis-tap
  const sendQuick = async (q: QuickMeetup) => {
    setBusy(true);
    await createMeetup({ kind: 'meetup', title: q.title, place: q.place, lat: q.pos[0], lng: q.pos[1], at: q.at });
    setBusy(false);
    setSent(q);
  };
  const undo = async () => {
    const s = store.get();
    const m = s.meetups.find((x) => x.by === s.me?.uid && x.at === sent?.at && x.title === sent?.title);
    if (m) await s.backend?.deleteMeetup(m.id);
    setSent(null);
  };

  if (sent)
    return (
      <Modal onClose={onClose}>
        <div className="center" style={{ padding: '10px 0 4px' }}>
          <div className="ico-tile" style={{ margin: '0 auto 12px', color: 'var(--good)' }}>
            <Icon name="check" size={22} />
          </div>
          <h3 style={{ justifyContent: 'center', margin: '0 0 4px' }}>{t('Sent to everyone', 'Naar iedereen gestuurd')}</h3>
          <div className="muted">
            {sent.title} · {sent.place} · {fmtTime(sent.at)}
          </div>
        </div>
        <div className="grid2 mt2">
          <button className="btn" onClick={undo}>
            {t('Undo', 'Ongedaan maken')}
          </button>
          <button className="btn primary" onClick={onClose}>
            {t('Done', 'Klaar')}
          </button>
        </div>
      </Modal>
    );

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
    await createMeetup({ kind: 'meetup', title: title.trim() || t('Meet up', 'Afspreken'), place: spot.name, lat: spot.pos[0], lng: spot.pos[1], at: at(), note: note.trim() || undefined });
    toast('megaphone', t('Sent to everyone', 'Naar iedereen gestuurd'), `${spot.name} ${t('at', 'om')} ${new Date(at()).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`);
    onClose();
  };

  return (
    <Modal onClose={onClose}>
      <h3>{t('New meetup', 'Nieuwe afspraak')}</h3>
      {quick.length > 0 && (
        <div className="field">
          <span>{t('In one tap', 'Met één tik')}</span>
          <div className="quick-meetups">
            {quick.map((q) => (
              <button key={q.title} className="quick-meetup" disabled={busy} onClick={() => sendQuick(q)}>
                <b>{q.title}</b>
                <span className="muted small">
                  {q.place} · {fmtTime(q.at)}
                </span>
              </button>
            ))}
          </div>
          <div className="muted small" style={{ marginTop: 8 }}>{t('Or make your own:', 'Of stel zelf samen:')}</div>
        </div>
      )}
      <label className="field">
        <span>{t('What', 'Wat')}</span>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="chips" style={{ marginBottom: 14 }}>
        {[t('Meet up', 'Afspreken'), t('Lunch', 'Lunch'), t('Après-ski', 'Après-ski'), t('Group photo', 'Groepsfoto'), t('Last run together', 'Laatste afdaling samen')].map((label) => (
          <button key={label} className="chip" onClick={() => setTitle(label)}>
            {label}
          </button>
        ))}
      </div>

      <div className="field">
        <span>{t('Where', 'Waar')}</span>
        <div className="chips">
          {preset && (
            <button className="chip" style={spot?.pos === preset ? sel : undefined} onClick={() => setSpot({ name: nearestName(preset[0], preset[1]), pos: preset })}>
              <Icon name="pin" size={14} /> {t('Picked on map', 'Gekozen op kaart')}
            </button>
          )}
          {live && (
            <button className="chip" style={spot?.name === t('My location', 'Mijn locatie') ? sel : undefined} onClick={() => setSpot({ name: t('My location', 'Mijn locatie'), pos: [live.lat, live.lng] })}>
              <Icon name="locate" size={14} /> {t('My location', 'Mijn locatie')}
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
            <Icon name="map" size={16} /> {t('Pick a spot on the map', 'Kies een plek op de kaart')}
          </button>
        )}
      </div>

      <div className="field">
        <span>{t('When', 'Wanneer')}</span>
        <div className="chips">
          {QUICK.map((m) => (
            <button key={m} className="chip" style={!time && mins === m ? sel : undefined} onClick={() => (setMins(m), setTime(''))}>
              {t(`in ${m} min`, `over ${m} min`)}
            </button>
          ))}
        </div>
        <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} style={{ marginTop: 8 }} />
      </div>

      <label className="field">
        <span>{t('Note (optional)', 'Bericht (optioneel)')}</span>
        <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Table on the terrace, look for the blue hats', 'Tafel op het terras, zoek de blauwe mutsen')} />
      </label>
      <button className="btn primary block" disabled={busy || !spot} onClick={send}>
        <Icon name="megaphone" size={18} /> {t('Notify everyone', 'Iedereen laten weten')}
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
    await createMeetup({ kind: 'sos', title: t('Needs help', 'Hulp nodig'), place: nearestName(live.lat, live.lng), lat: live.lat, lng: live.lng, at: Date.now() });
    setSent(true);
  };
  return (
    <Modal onClose={onClose}>
      <h3>
        <span className="ico-tile" style={{ color: 'var(--bad)', background: 'rgba(248,113,113,.14)' }}>
          <Icon name="alert" size={18} />
        </span>
        {t('Emergency', 'Noodgeval')}
      </h3>
      <p className="muted" style={{ marginTop: -6 }}>
        {t('In a real emergency call mountain rescue first. Then let the group know where you are.', 'Bel bij een echt noodgeval eerst de bergredding. Laat daarna de groep weten waar je bent.')}
      </p>
      <div className="grid2">
        <a className="btn danger" href="tel:140">
          <Icon name="phone" size={16} /> 140 {t('Mountain rescue', 'Bergredding')}
        </a>
        <a className="btn danger" href="tel:112">
          <Icon name="phone" size={16} /> 112 {t('Emergency', 'Alarmnummer')}
        </a>
      </div>
      <div className="card mt">
        <div className="eyebrow">{t('Your position', 'Jouw positie')}</div>
        <div className="num" style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
          {pos ?? t('Start tracking to get a GPS fix', 'Start met meten voor een GPS-positie')}
        </div>
        {live && <div className="muted small">{t('Altitude', 'Hoogte')} ≈ {Math.round(live.alt)} m · ±{live.acc} m</div>}
      </div>
      <button className="btn block mt" disabled={!live || sent} onClick={alert}>
        {sent ? t('Group alerted', 'Groep gewaarschuwd') : t('Alert the whole group with my location', 'Waarschuw de hele groep met mijn locatie')}
      </button>
    </Modal>
  );
}
