import { WalkieFab } from '../components/Walkie';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Seg } from '../components/motion';
import { t, kmh, locale } from '../lib/i18n';
import type L from 'leaflet';
import { MAP_STYLES, MapView, tileUrl } from '../components/MapView';
import type { Mountain3DApi } from '../components/Mountain3D';
import { loadDem, renderRelief } from '../lib/dem';
import { ls } from '../lib/safeStorage';
import { batteryNow } from '../lib/power';
import { lowBatteryTip } from '../lib/lowBattery';
import { useOnline } from '../lib/offline';
import { m } from 'motion/react';

const Mountain3D = lazy(() => import('../components/Mountain3D').then((m) => ({ default: m.Mountain3D })));
import { MeetupForm, SosModal } from '../components/MeetupForm';
import { Icon } from '../components/icons';
import { Avatar, PisteName } from '../components/ui';
import { pisteById, resort } from '../data/resort';
import { fmtKm, haversine } from '../lib/geo';
import { ago, describePlace } from '../lib/place';
import { freshness } from '../lib/live';
import { etaMinutes } from '../lib/meetup';
import { routeTo, type Route } from '../lib/route';
import { liftById } from '../data/resort';
import type { LiveLocation, Meetup } from '../lib/backend/types';
import { speedOn, store, useStore } from '../lib/store';

export function MapScreen() {
  const me = useStore((s) => s.me)!;
  const locations = useStore((s) => s.locations);
  const meetups = useStore((s) => s.meetups);
  const photos = useStore((s) => s.photos);
  const extras = useStore((s) => !!s.settings.extras);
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

  const favs = useStore((s) => s.settings.favs) ?? [];
  const settingsWatch = useStore((s) => s.settings.watch);
  const [favOnly, setFavOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [showRoute, setShowRoute] = useState(false);
  // a meetup pin that was tapped (or opened from its card in Crew): one card at a time
  const [meetSel, setMeetSel] = useState<string | null>(null);
  const meet = meetSel ? meetups.find((x) => x.id === meetSel) : undefined;
  const selectFriend = (uid: string) => (setMeetSel(null), setSelected(uid));
  const selectMeet = (id: string) => (setSelected(null), setMeetSel(id));
  // the way to whoever or wherever is selected, over pistes and lifts (recomputed only when someone moved ~30 m)
  const routeGoal = selected ? locations.find((l) => l.uid === selected) : meet;
  const q = (x?: number) => (x == null ? null : Math.round(x * 3000));
  const route = useMemo(
    () => (live && routeGoal ? routeTo({ lat: live.lat, lng: live.lng, alt: live.alt }, { lat: routeGoal.lat, lng: routeGoal.lng }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q(live?.lat), q(live?.lng), q(routeGoal?.lat), q(routeGoal?.lng), selected, meetSel]
  );
  const drawn = showRoute && route ? route.line : null;
  const drawnRef = useRef(drawn);
  drawnRef.current = drawn;
  useEffect(() => {
    setShowRoute(false);
  }, [selected, meetSel]);
  // 3D: keep the middle of the view above the open card (it covers the bottom half)
  const screenRef = useRef<HTMLDivElement>(null);
  const cardOpen = !!(selected || meet);
  const fitInset = () => {
    const card = screenRef.current?.querySelector('.friend-card');
    const box = screenRef.current?.getBoundingClientRect();
    mountain.current?.setInset(card && box ? Math.max(0, box.bottom - card.getBoundingClientRect().top) : 0);
  };
  useEffect(() => {
    if (view !== '3d') return;
    const id = requestAnimationFrame(fitInset);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardOpen, showRoute, view, selected, meetSel]);
  // "Show on map" on a meetup in Crew: open it here
  const mapMeet = useStore((s) => s.mapMeet);
  useEffect(() => {
    if (!mapMeet) return;
    store.set({ mapMeet: undefined });
    const x = meetups.find((y) => y.id === mapMeet);
    if (!x) return;
    selectMeet(x.id);
    setFollowing(null);
    // 2D: the pin in the upper part, above its card; 3D: the map may still be loading, give it a moment
    const mp = map.current;
    if (view === '2d' && mp) mp.flyTo(mp.unproject(mp.project([x.lat, x.lng], 16).add([0, 160]), 16), 16, { duration: 1.1, easeLinearity: 0.15 });
    else setTimeout(() => focus(x.lat, x.lng), 600);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapMeet]);
  useEffect(() => {
    mountain.current?.showRoute(drawn);
  }, [drawn, view]);
  // showing the way: bring all of it into view, above the friend's card
  const routeKey = drawn ? `${drawn.length}:${drawn[0]}:${drawn[drawn.length - 1]}` : '';
  useEffect(() => {
    if (!drawn) return;
    setFollowing(null);
    if (view === '2d') map.current?.fitBounds(drawn, { paddingTopLeft: [40, 110], paddingBottomRight: [40, 420], maxZoom: 16, duration: 0.9 } as L.FitBoundsOptions);
    else {
      const mid = drawn[Math.floor(drawn.length / 2)];
      mountain.current?.focus(mid[0], mid[1]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, view]);
  // my own dot comes from local GPS even when I'm not sharing
  const everyone = useMemo(() => {
    const others = locations.filter((l) => l.uid !== me.uid && (!favOnly || favs.includes(l.uid)));
    return live ? [...others, { uid: me.uid, name: me.name, color: me.color, lat: live.lat, lng: live.lng, speed: live.v, activity: myActivity, t: live.t }] : others;
  }, [locations, live, me, myActivity, favOnly, favs]);
  const toggleFav = (uid: string) =>
    store.set((s) => {
      const cur = s.settings.favs ?? [];
      return { settings: { ...s.settings, favs: cur.includes(uid) ? cur.filter((x) => x !== uid) : [...cur, uid] } };
    });
  // Follow mode: the locate button locks the map on you, tapping someone locks it on them. The
  // map glides along as they move; dragging the map away lets go (2D one finger, 3D two fingers).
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
    <div className="screen full" ref={screenRef}>
      {view === '2d' ? (
        <MapView
        members={everyone}
        meUid={me.uid}
        meetups={upcoming}
        photos={extras ? photos : []}
        onPhoto={(id) => store.set({ viewPhoto: id })}
        onSelect={(uid) => uid !== me.uid && selectFriend(uid)}
        onMeet={selectMeet}
        pick={pick}
        route={drawn}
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
              api.onUserPan(() => setFollowing(null)); // dragging the map away with two fingers lets go
              api.onSelect((uid) => uid !== me.uid && selectFriend(uid));
              api.onMeet(selectMeet);
              lockedOnce.current = null;
              if (following) setFollowing(following);
              fitInset();
              // the 3D map comes up after the switch: draw the way that was already shown
              const line = drawnRef.current;
              if (line) {
                api.showRoute(line);
                const mid = line[Math.floor(line.length / 2)];
                api.focus(mid[0], mid[1]);
              }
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



      {view === '3d' && <LowBatteryTip below={!online} onSwitch={() => setView('2d')} />}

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
        <WalkieFab />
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

      {selected && (() => {
        const f = friends.find((x) => x.uid === selected) ?? locations.filter((l) => l.uid === selected).map((l) => ({ ...l, dist: live ? haversine(live.lat, live.lng, l.lat, l.lng) : null }))[0];
        return f ? (
          <FriendCard
            f={f}
            fav={favs.includes(f.uid)}
            following={following === f.uid}
            onFollow={() => (following === f.uid ? setFollowing(null) : follow(f.uid))}
            onFav={() => toggleFav(f.uid)}
            extras={extras}
            watched={(settingsWatch ?? []).includes(f.uid)}
            onWatch={() => store.set((s) => ({ settings: { ...s.settings, watch: (s.settings.watch ?? []).includes(f.uid) ? (s.settings.watch ?? []).filter((u) => u !== f.uid) : [...(s.settings.watch ?? []), f.uid] } }))}
            onClose={() => setSelected(null)}
            route={route}
            showRoute={showRoute}
            onRoute={() => setShowRoute((v) => !v)}
          />
        ) : null;
      })()}

      {meet && !selected && <MeetCard m={meet} route={route} showRoute={showRoute} onRoute={() => setShowRoute((v) => !v)} onClose={() => setMeetSel(null)} />}

      <CrewSheet favs={favs} favOnly={favOnly} onFavOnly={setFavOnly} onToggleFav={toggleFav} following={following} friends={friends} visible={share ? (live ? t('You’re visible', 'Je bent zichtbaar') : t('You’re not tracking', 'Je meet niet')) : t('You’re hidden', 'Je bent verborgen')} onFocus={(uid) => (follow(uid), selectFriend(uid))} />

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

/** "live", or how long ago the last position came in, coloured by how fresh it is. */
function Seen({ t: at }: { t: number }) {
  const age = freshness(at);
  return <span className={`seen ${age}`}>{age === 'live' ? t('live', 'live') : ago(at)}</span>;
}

/**
 * Tapping someone on the map: who, where (in words), how far and how long to get there, how
 * fresh the position is, and follow / favourite.
 */
function FriendCard({ f, fav, following, onFollow, onFav, onClose, route, showRoute, onRoute, watched, onWatch, extras }: { f: Friend; fav: boolean; following: boolean; onFollow: () => void; onFav: () => void; onClose: () => void; route: Route | null; showRoute: boolean; onRoute: () => void; watched: boolean; onWatch: () => void; extras: boolean }) {
  const fast = useStore(speedOn);
  const place = describePlace(f.lat, f.lng, f.activity);
  const old = freshness(f.t) !== 'live';
  return (
    <m.div className="card friend-card" role="dialog" aria-label={f.name} initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', bounce: 0.15, visualDuration: 0.3 }}>
      <div className="flex" style={{ gap: 12, alignItems: 'flex-start' }}>
        <Avatar uid={f.uid} name={f.name} color={f.color} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="flex" style={{ gap: 8 }}>
            <b style={{ fontSize: 17 }}>{f.name}</b>
            <Seen t={f.t} />
          </div>
          <div className="muted small flex" style={{ gap: 6, marginTop: 2 }}>
            {place.piste && <PisteName id={place.piste} size="sm" />}
            {old ? `${t('Last seen', 'Laatst gezien')}: ` : ''}
            {place.text}
            {!old && f.activity === 'ski' && fast ? ` · ${Math.round(f.speed * 3.6)} ${kmh()}` : ''}
          </div>
          {f.dist != null && (
            <div className="small" style={{ marginTop: 4, fontWeight: 600 }}>
              {f.dist > 1000 ? `${fmtKm(f.dist)} km` : `${Math.round(f.dist / 10) * 10} m`} {t('from you', 'van je af')}
              {/* a walking/skiing time only means something on the same mountain */}
              {f.dist <= 15_000 ? ` · ~${Math.max(1, route ? Math.round(route.seconds / 60) : etaMinutes(f.dist))} min` : ''}
            </div>
          )}
          {route && route.steps.length > 0 && <RouteSteps route={route} />}
        </div>
        <button className="icon-btn" aria-label={t('Close', 'Sluiten')} onClick={onClose} style={{ width: 36, height: 36 }}>
          <Icon name="close" size={16} />
        </button>
      </div>
      {!showRoute && (
      <div className="grid2" style={{ marginTop: 12 }}>
        <button className={`btn ${following ? '' : 'primary'}`} onClick={onFollow}>
          <Icon name="locate" size={16} /> {following ? t('Stop following', 'Stop volgen') : t('Follow', 'Volgen')}
        </button>
        <button className={`btn ${fav ? 'fav-on' : ''}`} onClick={onFav} aria-pressed={fav}>
          <Icon name="heart" size={16} /> {fav ? t('Favourite', 'Favoriet') : t('Add favourite', 'Favoriet maken')}
        </button>
      </div>
      )}
      {route && route.steps.length > 0 && (
        <button className={`btn sm block ${showRoute ? 'route-on' : ''}`} style={{ marginTop: 8 }} onClick={onRoute} aria-pressed={showRoute}>
          <Icon name="compass" size={15} /> {showRoute ? t('Hide the way', 'Verberg de route') : t('Show the way there', 'Toon de route erheen')}
        </button>
      )}
      {!showRoute && extras && (
        <button className={`btn sm block ${watched ? 'route-on' : 'ghost'}`} style={{ marginTop: 6 }} onClick={onWatch} aria-pressed={watched}>
          <Icon name="bell" size={15} /> {watched ? t(`Keeping an eye on ${f.name.split(' ')[0]}`, `Je houdt ${f.name.split(' ')[0]} in de gaten`) : t('Warn me if far away', 'Waarschuw als ver weg')}
        </button>
      )}
      {!showRoute && (
        <button className="btn sm ghost block" style={{ marginTop: 6 }} onClick={() => store.set({ overlay: { kind: 'compare', uid: f.uid } })}>
          <Icon name="chart" size={15} /> {t(`Compare with ${f.name.split(' ')[0]}`, `Vergelijk met ${f.name.split(' ')[0]}`)}
        </button>
      )}
    </m.div>
  );
}

/** The way there as a row: piste badges and lift names. */
function RouteSteps({ route }: { route: Route }) {
  return (
    <div className="route-steps small" aria-label={t('The way there', 'De weg erheen')}>
      {route.steps.slice(0, 5).map((s, i) => (
        <span key={i} className="route-step">
          {i > 0 && <span className="muted" aria-hidden="true">›</span>}
          {s.kind === 'lift' ? (
            <span className="flex" style={{ gap: 4 }}>
              <Icon name="lift" size={14} /> {liftById.get(s.id)?.name ?? ''}
            </span>
          ) : (
            <PisteName id={s.id} size="sm" />
          )}
        </span>
      ))}
      {route.steps.length > 5 && <span className="muted">…</span>}
    </div>
  );
}

/** Tapping a meetup pin: what, where, when, and the way there with when to leave. */
function MeetCard({ m: x, route, showRoute, onRoute, onClose }: { m: Meetup; route: Route | null; showRoute: boolean; onRoute: () => void; onClose: () => void }) {
  const live = useStore((s) => s.live);
  const sos = x.kind === 'sos';
  const mins = Math.round((x.at - Date.now()) / 60_000);
  const dist = live ? haversine(live.lat, live.lng, x.lat, x.lng) : null;
  const need = route ? Math.max(1, Math.round(route.seconds / 60)) : dist != null ? etaMinutes(dist) : null;
  const spare = need != null ? mins - need : null;
  const time = new Date(x.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return (
    <m.div className="card friend-card" role="dialog" aria-label={x.title} initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', bounce: 0.15, visualDuration: 0.3 }}>
      <div className="flex" style={{ gap: 12, alignItems: 'flex-start' }}>
        <div className={`meet-pin ${sos ? 'sos' : ''}`} style={{ animation: 'none', flex: 'none' }} aria-hidden="true">
          <Icon name={sos ? 'alert' : 'users'} size={14} color={sos ? '#fff' : '#06162f'} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b style={{ fontSize: 17 }}>{sos ? t(`${x.byName} needs help`, `${x.byName} heeft hulp nodig`) : x.title}</b>
          <div className="muted small" style={{ marginTop: 2 }}>
            {x.place} · {time} · {t('by', 'door')} {x.byName}
          </div>
          {dist != null && (
            <div className="small flex" style={{ marginTop: 4, fontWeight: 600, gap: 8, flexWrap: 'wrap' }}>
              <span>
                {dist > 1000 ? `${fmtKm(dist)} km` : `${Math.round(dist / 10) * 10} m`}
                {dist <= 15_000 && need != null ? ` · ~${need} min` : ''}
              </span>
              {!sos && spare != null && mins > 0 && spare <= 45 && dist <= 15_000 && (
                <span className={`pill ${spare < 0 ? 'bad' : spare <= 3 ? 'warn' : 'good'}`}>
                  {spare < 0 ? t(`~${-spare} min late`, `~${-spare} min te laat`) : spare <= 3 ? t('Leave now', 'Vertrek nu') : t(`Leave in ${spare} min`, `Vertrek over ${spare} min`)}
                </span>
              )}
            </div>
          )}
          {route && route.steps.length > 0 && <RouteSteps route={route} />}
        </div>
        <button className="icon-btn" aria-label={t('Close', 'Sluiten')} onClick={onClose} style={{ width: 36, height: 36 }}>
          <Icon name="close" size={16} />
        </button>
      </div>
      {route && route.steps.length > 0 && (
        <button className={`btn sm block ${showRoute ? 'route-on' : 'primary'}`} style={{ marginTop: 12 }} onClick={onRoute} aria-pressed={showRoute}>
          <Icon name="compass" size={15} /> {showRoute ? t('Hide the way', 'Verberg de route') : t('Show the way there', 'Toon de route erheen')}
        </button>
      )}
    </m.div>
  );
}

/**
 * The crew under the map. Folded: a row of faces with where each person is. Pulled up: a
 * searchable list (a group of 50 doesn't fit in a row), nearest first.
 */
function CrewSheet({ friends, visible, onFocus, following, favs, favOnly, onFavOnly, onToggleFav }: { friends: Friend[]; visible: string; onFocus: (uid: string) => void; following: string | null; favs: string[]; favOnly: boolean; onFavOnly: (on: boolean) => void; onToggleFav: (uid: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const drag = useSheetDrag(open, setOpen);
  const fast = useStore(speedOn);
  // favourites first, then nearest
  const rows = useMemo(
    () => friends.map((f) => ({ ...f, place: describePlace(f.lat, f.lng, f.activity) })).sort((a, b) => Number(favs.includes(b.uid)) - Number(favs.includes(a.uid))),
    [friends, favs]
  );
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
          {favs.length > 0 && (
            <button className={`chip fav-filter ${favOnly ? 'on' : ''}`} onClick={() => onFavOnly(!favOnly)} aria-pressed={favOnly}>
              <Icon name="heart" size={14} /> {favOnly ? t('Favourites', 'Favorieten') : t('Everyone', 'Iedereen')}
            </button>
          )}
          {rows.length === 0 && <span className="muted small">{t('Nobody is on the mountain yet.', 'Nog niemand op de berg.')}</span>}
          {rows.map((f) => (
            <m.button layout="position" transition={{ type: 'spring', stiffness: 380, damping: 34 }} key={f.uid} className={`crew-chip ${following === f.uid ? 'following' : ''} ${freshness(f.t)}`} onClick={() => go(f)}>
              <Avatar uid={f.uid} name={f.name} color={f.color} />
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
            <m.button layout="position" transition={{ type: 'spring', stiffness: 380, damping: 34 }} key={f.uid} className={`list-item ${following === f.uid ? 'following' : ''} ${freshness(f.t)}`} onClick={() => go(f)}>
              <Avatar uid={f.uid} name={f.name} color={f.color} />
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
                <Seen t={f.t} />
              </span>
              <span
                role="button"
                tabIndex={0}
                className={`fav-star ${favs.includes(f.uid) ? 'on' : ''}`}
                aria-label={favs.includes(f.uid) ? t('Remove favourite', 'Geen favoriet meer') : t('Make favourite', 'Favoriet maken')}
                aria-pressed={favs.includes(f.uid)}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFav(f.uid);
                }}
              >
                <Icon name="heart" size={18} />
              </span>
            </m.button>
          ))}
          {!shown.length && <div className="empty small">{rows.length ? t('Nobody by that name', 'Niemand met die naam') : t('Nobody is on the mountain yet.', 'Nog niemand op de berg.')}</div>}
        </div>
      )}
    </div>
  );
}

/**
 * Below 50% and not charging: the 3D map is the hungriest part of the app (the graphics chip works
 * for every frame), the 2D map shows the same crew and pistes for much less. Once a day.
 */
function LowBatteryTip({ onSwitch, below }: { onSwitch: () => void; below?: boolean }) {
  const [level, setLevel] = useState<number | null>(null);
  const [gone, setGone] = useState(() => ls.get('mami.lowBattery2d') === new Date().toDateString());
  useEffect(() => {
    let alive = true;
    const check = () =>
      document.visibilityState === 'visible' &&
      void batteryNow().then((b) => alive && setLevel(b && lowBatteryTip(b) ? b.level : null));
    check();
    const id = setInterval(check, 120_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  if (gone || level == null) return null;
  const hide = () => {
    ls.set('mami.lowBattery2d', new Date().toDateString());
    setGone(true);
  };
  return (
    <div className={`lowbat-tip ${below ? 'below' : ''}`} role="status">
      <Icon name="bolt" size={16} />
      <span className="grow">
        <b>{level}%</b> · {t('the 2D map uses much less battery', 'de 2D-kaart gebruikt veel minder batterij')}
      </span>
      <button
        className="btn sm primary"
        onClick={() => {
          hide();
          onSwitch();
        }}
      >
        {t('Use 2D', 'Naar 2D')}
      </button>
      <button className="icon-btn sm" aria-label={t('Not now', 'Nu niet')} onClick={hide}>
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
