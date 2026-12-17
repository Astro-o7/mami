import { useEffect, useRef } from 'react';
import { t, locale } from '../lib/i18n';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { difficultyColor, PARK_LINE, pisteLines as linesOf, resort, SHARED_SIGNS, SIGN_MIN_M, pisteTitle } from '../data/resort';
import { pathLength, pointAlong } from '../lib/geo';
import type { LiveLocation, Meetup, Photo } from '../lib/backend/types';
import type { TrackPoint } from '../lib/tracker/types';
import { store, useStore, type MapStyle } from '../lib/store';
import { photoOf } from '../lib/avatar';
import { freshness, glideMs } from '../lib/live';
import { loadDem, renderRelief } from '../lib/dem';
import { iconHtml, POI_ICON } from './icons';

// Background tiles for Zettersfeld ship with the app (public/tiles/<style>, fetched by the
// map-data workflow), so every style works offline on the mountain.
export const MAP_STYLES: { id: MapStyle; label: [string, string]; ext: string; attribution: string }[] = [
  { id: 'mami', label: ['Mami', 'Mami'], ext: '', attribution: 'Relief from AWS Terrain Tiles' },
  { id: 'snow', label: ['Snow', 'Sneeuw'], ext: 'jpg', attribution: 'Relief © Esri' },
  { id: 'topo', label: ['Terrain', 'Terrein'], ext: 'png', attribution: '© OpenStreetMap contributors, SRTM · © OpenTopoMap (CC-BY-SA)' },
  { id: 'satellite', label: ['Satellite', 'Satelliet'], ext: 'jpg', attribution: 'Imagery © Esri' }
];
const TILE_BOUNDS = L.latLngBounds([46.832, 12.73], [46.892, 12.812]);
const MAX_NATIVE = import.meta.env.VITE_EMBED === '1' ? 15 : 16;
export const tileUrl = (style: MapStyle, z: number, x: number, y: number) => `${import.meta.env.BASE_URL}tiles/${style}/${z}/${x}/${y}.${MAP_STYLES.find((m) => m.id === style)!.ext}`;
/** Below this zoom the map stays calm: no piste numbers or lift names. */
const LABEL_ZOOM = 15;

const GREY = '#6b7a99';

/** Speed → colour ramp used for recorded tracks (slow ice blue → fast hot pink). */
export function speedColor(ms: number) {
  const k = Math.min(1, (ms * 3.6) / 70);
  const stops = [
    [124, 196, 255],
    [123, 224, 181],
    [255, 200, 87],
    [255, 107, 107],
    [255, 79, 163]
  ];
  const f = k * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(f));
  const t = f - i;
  const c = stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export interface MapViewProps {
  /** colour only these pistes; the rest turn grey (the "pistes done" view) */
  pistesDone?: Set<string>;
  track?: TrackPoint[];
  trackRange?: [number, number];
  scrub?: TrackPoint | null;
  maxAt?: { lat: number; lng: number; label: string } | null;
  members?: LiveLocation[];
  meUid?: string;
  meetups?: Meetup[];
  /** crew photos with a location, shown as thumbnails */
  photos?: Photo[];
  onPhoto?: (id: string) => void;
  pick?: [number, number] | null;
  onPick?: (lat: number, lng: number) => void;
  onReady?: (map: L.Map) => void;
  /** a crew member's dot was tapped */
  onSelect?: (uid: string) => void;
  fitTrack?: boolean;
  interactive?: boolean;
  /** the way to a friend over pistes and lifts */
  route?: [number, number][] | null;
}

export function MapView(props: MapViewProps) {
  const mapStyle = useStore((s) => s.settings.mapStyle) ?? 'mami';
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<Record<string, L.LayerGroup | L.TileLayer | L.ImageOverlay>>({});
  const pisteLines = useRef<[L.Polyline, number, string, 'casing' | 'line'][]>([]);
  const onPick = useRef(props.onPick);
  onPick.current = props.onPick;

  // init once
  useEffect(() => {
    const m = L.map(el.current!, {
      zoomControl: false,
      zoomSnap: 0.25,
      // smooth: half-step zoom buttons, a gentler wheel, a longer glide after a flick
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 90,
      wheelDebounceTime: 20,
      inertiaDeceleration: 2200,
      easeLinearity: 0.18,
      attributionControl: true,
      maxBounds: L.latLngBounds(resort.bounds).pad(1.5),
      minZoom: 12,
      dragging: props.interactive !== false,
      scrollWheelZoom: props.interactive !== false,
      touchZoom: props.interactive !== false,
      doubleClickZoom: props.interactive !== false
    }).fitBounds(resort.bounds, { padding: [10, 10] });
    map.current = m;
    // The live map opens with a short settle (see .map-enter): done on the GPU with a CSS scale of the
    // finished map, because a Leaflet zoom animation re-renders the relief and stutters while tiles load.
    if (props.interactive !== false && !props.track && !REDUCE) {
      const c = m.getContainer();
      c.classList.add('map-enter');
      const pane = m.getPane('mapPane')!;
      const done = (e: AnimationEvent) => e.target === pane && (c.classList.remove('map-enter'), pane.removeEventListener('animationend', done));
      pane.addEventListener('animationend', done);
    }
    m.createPane('pistes').style.zIndex = '410';
    m.createPane('track').style.zIndex = '420';
    // numbers, lift stations and POIs sit above a recorded track so they stay readable
    m.createPane('labels').style.zIndex = '430';
    m.createPane('route').style.zIndex = '440'; // the way to a friend, over the pistes and their labels

    const pistes = L.layerGroup();
    const labels = L.layerGroup(); // shown only when zoomed in
    // all white casings first, so a casing never paints over a crossing piste's colour
    const casings = L.layerGroup().addTo(pistes);
    for (const p of resort.pistes) {
      const popup = `<b>${pisteTitle(p)}</b>`;
      const route = p.difficulty === 'route';
      const wide = Math.sqrt((p.width ?? 40) / 40); // the broad runs read broader, without swamping the map
      for (const path of linesOf(p)) {
        const ll = path.map((q) => [q[0], q[1]] as [number, number]);
        const casing = L.polyline(ll, { pane: 'pistes', color: '#fff', weight: route ? 5 : 2.5 + 4.5 * wide, opacity: route ? 0.3 : 0.45 }).addTo(casings);
        const line = L.polyline(ll, { pane: 'pistes', color: difficultyColor[p.difficulty], weight: route ? 3 : 4.5 * wide, opacity: 0.95, dashArray: route ? '7 6' : undefined }).addTo(pistes);
        pisteLines.current.push([casing, route ? 0.3 : 0.45, p.id, 'casing'], [line, 0.95, p.id, 'line']);
        line.bindPopup(popup);
      }
      // a sign on every stretch long enough to ski, not just the main line
      for (const line of linesOf(p).filter((l, i) => i === 0 || pathLength(l) >= SIGN_MIN_M)) {
        const [lat, lng] = pointAlong(line, pathLength(line) / 2);
        L.marker([lat, lng], { icon: L.divIcon({ className: '', html: `<div class="piste-no${route ? ' route' : ''}" style="background:${difficultyColor[p.difficulty]}"><span>${p.label}</span></div>`, iconSize: [20, 20] }), pane: 'labels' })
          .bindPopup(popup)
          .addTo(labels);
      }
    }
    // the fun park, drawn like a ski route but in the park colour
    for (const sh of SHARED_SIGNS) {
      const [lat, lng] = pointAlong(sh.line, pathLength(sh.line) / 2);
      L.marker([lat, lng], { icon: L.divIcon({ className: '', html: `<div class="piste-no wide" style="background:${difficultyColor[sh.difficulty]}"><span>${sh.label}</span></div>`, iconSize: [30, 20] }), pane: 'labels' })
        .bindPopup(`<b>${sh.title}</b>`)
        .addTo(labels);
    }
    L.polyline(PARK_LINE.map((q) => [q[0], q[1]] as [number, number]), { pane: 'pistes', color: '#F5A524', weight: 4, opacity: 0.95, dashArray: '2 7', lineCap: 'round' })
      .bindPopup(`<b>Speeltuin</b>`)
      .addTo(pistes);
    for (const l of resort.lifts) {
      const ll = l.path.map((q) => [q[0], q[1]] as [number, number]);
      const popup = `<b>${l.name}</b>${l.official ? `<br><span class="sub">${l.official}</span>` : ''}`;
      L.polyline(ll, { pane: 'pistes', color: '#0b0f19', weight: 3, opacity: 0.85 }).bindPopup(popup).addTo(pistes);
      L.polyline(ll, { pane: 'pistes', color: '#ffe08a', weight: 1.5, opacity: 0.95, dashArray: '2 6', interactive: false }).addTo(pistes);
      L.circleMarker(ll[0], { pane: 'labels', radius: 3, color: '#0b0f19', weight: 2, fillColor: '#ffe08a', fillOpacity: 1 }).bindPopup(popup).addTo(pistes);
      L.circleMarker(ll[ll.length - 1], { pane: 'labels', radius: 3, color: '#0b0f19', weight: 2, fillColor: '#ffe08a', fillOpacity: 1 }).bindPopup(popup).addTo(pistes);
      const mid = ll[Math.floor(ll.length / 2)];
      L.marker(mid, { pane: 'labels', interactive: false, icon: L.divIcon({ className: '', html: `<span class="lift-tag">${l.name.replace(' lift', '')}</span>`, iconSize: [0, 0] }) }).addTo(labels);
    }
    for (const poi of resort.pois) {
      const html =
        poi.kind === 'home'
          ? `<div class="home-pin">${iconHtml('home', 13)}<span>${poi.name}</span></div>`
          : `<div class="poi-pin">${iconHtml(POI_ICON[poi.kind], 14)}</div>`;
      L.marker(poi.pos, { pane: 'labels', zIndexOffset: poi.kind === 'home' ? 500 : 0, icon: L.divIcon({ className: '', html, iconSize: [24, 24], iconAnchor: [12, 12] }) })
        .bindPopup(`<b>${esc(poi.name)}</b>`)
        .addTo(pistes);
    }
    const syncLabels = () => (m.getZoom() >= LABEL_ZOOM ? labels.addTo(m) : labels.remove());
    m.on('zoomend', syncLabels);
    syncLabels();
    pistes.addTo(m);
    layers.current.pistes = pistes;
    for (const k of ['track', 'members', 'meetups', 'photos', 'overlay'] as const) layers.current[k] = L.layerGroup().addTo(m);

    m.on('click', (e: L.LeafletMouseEvent) => onPick.current?.(e.latlng.lat, e.latlng.lng));
    props.onReady?.(m);
    // container may have been sized after mount (sheets, pages)
    setTimeout(() => m.invalidateSize(), 50);
    return () => {
      m.remove();
      map.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // background style (shared setting across all maps)
  useEffect(() => {
    const m = map.current!;
    let stale = false;
    layers.current.base && m.removeLayer(layers.current.base);
    const st = MAP_STYLES.find((x) => x.id === mapStyle) ?? MAP_STYLES[0];
    if (st.id === 'mami') {
      // our own stylized relief, drawn from the elevation grid
      loadDem().then((d) => {
        if (stale || !d || !map.current) return;
        layers.current.base = L.imageOverlay(renderRelief(d), [
          [d.s, d.w],
          [d.n, d.e]
        ], { attribution: st.attribution, className: 'relief' });
        layers.current.base.addTo(m).bringToBack();
      });
    } else {
      layers.current.base = L.tileLayer(`${import.meta.env.BASE_URL}tiles/${st.id}/{z}/{x}/{y}.${st.ext}`, {
        attribution: st.attribution,
        minNativeZoom: 12,
        maxNativeZoom: MAX_NATIVE,
        maxZoom: 18,
        bounds: TILE_BOUNDS,
        className: `tiles-${st.id}`
      });
      layers.current.base.addTo(m).bringToBack();
    }
    return () => {
      stale = true;
    };
  }, [mapStyle]);

  // "pistes done": skied ones in colour, the rest grey
  useEffect(() => {
    const done = props.pistesDone;
    for (const [line, op, id, part] of pisteLines.current) {
      if (!done) line.setStyle({ opacity: op, color: part === 'casing' ? '#fff' : difficultyColor[resort.pistes.find((p) => p.id === id)!.difficulty] });
      else if (done.has(id)) line.setStyle({ opacity: op, color: part === 'casing' ? '#fff' : difficultyColor[resort.pistes.find((p) => p.id === id)!.difficulty] });
      else line.setStyle({ opacity: part === 'casing' ? 0 : 0.55, color: GREY });
    }
  }, [props.pistesDone]);

  // recorded track, coloured by speed; pistes fade back so the track reads first
  useEffect(() => {
    const g = layers.current.track as L.LayerGroup;
    g.clearLayers();
    const pts = props.track;
    const dim = !!pts && pts.length > 1;
    if (!props.pistesDone) for (const [line, op] of pisteLines.current) line.setStyle({ opacity: dim ? op * 0.45 : op });
    if (!pts || pts.length < 2) return;
    const [a, b] = props.trackRange ?? [0, pts.length - 1];
    // merge consecutive points of similar colour into one polyline for performance
    let run: [number, number][] = [[pts[a].lat, pts[a].lng]];
    let col = speedColor(pts[a].v);
    for (let i = a + 1; i <= b; i++) {
      const c = speedColor(pts[i].v);
      run.push([pts[i].lat, pts[i].lng]);
      const gap = pts[i].t - pts[i - 1].t > 60_000;
      if (c !== col || gap || i === b) {
        if (!gap) L.polyline(run, { pane: 'track', color: col, weight: 5, opacity: 0.95, lineCap: 'round' }).addTo(g);
        run = [[pts[i].lat, pts[i].lng]];
        col = c;
      }
    }
    if (props.fitTrack) map.current!.fitBounds(L.latLngBounds(pts.slice(a, b + 1).map((p) => [p.lat, p.lng] as [number, number])), { padding: [30, 30] });
  }, [props.track, props.trackRange, props.fitTrack]);

  // scrub marker + max speed flag
  useEffect(() => {
    const g = layers.current.overlay as L.LayerGroup;
    g.clearLayers();
    if (props.maxAt) L.marker([props.maxAt.lat, props.maxAt.lng], { icon: L.divIcon({ className: '', html: `<span class="max-pin">Max ${props.maxAt.label}</span>`, iconSize: [0, 0] }), zIndexOffset: 900 }).addTo(g);
    if (props.scrub)
      L.marker([props.scrub.lat, props.scrub.lng], {
        icon: L.divIcon({ className: '', html: `<div class="scrub-pin"></div>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
        zIndexOffset: 1000
      }).addTo(g);
    if (props.pick) L.marker(props.pick, { icon: L.divIcon({ className: '', html: `<div class="meet-pin">${iconHtml('pin', 14, '#06162f')}</div>`, iconSize: [30, 30], iconAnchor: [15, 34] }), zIndexOffset: 1000 }).addTo(g);
    if (props.route && props.route.length > 1) {
      L.polyline(props.route, { pane: 'route', color: '#1a1406', weight: 10, opacity: 0.5, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(g);
      L.polyline(props.route, { pane: 'route', color: '#ffd60a', weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(g);
      L.polyline(props.route, { pane: 'route', color: '#fff', weight: 2.5, opacity: 0.95, dashArray: '2 12', lineCap: 'round', className: 'route-line', interactive: false }).addTo(g);
    }
  }, [props.scrub, props.maxAt, props.pick, props.route]);

  // live group members: small dots, name on tap. Markers stay and glide to the new spot, so an
  // open popup stays open and nobody jumps; new people pop in, new meetup pins drop in.
  const memberMarks = useRef(new Map<string, { m: L.Marker; key: string; t: number; stop?: () => void; mbr: LiveLocation; me: boolean }>());
  const onSelect = useRef(props.onSelect);
  onSelect.current = props.onSelect;
  const memberIcon = (mbr: LiveLocation, me: boolean) => {
    const size = me ? 18 : 14;
    const photo = safeImage(photoOf(store.get(), mbr.uid));
    const px = photo ? size + 8 : size; // a face needs a little more room than a dot
    const age = me ? 'live' : freshness(mbr.t);
    return {
      key: `${mbr.activity}|${me}|${mbr.color}|${photo?.length ?? 0}|${age}`,
      icon: L.divIcon({ className: '', html: `<div class="member-dot ${esc(mbr.activity)} ${me ? 'me' : ''} ${photo ? 'photo' : ''} ${age}" style="background:${photo ? `url(${photo})` : me ? 'var(--accent)' : safeColor(mbr.color)}"></div>`, iconSize: [px, px], iconAnchor: [px / 2, px / 2] })
    };
  };
  useEffect(() => {
    const g = layers.current.members as L.LayerGroup;
    const seen = new Set<string>();
    for (const mbr of props.members ?? []) {
      const me = mbr.uid === props.meUid;
      const { key, icon } = memberIcon(mbr, me);
      seen.add(mbr.uid);
      const have = memberMarks.current.get(mbr.uid);
      if (have) {
        if (have.key !== key) {
          have.m.setIcon(icon);
          have.key = key;
        }
        have.stop?.();
        // continuous movement: over about the time the update took (my own dot: a second)
        have.stop = glide(have.m, L.latLng(mbr.lat, mbr.lng), me ? 1000 : glideMs(have.t, mbr.t));
        have.t = mbr.t;
        have.mbr = mbr;
        continue;
      }
      const m = L.marker([mbr.lat, mbr.lng], { icon, zIndexOffset: me ? 800 : 500 })
        .bindTooltip(esc(me ? t('You', 'Jij') : mbr.name.split(' ')[0]), { className: 'name-tag', direction: 'top', offset: [0, -8], permanent: false })
        .on('click', () => onSelect.current?.(mbr.uid))
        .addTo(g);
      memberMarks.current.set(mbr.uid, { m, key, t: mbr.t, mbr, me });
    }
    for (const [uid, x] of memberMarks.current) {
      if (seen.has(uid)) continue;
      x.stop?.();
      g.removeLayer(x.m);
      memberMarks.current.delete(uid);
    }
  }, [props.members, props.meUid]);
  // a phone that stopped sending fades on the map without waiting for news from anyone else
  useEffect(() => {
    const id = setInterval(() => {
      for (const x of memberMarks.current.values()) {
        const { key, icon } = memberIcon(x.mbr, x.me);
        if (key !== x.key) {
          x.m.setIcon(icon);
          x.key = key;
        }
      }
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  // meetups: only redrawn when one really changes. The list arrives anew with every position
  // update (about once a second), and redrawing replayed the pins' drop-in animation each time.
  const meetSig = useRef('');
  useEffect(() => {
    const g = layers.current.meetups as L.LayerGroup;
    const sig = JSON.stringify((props.meetups ?? []).map((m) => [m.id, m.lat, m.lng, m.kind, m.title, m.place, m.at, m.byName]));
    if (sig === meetSig.current) return;
    meetSig.current = sig;
    g.clearLayers();
    for (const m of props.meetups ?? []) {
      L.marker([m.lat, m.lng], { icon: L.divIcon({ className: '', html: `<div class="meet-pin ${m.kind === 'sos' ? 'sos' : ''}">${iconHtml(m.kind === 'sos' ? 'alert' : 'users', 14, m.kind === 'sos' ? '#fff' : '#06162f')}</div>`, iconSize: [30, 30], iconAnchor: [15, 34] }), zIndexOffset: 700 })
        .bindPopup(`<b>${esc(m.title)}</b><br>${esc(m.place)} · ${new Date(m.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}<br><span class="sub">${t('by', 'door')} ${esc(m.byName)}</span>`)
        .addTo(g);
    }
  }, [props.meetups]);

  // photos
  const onPhoto = useRef(props.onPhoto);
  onPhoto.current = props.onPhoto;
  const photoSig = useRef('');
  useEffect(() => {
    const g = layers.current.photos as L.LayerGroup;
    const sig = JSON.stringify((props.photos ?? []).map((p) => [p.id, p.lat, p.lng, p.color, p.data?.length]));
    if (sig === photoSig.current) return;
    photoSig.current = sig;
    g.clearLayers();
    for (const p of props.photos ?? []) {
      const img = safeImage(p.data);
      if (p.lat == null || p.lng == null || !img) continue;
      L.marker([p.lat, p.lng], { pane: 'labels', icon: L.divIcon({ className: '', html: `<div class="photo-pin" style="border-color:${safeColor(p.color)}"><img src="${img}" alt=""></div>`, iconSize: [0, 0] }) })
        .on('click', () => onPhoto.current?.(p.id))
        .addTo(g);
    }
  }, [props.photos]);

  return <div ref={el} className="map" />;
}

/** Text and attribute values from other people (names, meetup titles) go into Leaflet's HTML. */
export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Only a plain colour or an image data URL ever reaches a style attribute. */
const safeColor = (c: string) => (/^#[0-9a-fA-F]{3,8}$/.test(c) ? c : '#94a3b8');
const safeImage = (u?: string) => (u && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u) ? u : undefined);

const REDUCE = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Moves a marker to a new spot over a second (eased); returns a function that stops it. */
function glide(m: L.Marker, to: L.LatLng, ms = 1000): () => void {
  const from = m.getLatLng();
  if (REDUCE || ms <= 0 || from.distanceTo(to) < 1 || from.distanceTo(to) > 2000) {
    m.setLatLng(to);
    return () => {};
  }
  let raf = 0;
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    const e = ms > 3000 ? k : k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    m.setLatLng([from.lat + (to.lat - from.lat) * e, from.lng + (to.lng - from.lng) * e]);
    if (k < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
