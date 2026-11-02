import { useEffect, useRef } from 'react';
import { t, kmh, locale } from '../lib/i18n';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { difficultyColor, PARK_LINE, pisteLines as linesOf, resort, SIGN_MIN_M, pisteTitle } from '../data/resort';
import { pathLength, pointAlong } from '../lib/geo';
import type { LiveLocation, Meetup, Photo } from '../lib/backend/types';
import type { TrackPoint } from '../lib/tracker/types';
import { speedOn, store, useStore, type MapStyle } from '../lib/store';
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
  fitTrack?: boolean;
  interactive?: boolean;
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

    const pistes = L.layerGroup();
    const labels = L.layerGroup(); // shown only when zoomed in
    // all white casings first, so a casing never paints over a crossing piste's colour
    const casings = L.layerGroup().addTo(pistes);
    for (const p of resort.pistes) {
      const popup = `<b>${pisteTitle(p)}</b>`;
      const route = p.difficulty === 'route';
      for (const path of linesOf(p)) {
        const ll = path.map((q) => [q[0], q[1]] as [number, number]);
        const casing = L.polyline(ll, { pane: 'pistes', color: '#fff', weight: route ? 5 : 7, opacity: route ? 0.3 : 0.45 }).addTo(casings);
        const line = L.polyline(ll, { pane: 'pistes', color: difficultyColor[p.difficulty], weight: route ? 3 : 4.5, opacity: 0.95, dashArray: route ? '7 6' : undefined }).addTo(pistes);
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
        .bindPopup(`<b>${poi.name}</b>`)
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
    const stopChairs = props.interactive !== false && !props.track ? rideChairs(m) : () => {};
    return () => {
      stopChairs();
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
  }, [props.scrub, props.maxAt, props.pick]);

  // live group members: small dots, name on tap. Markers stay and glide to the new spot, so an
  // open popup stays open and nobody jumps; new people pop in, new meetup pins drop in.
  const memberMarks = useRef(new Map<string, { m: L.Marker; key: string; stop?: () => void }>());
  useEffect(() => {
    const g = layers.current.members as L.LayerGroup;
    const seen = new Set<string>();
    for (const mbr of props.members ?? []) {
      const me = mbr.uid === props.meUid;
      const size = me ? 18 : 14;
      const key = `${mbr.activity}|${me}|${mbr.color}`;
      const popup = `<b>${me ? t('You', 'Jij') : mbr.name}</b><br>${mbr.activity === 'lift' ? t('On a lift', 'In de lift') : mbr.activity === 'ski' ? (speedOn() ? `${t('Skiing', 'Skiën')} · ${Math.round(mbr.speed * 3.6)} ${kmh()}` : t('Skiing', 'Skiën')) : t('Taking a break', 'Even pauze')}<br><span class="sub">${t('Updated', 'Bijgewerkt')} ${Math.max(0, Math.round((Date.now() - mbr.t) / 60000))} ${t('min ago', 'min geleden')}</span>`;
      const icon = () => L.divIcon({ className: '', html: `<div class="member-dot ${mbr.activity} ${me ? 'me' : ''}" style="background:${me ? 'var(--accent)' : mbr.color}"></div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
      seen.add(mbr.uid);
      const have = memberMarks.current.get(mbr.uid);
      if (have) {
        if (have.key !== key) {
          have.m.setIcon(icon());
          have.key = key;
        }
        have.m.setPopupContent(popup);
        have.stop?.();
        have.stop = glide(have.m, L.latLng(mbr.lat, mbr.lng));
        continue;
      }
      const m = L.marker([mbr.lat, mbr.lng], { icon: icon(), zIndexOffset: me ? 800 : 500 })
        .bindTooltip(me ? t('You', 'Jij') : mbr.name.split(' ')[0], { className: 'name-tag', direction: 'top', offset: [0, -8], permanent: false })
        .bindPopup(popup)
        .addTo(g);
      memberMarks.current.set(mbr.uid, { m, key });
    }
    for (const [uid, x] of memberMarks.current) {
      if (seen.has(uid)) continue;
      x.stop?.();
      g.removeLayer(x.m);
      memberMarks.current.delete(uid);
    }
  }, [props.members, props.meUid]);

  // meetups
  useEffect(() => {
    const g = layers.current.meetups as L.LayerGroup;
    g.clearLayers();
    for (const m of props.meetups ?? []) {
      L.marker([m.lat, m.lng], { icon: L.divIcon({ className: '', html: `<div class="meet-pin ${m.kind === 'sos' ? 'sos' : ''}">${iconHtml(m.kind === 'sos' ? 'alert' : 'users', 14, m.kind === 'sos' ? '#fff' : '#06162f')}</div>`, iconSize: [30, 30], iconAnchor: [15, 34] }), zIndexOffset: 700 })
        .bindPopup(`<b>${m.title}</b><br>${m.place} · ${new Date(m.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}<br><span class="sub">${t('by', 'door')} ${m.byName}</span>`)
        .addTo(g);
    }
  }, [props.meetups]);

  // photos
  const onPhoto = useRef(props.onPhoto);
  onPhoto.current = props.onPhoto;
  useEffect(() => {
    const g = layers.current.photos as L.LayerGroup;
    g.clearLayers();
    for (const p of props.photos ?? []) {
      if (p.lat == null || p.lng == null) continue;
      L.marker([p.lat, p.lng], { pane: 'labels', icon: L.divIcon({ className: '', html: `<div class="photo-pin" style="border-color:${p.color}"><img src="${p.data}" alt=""></div>`, iconSize: [0, 0] }) })
        .on('click', () => onPhoto.current?.(p.id))
        .addTo(g);
    }
  }, [props.photos]);

  return <div ref={el} className="map" />;
}

const REDUCE = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Moves a marker to a new spot over a second (eased); returns a function that stops it. */
function glide(m: L.Marker, to: L.LatLng, ms = 1000): () => void {
  const from = m.getLatLng();
  if (REDUCE || from.distanceTo(to) < 1 || from.distanceTo(to) > 2000) {
    m.setLatLng(to);
    return () => {};
  }
  let raf = 0;
  const t0 = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    m.setLatLng([from.lat + (to.lat - from.lat) * e, from.lng + (to.lng - from.lng) * e]);
    if (k < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

// ---------- chairs riding the lifts ----------

/**
 * Chairs (and gondola cabins) going up one side of each lift and back down the other, drawn on
 * a canvas in their own pane above the lift lines. Zoomed in only, about 15 frames a second,
 * paused while zooming, off on the "Zuinig" graphics setting, with reduced motion, or when the
 * app isn't on screen.
 */
function rideChairs(m: L.Map): () => void {
  const gfx = store.get().settings.graphics ?? 'balanced';
  if (gfx === 'eco' || REDUCE) return () => {};
  const pane = m.createPane('chairs');
  pane.style.zIndex = '425';
  pane.style.pointerEvents = 'none';
  const canvas = L.DomUtil.create('canvas', '', pane);
  const ctx = canvas.getContext('2d')!;
  const lifts = resort.lifts.map((l) => ({
    l,
    len: pathLength(l.path),
    spacing: l.kind === 'gondola' ? 120 : l.kind === 'tbar' || l.kind === 'button' ? 40 : 60,
    speed: l.kind === 'gondola' ? 5 : l.kind === 'tbar' || l.kind === 'button' ? 2.5 : 4.5,
    color: l.kind === 'gondola' ? '#d94848' : '#1b2130'
  }));
  let zooming = false;
  let timer = 0;
  const t0 = performance.now();
  const draw = () => {
    timer = 0;
    const size = m.getSize();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== size.x * dpr || canvas.height !== size.y * dpr) {
      canvas.width = size.x * dpr;
      canvas.height = size.y * dpr;
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
    }
    // the canvas covers the view; between frames it moves along with the map pane under the finger
    L.DomUtil.setPosition(canvas, m.containerPointToLayerPoint([0, 0]));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);
    const z = m.getZoom();
    if (!zooming && z >= 14) {
      const sec = (performance.now() - t0) / 1000;
      const r = z >= 16 ? 3 : 2.2;
      const off = z >= 16 ? 4 : 3; // px between the up and the down cable
      for (const { l, len, spacing, speed, color } of lifts) {
        const loop = len * 2;
        const a = m.latLngToContainerPoint(l.path[0] as unknown as L.LatLngTuple);
        const b = m.latLngToContainerPoint(l.path[l.path.length - 1] as unknown as L.LatLngTuple);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const n = Math.hypot(dx, dy) || 1;
        const nx = -dy / n;
        const ny = dx / n;
        ctx.fillStyle = color;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.2;
        for (let d = (sec * speed) % spacing; d < loop; d += spacing) {
          const goingUp = d < len;
          const along = goingUp ? d : loop - d;
          const [lat, lng] = pointAlong(l.path, along);
          const p = m.latLngToContainerPoint([lat, lng]);
          const sgn = goingUp ? 1 : -1;
          const x = p.x + nx * off * sgn;
          const y = p.y + ny * off * sgn;
          if (x < -10 || y < -10 || x > size.x + 10 || y > size.y + 10) continue;
          ctx.beginPath();
          ctx.roundRect(x - r, y - r, r * 2, r * 2, 1.2);
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    if (document.visibilityState === 'visible') timer = window.setTimeout(() => requestAnimationFrame(draw), 66);
  };
  const onZoomStart = () => {
    zooming = true;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };
  const onZoomEnd = () => (zooming = false);
  const onVisible = () => document.visibilityState === 'visible' && !timer && draw();
  m.on('zoomstart', onZoomStart);
  m.on('zoomend', onZoomEnd);
  document.addEventListener('visibilitychange', onVisible);
  draw();
  return () => {
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
