import { useMemo, useRef, useState } from 'react';
import type L from 'leaflet';
import { MapView, TILES, type BaseLayer } from '../components/MapView';
import { MeetupForm, SosModal } from '../components/MeetupForm';
import { Icon, IconLayers, IconLocate, IconPlus } from '../components/icons';
import { Avatar } from '../components/ui';
import { resort } from '../data/resort';
import { haversine } from '../lib/geo';
import { useStore } from '../lib/store';
import type { Activity } from '../lib/tracker/types';

const BASES: BaseLayer[] = ['terrain', 'satellite', 'dark'];

export function MapScreen() {
  const me = useStore((s) => s.me)!;
  const locations = useStore((s) => s.locations);
  const meetups = useStore((s) => s.meetups);
  const live = useStore((s) => s.live);
  const myActivity = useStore((s) => s.activity);
  const share = useStore((s) => s.settings.shareLocation);
  const [filter, setFilter] = useState<Activity | 'all'>('all');
  const [base, setBase] = useState<BaseLayer>('terrain');
  const [snow, setSnow] = useState(resort.source === 'approximate');
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pick, setPick] = useState<[number, number] | null>(null);
  const [form, setForm] = useState(false);
  const [sos, setSos] = useState(false);
  const map = useRef<L.Map | null>(null);

  // my own dot comes from local GPS even when not sharing
  const everyone = useMemo(() => {
    const others = locations.filter((l) => l.uid !== me.uid);
    return live ? [...others, { uid: me.uid, name: me.name, color: me.color, lat: live.lat, lng: live.lng, speed: live.v, activity: myActivity, t: live.t }] : others;
  }, [locations, live, me, myActivity]);
  const shown = filter === 'all' ? everyone : everyone.filter((l) => l.activity === filter || l.uid === me.uid);
  const counts = { ski: 0, lift: 0, idle: 0 };
  for (const l of everyone) if (l.uid !== me.uid) counts[l.activity]++;
  const upcoming = meetups.filter((m) => m.at > Date.now() - 30 * 60_000);

  const sorted = everyone
    .filter((l) => l.uid !== me.uid)
    .map((l) => ({ ...l, dist: live ? haversine(live.lat, live.lng, l.lat, l.lng) : null }))
    .sort((a, b) => (a.dist ?? 0) - (b.dist ?? 0) || a.name.localeCompare(b.name));

  return (
    <div className="screen full">
      <MapView
        base={base}
        snowOverlay={snow}
        members={shown}
        meUid={me.uid}
        meetups={upcoming}
        pick={pick}
        onReady={(m) => (map.current = m)}
        onPick={
          picking
            ? (lat, lng) => {
                setPick([lat, lng]);
                setPicking(false);
                setForm(true);
              }
            : undefined
        }
      />

      <div className="map-overlay-top">
        <div className="chips" style={{ flex: 1 }}>
          {(
            [
              ['all', 'users', `All ${everyone.filter((l) => l.uid !== me.uid).length}`],
              ['ski', 'ski', `${counts.ski}`],
              ['lift', 'lift', `${counts.lift}`],
              ['idle', 'pause', `${counts.idle}`]
            ] as const
          ).map(([k, icon, label]) => (
            <button key={k} className={`chip ${filter === k ? 'on' : ''}`} onClick={() => setFilter(k)} aria-label={k === 'all' ? 'Everyone' : k === 'ski' ? 'Skiing' : k === 'lift' ? 'On a lift' : 'Paused'}>
              <Icon name={icon} size={15} />
              <span className="num" style={{ fontSize: 14 }}>{label}</span>
            </button>
          ))}
        </div>
        <button className="icon-btn sos" aria-label="Emergency" onClick={() => setSos(true)}>
          SOS
        </button>
      </div>

      {picking && (
        <div style={{ position: 'absolute', top: 'calc(64px + var(--safe-t))', left: 12, right: 12, zIndex: 500 }} className="toast">
          <div className="ico">
            <Icon name="pin" size={18} />
          </div>
          <div className="grow">
            <b>Tap the map to choose the meetup spot</b>
          </div>
          <button className="chip" onClick={() => setPicking(false)}>
            Cancel
          </button>
        </div>
      )}

      <div className="map-overlay-right">
        {TILES && (<button
          className="icon-btn"
          aria-label="Map style"
          onClick={() => {
            const i = BASES.indexOf(base);
            if (i === BASES.length - 1) setSnow((s) => !s);
            setBase(BASES[(i + 1) % BASES.length]);
          }}
        >
          <IconLayers />
        </button>)}
        <button
          className="icon-btn"
          aria-label="My location"
          onClick={() => (live ? map.current?.flyTo([live.lat, live.lng], 16) : map.current?.flyToBounds(resort.bounds))}
        >
          <IconLocate />
        </button>
        <button className="icon-btn accent" aria-label="New meetup" onClick={() => setForm(true)}>
          <IconPlus />
        </button>
      </div>

      <div className="sheet" style={{ maxHeight: open ? '55%' : 118 }}>
        <button className="grab" onClick={() => setOpen((o) => !o)} aria-label="Expand" />
        <button className="between" onClick={() => setOpen((o) => !o)} style={{ width: '100%', textAlign: 'left' }}>
          <div>
            <b>{counts.ski + counts.lift + counts.idle} friends on the mountain</b>
            <div className="muted small">{share ? (live ? 'You’re visible to the group' : 'Start tracking to appear on the map') : 'Location sharing is off, so you’re hidden'}</div>
          </div>
          <span className="chip">{open ? 'Hide' : 'List'}</span>
        </button>
        {open && (
          <div className="scroll mt">
            {sorted.map((l) => (
              <button
                key={l.uid}
                className="list-item"
                style={{ width: '100%', textAlign: 'left' }}
                onClick={() => {
                  map.current?.flyTo([l.lat, l.lng], 16);
                  setOpen(false);
                }}
              >
                <Avatar name={l.name} color={l.color} />
                <div className="grow" style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700 }}>{l.name}</div>
                  <div className="muted small">
                    {l.activity === 'ski' ? `Skiing · ${Math.round(l.speed * 3.6)} km/h` : l.activity === 'lift' ? 'On a lift' : 'Taking a break'}
                  </div>
                </div>
                {l.dist != null && <div className="muted small num">{l.dist > 1000 ? `${(l.dist / 1000).toFixed(1)} km` : `${Math.round(l.dist)} m`}</div>}
              </button>
            ))}
          </div>
        )}
      </div>

      {form && (
        <MeetupForm
          at={pick ?? undefined}
          onClose={() => {
            setForm(false);
            setPick(null);
          }}
          onPickOnMap={() => {
            setForm(false);
            setPicking(true);
          }}
        />
      )}
      {sos && <SosModal onClose={() => setSos(false)} />}
    </div>
  );
}
