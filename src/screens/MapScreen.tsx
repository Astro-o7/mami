import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Seg } from '../components/motion';
import { t, kmh } from '../lib/i18n';
import type L from 'leaflet';
import { MAP_STYLES, MapView, tileUrl } from '../components/MapView';
import type { Mountain3DApi } from '../components/Mountain3D';
import { loadDem, renderRelief } from '../lib/dem';
import { ls } from '../lib/safeStorage';
import { useOnline } from '../lib/offline';
import { m } from 'motion/react';

const Mountain3D = lazy(() => import('../components/Mountain3D').then((m) => ({ default: m.Mountain3D })));
import { MeetupForm, SosModal } from '../components/MeetupForm';
import { Icon } from '../components/icons';
import { Avatar, PisteName } from '../components/ui';
import { pisteById, resort } from '../data/resort';
import { fmtKm, haversine } from '../lib/geo';
import { ago, describePlace } from '../lib/place';
import type { LiveLocation } from '../lib/backend/types';
import { speedOn, store, useStore } from '../lib/store';

export function MapScreen() {
  const me = useStore((s) => s.me)!;
  const locations = useStore((s) => s.locations);
  const meetups = useStore((s) => s.meetups);
  const photos = useStore((s) => s.photos);
  const live = useStore((s) => s.live);
  const myActivity = useStore((s) => s.activity);
  const share = useStore((s) => s.settings.shareLocation);
  const mapStyle = useStore((s) => s.settings.mapStyle) ?? 'snow';
  const graphics = useStore((s) => s.settings.graphics) ?? 'balanced';
  const [layersOpen, setLayersOpen] = useState(false);
  const online = useOnline();
  const [view, setViewRaw] = useState<'2d' | '3d'>(() => (ls.get('mami.mapView') === '2d' ? '2d' : '3d'));
  const setView = (v: '2d' | '3d') => {
    ls.set('mami.mapView', v);
    setViewRaw(v);
  };
  const mountain = useRef<Mountain3DApi | null>(null);
  const [relief, setRelief] = useState<string | null>(null);
  useEffect(() => {
    if (layersOpen) loadDem().then((d) => d && setRelief(renderRelief(d)));
  }, [layersOpen]);
  const focus = (lat: number, lng: number) => (view === '3d' ? mountain.current?.focus(lat, lng) : map.current?.flyTo([lat, lng], 16, { duration: 1.1, easeLinearity: 0.15 }));
  const [picking, setPicking] = useState(false);
  const [pick, setPick] = useState<[number, number] | null>(null);
  const [form, setForm] = useState(false);
  const [sos, setSos] = useState(false);
  const map = useRef<L.Map | null>(null);

  // my own dot comes from local GPS even when I'm not sharing
  const everyone = useMemo(() => {
    const others = locations.filter((l) => l.uid !== me.uid);
    return live ? [...others, { uid: me.uid, name: me.name, color: me.color, lat: live.lat, lng: live.lng, speed: live.v, activity: myActivity, t: live.t }] : others;
  }, [locations, live, me, myActivity]);
  // Follow mode: the locate button locks the map on you, tapping someone locks it on them. The
  // map glides along as they move; moving the map yourself with one finger lets go.
  const [following, setFollowing] = useState<string | null>(null);
  const target = following ? everyone.find((l) => l.uid === following) : undefined;
  const lockedOnce = useRef<string | null>(null);
  useEffect(() => {
    // while following, a pinch zooms around the person instead of where the fingers are
    if (map.current) map.current.options.touchZoom = following ? 'center' : true;
    if (!following) {
      lockedOnce.current = null;
      return;
    }
    if (!target) return setFollowing(null); // they left the map
    if (lockedOnce.current !== following) {
      lockedOnce.current = following;
      focus(target.lat, target.lng); // the first lock flies there
      return;
    }
    if (view === '3d') mountain.current?.glide(target.lat, target.lng);
    else map.current?.panTo([target.lat, target.lng], { animate: true, duration: 1, easeLinearity: 0.25, noMoveStart: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [following, target?.lat, target?.lng]);
  // switching 2D/3D: lock again on the new map
  useEffect(() => {
    lockedOnce.current = null;
    const id = following;
    if (id) setTimeout(() => setFollowing((f) => (f === id ? id : f)), 0);
  }, [view]);
  // the 3D controls changed once (one finger moves, two turn): say so the first few times
  const [hint, setHint] = useState(() => view === '3d' && Number(ls.get('mami.hint3d') ?? 0) < 3);
  useEffect(() => {
    if (!hint) return;
    ls.set('mami.hint3d', String(Number(ls.get('mami.hint3d') ?? 0) + 1));
    const id = setTimeout(() => setHint(false), 5000);
    return () => clearTimeout(id);
  }, [hint]);
  const follow = (uid: string) => {
    lockedOnce.current = null;
    setFollowing(uid);
  };

  const upcoming = meetups.filter((m) => m.at > Date.now() - 30 * 60_000);
  const friends = everyone
    .filter((l) => l.uid !== me.uid)
    .map((l) => ({ ...l, dist: live ? haversine(live.lat, live.lng, l.lat, l.lng) : null }))
    .sort((a, b) => (a.dist ?? 0) - (b.dist ?? 0) || a.name.localeCompare(b.name));

  return (
    <div className="screen full">
      {view === '2d' ? (
        <MapView
        members={everyone}
        meUid={me.uid}
        meetups={upcoming}
        photos={photos}
        onPhoto={(id) => store.set({ viewPhoto: id })}
        pick={pick}
        onReady={(m) => {
          map.current = m;
          m.on('dragstart', () => setFollowing(null)); // panning away lets go
        }}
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
      ) : (
        <Suspense fallback={<div className="map" />}>
          <Mountain3D
            key={graphics}
            members={everyone}
            meUid={me.uid}
            meetups={upcoming}
            onReady={(api) => {
              mountain.current = api;
              api.onUserPan(() => setFollowing(null)); // moving the map yourself lets go
              lockedOnce.current = null;
              if (following) setFollowing(following);
            }}
          />
        </Suspense>
      )}

      <div className="map-overlay-top" style={{ justifyContent: 'space-between' }}>
        <Seg className="view-toggle" role="tablist" aria-label={t('Map view', 'Kaartweergave')}>
          <button className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}>
            3D
          </button>
          <button className={view === '2d' ? 'on' : ''} onClick={() => setView('2d')}>
            2D
          </button>
        </Seg>
        <button className="icon-btn sos" aria-label={t('Emergency', 'Noodgeval')} onClick={() => setSos(true)}>
          SOS
        </button>
      </div>


      {hint && view === '3d' && (
        <m.div className="gesture-hint" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.6, duration: 0.3 }}>
          {t('1 finger moves · 2 fingers turn and zoom', '1 vinger verschuift · 2 vingers draaien en zoomen')}
        </m.div>
      )}

      {!online && (
        <div className="offline-pill" role="status" >
          <Icon name="noSignal" size={15} /> {t('No reception: the map still works', 'Geen bereik: de kaart werkt gewoon')}
        </div>
      )}

      {picking && (
        <div style={{ position: 'absolute', top: 'calc(64px + var(--safe-t))', left: 12, right: 12, zIndex: 500 }} className="toast">
          <div className="ico">
            <Icon name="pin" size={18} />
          </div>
          <div style={{ flex: 1 }}>
            <b>{t('Tap the map where you want to meet', 'Tik op de kaart waar je wilt afspreken')}</b>
          </div>
          <button className="chip" onClick={() => setPicking(false)}>
            {t('Cancel', 'Annuleer')}
          </button>
        </div>
      )}

      <div className="map-overlay-right">
        {view === '2d' && (
          <button className="icon-btn" aria-label={t('Map style', 'Kaartstijl')} onClick={() => setLayersOpen((o) => !o)}>
            <Icon name="layers" />
          </button>
        )}
        <button
          className={`icon-btn ${following === me.uid ? 'following' : ''}`}
          aria-label={t('Follow me', 'Volg mij')}
          aria-pressed={following === me.uid}
          onClick={() => (live ? (following === me.uid ? setFollowing(null) : follow(me.uid)) : view === '3d' ? mountain.current?.reset() : map.current?.flyToBounds(resort.bounds, { duration: 1.1, easeLinearity: 0.15 }))}
        >
          <Icon name="locate" />
        </button>
        <button className="icon-btn accent" aria-label={t('New meetup', 'Nieuwe afspraak')} onClick={() => setForm(true)}>
          <Icon name="plus" />
        </button>
      </div>

      {layersOpen && view === '2d' && (
        <div className="layer-picker" role="dialog" aria-label={t('Map style', 'Kaartstijl')}>
          <div className="between" style={{ marginBottom: 10 }}>
            <b>{t('Map style', 'Kaartstijl')}</b>
            <button aria-label={t('Close', 'Sluiten')} onClick={() => setLayersOpen(false)}>
              <Icon name="close" size={18} />
            </button>
          </div>
          <div className="layer-options">
            {MAP_STYLES.map((m) => (
              <button
                key={m.id}
                className={mapStyle === m.id ? 'on' : ''}
                onClick={() => {
                  store.set((s) => ({ settings: { ...s.settings, mapStyle: m.id } }));
                  setLayersOpen(false);
                }}
              >
                <img src={m.id === 'mami' ? relief ?? '' : tileUrl(m.id, 14, 8773, 5771)} alt="" />
                <span>{t(...m.label)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <CrewSheet following={following} friends={friends} visible={share ? (live ? t('You’re visible', 'Je bent zichtbaar') : t('You’re not tracking', 'Je meet niet')) : t('You’re hidden', 'Je bent verborgen')} onFocus={follow} />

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

/**
 * Drag the sheet up and down with your finger; it follows along and settles open or folded
 * depending on where you let go and how fast you flicked. A plain tap still toggles.
 */
function useSheetDrag(open: boolean, setOpen: (o: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const folded = useRef(150);
  const g = useRef<{ id: number; y0: number; h0: number; moved: boolean; y: number; t: number; v: number } | null>(null);
  const dragged = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (el && !open && !el.style.height) folded.current = el.offsetHeight;
  });

  const maxH = () => (ref.current?.parentElement?.clientHeight ?? 700) * 0.72;
  const settle = (el: HTMLDivElement, toOpen: boolean) => {
    // the open sheet is only as tall as the list, so measure where it will rest
    const from = el.style.height;
    el.style.height = '';
    const openH = el.offsetHeight;
    el.style.height = from;
    void el.offsetHeight;
    el.style.transition = 'height 0.26s cubic-bezier(0.2, 0.9, 0.3, 1)';
    el.style.height = `${toOpen ? openH : folded.current}px`;
    const done = () => {
      el.removeEventListener('transitionend', done);
      el.style.transition = '';
      el.style.height = '';
      setOpen(toOpen);
    };
    el.addEventListener('transitionend', done);
    setTimeout(done, 320);
  };

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      const el = ref.current;
      if (!el || (e.pointerType === 'mouse' && e.button !== 0)) return;
      // folded, the whole sheet is a handle; open, only the header is (the list scrolls)
      if (open && !(e.target as HTMLElement).closest('.sheet-head')) return;
      g.current = { id: e.pointerId, y0: e.clientY, h0: el.offsetHeight, moved: false, y: e.clientY, t: e.timeStamp, v: 0 };
      dragged.current = false;
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = g.current;
      const el = ref.current;
      if (!d || !el || d.id !== e.pointerId) return;
      const dy = d.y0 - e.clientY;
      if (!d.moved) {
        if (Math.abs(dy) < 8) return;
        d.moved = dragged.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        el.style.transition = 'none';
        if (!open) setOpen(true); // show the list while it grows
      }
      el.style.height = `${Math.max(folded.current * 0.8, Math.min(maxH(), d.h0 + dy))}px`;
      const dt = e.timeStamp - d.t;
      if (dt > 0) d.v = 0.7 * ((d.y - e.clientY) / dt) + 0.3 * d.v;
      d.y = e.clientY;
      d.t = e.timeStamp;
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = g.current;
      const el = ref.current;
      g.current = null;
      if (!d?.moved || !el) return;
      const h = el.offsetHeight;
      const toOpen = Math.abs(d.v) > 0.4 ? d.v > 0 : h > (folded.current + maxH()) / 2;
      settle(el, toOpen);
      e.preventDefault();
    },
    onPointerCancel: (e: React.PointerEvent) => handlers.onPointerUp(e)
  };

  // a drag ends with a click on whatever was under the finger; that's not a tap
  const swallowClick = (e: React.MouseEvent) => {
    if (dragged.current) {
      dragged.current = false;
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return { ref, handlers, swallowClick };
}

type Friend = LiveLocation & { dist: number | null };
const STALE = 10 * 60_000;

/**
 * The crew under the map. Folded: a row of faces with where each person is. Pulled up: a
 * searchable list (a group of 50 doesn't fit in a row), nearest first.
 */
function CrewSheet({ friends, visible, onFocus, following }: { friends: Friend[]; visible: string; onFocus: (uid: string) => void; following: string | null }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const drag = useSheetDrag(open, setOpen);
  const fast = useStore(speedOn);
  const rows = useMemo(() => friends.map((f) => ({ ...f, place: describePlace(f.lat, f.lng, f.activity) })), [friends]);
  const shown = rows.filter((f) => f.name.toLowerCase().includes(q.trim().toLowerCase()));
  const dist = (m: number | null) => (m == null ? '' : m > 1000 ? `${fmtKm(m)} km` : `${Math.round(m / 10) * 10} m`);
  const go = (f: Friend) => {
    setOpen(false);
    onFocus(f.uid);
  };

  return (
    <div className={`sheet crew-sheet ${open ? 'open' : ''}`} ref={drag.ref} {...drag.handlers} onClickCapture={drag.swallowClick}>
      <button className="sheet-head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="grab" aria-hidden="true" />
        <span className="between" style={{ width: '100%' }}>
          <b>
            {t('Your crew', 'Je crew')} <span className="muted" style={{ fontWeight: 500 }}>· {rows.length} {t('on the mountain', 'op de berg')}</span>
          </b>
          <span className="muted small">{open ? t('Close', 'Sluiten') : visible}</span>
        </span>
      </button>

      {!open && (
        <div className="chips" style={{ padding: '0 16px', gap: 8 }}>
          {rows.length === 0 && <span className="muted small">{t('Nobody is on the mountain yet.', 'Nog niemand op de berg.')}</span>}
          {rows.map((f) => (
            <m.button layout="position" transition={{ type: 'spring', stiffness: 380, damping: 34 }} key={f.uid} className={`crew-chip ${following === f.uid ? 'following' : ''}`} onClick={() => go(f)} style={Date.now() - f.t > STALE ? { opacity: 0.55 } : undefined}>
              <Avatar name={f.name} color={f.color} />
              <span style={{ display: 'grid', textAlign: 'left' }}>
                <b>{f.name.split(' ')[0]}</b>
                <span className="muted">{f.place.piste ? `${pisteById.get(f.place.piste)?.nick ?? pisteById.get(f.place.piste)?.label} · ` : ''}{f.place.text.replace(/^(In de |In the |Bij |At )/, '')}</span>
              </span>
            </m.button>
          ))}
        </div>
      )}

      {open && (
        <div className="scroll" style={{ padding: '0 16px' }}>
          {rows.length > 6 && (
            <input className="input" placeholder={t('Search the crew', 'Zoek in de crew')} value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 6 }} aria-label={t('Search the crew', 'Zoek in de crew')} />
          )}
          {shown.map((f) => (
            <m.button layout="position" transition={{ type: 'spring', stiffness: 380, damping: 34 }} key={f.uid} className={`list-item ${following === f.uid ? 'following' : ''}`} onClick={() => go(f)} style={Date.now() - f.t > STALE ? { opacity: 0.55 } : undefined}>
              <Avatar name={f.name} color={f.color} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ display: 'block' }}>{f.name}</b>
                <span className="muted small flex" style={{ gap: 6 }}>
                  {f.place.piste && <PisteName id={f.place.piste} size="sm" />}
                  {f.place.text}
                  {f.activity === 'ski' && fast ? ` · ${Math.round(f.speed * 3.6)} ${kmh()}` : ''}
                </span>
              </span>
              <span style={{ textAlign: 'right' }}>
                <span className="num" style={{ display: 'block', fontWeight: 600 }}>{dist(f.dist)}</span>
                <span className="muted small">{ago(f.t)}</span>
              </span>
            </m.button>
          ))}
          {!shown.length && <div className="empty small">{rows.length ? t('Nobody by that name', 'Niemand met die naam') : t('Nobody is on the mountain yet.', 'Nog niemand op de berg.')}</div>}
        </div>
      )}
    </div>
  );
}
