import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { difficultyColor, resort } from '../data/resort';
import type { LiveLocation, Meetup } from '../lib/backend/types';
import type { TrackPoint } from '../lib/tracker/types';
import { iconHtml, type IconName } from './icons';

/** Embedded builds can't load third-party tiles, so they show the vector piste map only. */
export const TILES = import.meta.env.VITE_EMBED !== '1';

export type BaseLayer = 'terrain' | 'satellite' | 'dark';

const BASES: Record<BaseLayer, { url: string; attribution: string; maxZoom: number }> = {
  terrain: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '© OpenStreetMap contributors, SRTM | © OpenTopoMap (CC-BY-SA)',
    maxZoom: 17
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Imagery © Esri',
    maxZoom: 18
  },
  dark: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '© OpenStreetMap contributors © CARTO',
    maxZoom: 19
  }
};

const POI_ICON: Record<string, IconName> = { hut: 'food', lift: 'lift', park: 'park', kids: 'kids', summit: 'peak', meet: 'pin' };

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
  base?: BaseLayer;
  snowOverlay?: boolean;
  track?: TrackPoint[];
  trackRange?: [number, number];
  scrub?: TrackPoint | null;
  maxAt?: { lat: number; lng: number; label: string } | null;
  members?: LiveLocation[];
  meUid?: string;
  meetups?: Meetup[];
  pick?: [number, number] | null;
  onPick?: (lat: number, lng: number) => void;
  onReady?: (map: L.Map) => void;
  fitTrack?: boolean;
  interactive?: boolean;
}

export function MapView(props: MapViewProps) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<Record<string, L.LayerGroup | L.TileLayer>>({});
  const pisteLines = useRef<[L.Polyline, number][]>([]);
  const onPick = useRef(props.onPick);
  onPick.current = props.onPick;

  // init once
  useEffect(() => {
    const m = L.map(el.current!, {
      zoomControl: false,
      zoomSnap: 0.25,
      attributionControl: true,
      maxBounds: L.latLngBounds(resort.bounds).pad(1.5),
      minZoom: 12,
      dragging: props.interactive !== false,
      scrollWheelZoom: props.interactive !== false,
      touchZoom: props.interactive !== false,
      doubleClickZoom: props.interactive !== false
    }).fitBounds(resort.bounds, { padding: [10, 10] });
    map.current = m;
    m.createPane('pistes').style.zIndex = '410';
    m.createPane('track').style.zIndex = '420';
    // numbers, lift stations and POIs sit above a recorded track so they stay readable
    m.createPane('labels').style.zIndex = '430';

    const pistes = L.layerGroup();
    for (const p of resort.pistes) {
      const ll = p.path.map((q) => [q[0], q[1]] as [number, number]);
      const casing = L.polyline(ll, { pane: 'pistes', color: '#fff', weight: 7, opacity: 0.5 }).addTo(pistes);
      const line = L.polyline(ll, { pane: 'pistes', color: difficultyColor[p.difficulty], weight: 4, opacity: 0.95, dashArray: p.difficulty === 'route' ? '8 6' : undefined }).addTo(pistes);
      pisteLines.current.push([casing, 0.5], [line, 0.95]);
      const popup = `<b>${p.number} · ${p.name}</b><br><span class="sub">${p.difficulty === 'route' ? 'Ski route' : `${p.difficulty[0].toUpperCase()}${p.difficulty.slice(1)} piste`}</span>`;
      line.bindPopup(popup);
      const mid = ll[Math.floor(ll.length / 2)];
      L.marker(mid, { icon: L.divIcon({ className: '', html: `<div class="piste-no" style="background:${difficultyColor[p.difficulty]}">${p.number}</div>`, iconSize: [20, 20] }), pane: 'labels' })
        .bindPopup(popup)
        .addTo(pistes);
    }
    for (const l of resort.lifts) {
      const ll = l.path.map((q) => [q[0], q[1]] as [number, number]);
      L.polyline(ll, { pane: 'pistes', color: '#0b0f19', weight: 3, opacity: 0.9 }).addTo(pistes);
      L.polyline(ll, { pane: 'pistes', color: '#ffe08a', weight: 1.5, opacity: 0.95, dashArray: '2 6' })
        .bindTooltip(l.name, { className: 'piste-label', direction: 'right', permanent: false })
        .addTo(pistes);
      for (const end of [ll[0], ll[ll.length - 1]]) L.circleMarker(end, { pane: 'labels', radius: 3.5, color: '#0b0f19', weight: 2, fillColor: '#ffe08a', fillOpacity: 1 }).addTo(pistes);
    }
    for (const poi of resort.pois) {
      L.marker(poi.pos, { pane: 'labels', icon: L.divIcon({ className: '', html: `<div class="poi-pin">${iconHtml(POI_ICON[poi.kind], 14)}</div>`, iconSize: [24, 24] }) })
        .bindPopup(`<b>${poi.name}</b>`)
        .addTo(pistes);
    }
    pistes.addTo(m);
    layers.current.pistes = pistes;
    for (const k of ['track', 'members', 'meetups', 'overlay'] as const) layers.current[k] = L.layerGroup().addTo(m);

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

  // base layer
  useEffect(() => {
    const m = map.current!;
    if (!TILES) return;
    const b = BASES[props.base ?? 'terrain'];
    layers.current.base && m.removeLayer(layers.current.base);
    layers.current.base = L.tileLayer(b.url, { attribution: b.attribution, maxZoom: b.maxZoom, crossOrigin: true }).addTo(m);
    layers.current.base.bringToBack();
  }, [props.base]);

  // OpenSnowMap piste overlay (real OSM pistes, great for checking the vector map)
  useEffect(() => {
    const m = map.current!;
    layers.current.snow && m.removeLayer(layers.current.snow);
    if (props.snowOverlay && TILES) layers.current.snow = L.tileLayer('https://tiles.opensnowmap.org/pistes/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenSnowMap' }).addTo(m);
  }, [props.snowOverlay]);

  // recorded track, coloured by speed; pistes fade back so the track reads first
  useEffect(() => {
    const g = layers.current.track as L.LayerGroup;
    g.clearLayers();
    const pts = props.track;
    const dim = !!pts && pts.length > 1;
    for (const [line, op] of pisteLines.current) line.setStyle({ opacity: dim ? op * 0.45 : op });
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

  // live group members
  useEffect(() => {
    const g = layers.current.members as L.LayerGroup;
    g.clearLayers();
    for (const mbr of props.members ?? []) {
      const me = mbr.uid === props.meUid;
      const initials = mbr.name.slice(0, 2);
      const spd = mbr.activity === 'ski' && mbr.speed > 2 ? `<span class="spd">${Math.round(mbr.speed * 3.6)}</span>` : '';
      L.marker([mbr.lat, mbr.lng], {
        icon: L.divIcon({ className: '', html: `<div class="member-pin ${mbr.activity} ${me ? 'me' : ''}" style="background:${mbr.color}">${me ? 'Me' : initials}${spd}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
        zIndexOffset: me ? 800 : 500
      })
        .bindPopup(
          `<b>${mbr.name}</b><br>${mbr.activity === 'lift' ? 'On a lift' : mbr.activity === 'ski' ? `Skiing · ${Math.round(mbr.speed * 3.6)} km/h` : 'Taking a break'}<br><span class="sub">Updated ${Math.max(0, Math.round((Date.now() - mbr.t) / 60000))} min ago</span>`
        )
        .addTo(g);
    }
  }, [props.members, props.meUid]);

  // meetups
  useEffect(() => {
    const g = layers.current.meetups as L.LayerGroup;
    g.clearLayers();
    for (const m of props.meetups ?? []) {
      L.marker([m.lat, m.lng], { icon: L.divIcon({ className: '', html: `<div class="meet-pin ${m.kind === 'sos' ? 'sos' : ''}">${iconHtml(m.kind === 'sos' ? 'alert' : 'users', 14, m.kind === 'sos' ? '#fff' : '#06162f')}</div>`, iconSize: [30, 30], iconAnchor: [15, 34] }), zIndexOffset: 700 })
        .bindPopup(`<b>${m.title}</b><br>${m.place} · ${new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}<br><span class="sub">by ${m.byName}</span>`)
        .addTo(g);
    }
  }, [props.meetups]);

  return <div ref={el} className="map" />;
}
