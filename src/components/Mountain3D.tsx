import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { difficultyColor, pisteLines, resort, SHARED_SIGNS, SIGN_MIN_M, pisteTitle, type Lift } from '../data/resort';
import { store } from '../lib/store';
import { photoOf } from '../lib/avatar';
import { iconHtml, POI_ICON, type IconName } from './icons';
import type { LiveLocation, Meetup } from '../lib/backend/types';
import { gridHeight, loadDem, toGrid, type Dem } from '../lib/dem';
import { pathLength, pointAlong, projectOnPath } from '../lib/geo';
import { t } from '../lib/i18n';
import { trackAt } from '../lib/trackAt';
import { freshness, glideMs } from '../lib/live';
import { rng } from '../lib/tracker/sim';

// A stylized, low-poly diorama of Zettersfeld built from the real elevation grid.
// World units are metres; x = east, z = south, y = up (exaggerated).

const EXAG = 1.35;
const GRID = 140; // terrain resolution (cells per side)
// the diorama covers the ski area with a margin, not the whole valley
const CROP = { s: 46.852, n: 46.886, w: 12.758, e: 12.82 };
const SNOWLINE = 1930;

export interface Mountain3DApi {
  focus: (lat: number, lng: number) => void;
  /** keeps the camera's angle and distance but centres it on a point, every frame if you like */
  follow: (lat: number, lng: number) => void;
  /** like follow, but glides there over about a second (for someone who keeps moving) */
  glide: (lat: number, lng: number) => void;
  /** keep the middle of the view clear of a card this many px high at the bottom */
  setInset: (px: number) => void;
  /** called when you move the map yourself, dragging with two fingers (that lets go of following) */
  onUserPan: (cb: (() => void) | null) => void;
  /** called when someone's badge is tapped */
  onSelect: (cb: ((uid: string) => void) | null) => void;
  /** called when a meetup pin is tapped */
  onMeet: (cb: ((id: string) => void) | null) => void;
  reset: () => void;
  /** draws the way to a friend over pistes and lifts; null takes it away */
  showRoute: (line: [number, number][] | null) => void;
}

/** A track to replay: flat [t, lat, lng, speed, …]. */
export interface ReplayTrack {
  uid: string;
  name: string;
  color: string;
  flat: number[];
}

export function Mountain3D({
  members,
  meUid,
  meetups,
  onReady,
  replay,
  replayT
}: {
  members: LiveLocation[];
  meUid: string;
  meetups: Meetup[];
  onReady?: (api: Mountain3DApi) => void;
  replay?: ReplayTrack[];
  replayT?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const dynamic = useRef<THREE.Group | null>(null);
  const replayGroup = useRef<{ group: THREE.Group; badges: Map<string, THREE.Sprite> } | null>(null);
  const toWorld = useRef<((lat: number, lng: number, lift?: number) => THREE.Vector3) | null>(null);
  /** where someone riding a lift sits: on a chair on the way-up cable, or on the snow on a drag lift */
  const seat = useRef<((lat: number, lng: number) => THREE.Vector3 | null) | null>(null);
  // the scene only redraws when asked (saves the battery a 60 fps loop would eat)
  const redraw = useRef<() => void>(() => {});
  // little animations (badges gliding, pins dropping) the render loop steps until they finish
  const tweens = useRef<Tween[]>([]);
  const crew = useRef(new Map<string, { sprite: THREE.Sprite; key: string; base: THREE.Vector2; t: number; me: boolean }>());
  const pins = useRef(new Map<string, THREE.Sprite>());
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    loadDem().then((dem) => {
      if (disposed) return;
      if (!dem) return setState('missing');
      cleanup = build(el.current!, dem, dynamic, toWorld, seat, redraw, tweens, store.get().settings.graphics ?? 'balanced', crew, pins, onReady);
      setState('ready');
    });
    return () => {
      disposed = true;
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // crew and meetups change often. People glide to where they are now instead of jumping,
  // new ones pop in, people who left shrink away; new meetup pins drop in.
  useEffect(() => {
    const g = dynamic.current;
    const w = toWorld.current;
    if (!g || !w) return;
    const add = (fn: Tween) => tweens.current.push(fn);
    const seen = new Set<string>();
    for (const m of members) {
      const me = m.uid === meUid;
      const name = me ? t('You', 'Jij') : m.name.split(' ')[0];
      const photo = photoOf(store.get(), m.uid);
      const key = `${name}|${me ? '#7cc4ff' : m.color}|${me}|${photo?.length ?? 0}`;
      // on a chair at cable height while riding a lift, otherwise on the snow
      const to = (m.activity === 'lift' && seat.current?.(m.lat, m.lng)) || w(m.lat, m.lng, 3);
      seen.add(m.uid);
      let c = crew.current.get(m.uid);
      if (c && c.key !== key) {
        g.remove(c.sprite);
        disposeObject(c.sprite);
        crew.current.delete(m.uid);
        c = undefined;
      }
      if (!c) {
        const sprite = badgeSprite(name, me ? '#7cc4ff' : m.color, me, photo, () => redraw.current());
        sprite.renderOrder = me ? 31 : 30; // people are drawn over everything else
        sprite.center.set(0.5, 1 - 30 / 92); // the middle of the circle marks the spot, the name hangs below
        sprite.position.copy(to);
        const base = new THREE.Vector2(sprite.scale.x, sprite.scale.y);
        sprite.scale.set(0.001, 0.001, 1);
        fade(sprite, me ? 'live' : freshness(m.t));
        g.add(sprite);
        crew.current.set(m.uid, { sprite, key, base, t: m.t, me });
        add(tween(520, (k) => sprite.scale.set(base.x * springOut(k), base.y * springOut(k), 1)));
        continue;
      }
      const from = c.sprite.position.clone();
      const ms = me ? 1100 : glideMs(c.t, m.t);
      c.t = m.t;
      fade(c.sprite, me ? 'live' : freshness(m.t));
      if (from.distanceTo(to) < 1) continue;
      const sprite = c.sprite;
      // far jumps and reconnects just snap; normal moves glide over about the time the update took
      // (steady, like skiing), so a friend moves continuously instead of hopping every 20 s
      if (from.distanceTo(to) > 1500 || ms <= 0) sprite.position.copy(to);
      else add(tween(ms, (k) => sprite.position.lerpVectors(from, to, ms > 3000 ? k : easeInOut(k))));
    }
    for (const [uid, c] of crew.current) {
      if (seen.has(uid)) continue;
      crew.current.delete(uid);
      const { sprite, base } = c;
      add(
        tween(260, (k) => sprite.scale.set(base.x * (1 - k), base.y * (1 - k), 1), () => {
          g.remove(sprite);
          disposeObject(sprite);
        })
      );
    }
    const pinIds = new Set(meetups.map((m) => m.id));
    for (const [id, sprite] of pins.current) {
      if (pinIds.has(id)) continue;
      g.remove(sprite);
      disposeObject(sprite);
      pins.current.delete(id);
    }
    for (const m of meetups) {
      if (pins.current.has(m.id)) continue;
      const sprite = pinSprite(m.kind === 'sos' ? '#f87171' : '#7cc4ff');
      const to = w(m.lat, m.lng, 3);
      const from = to.clone().add(new THREE.Vector3(0, 900, 0));
      sprite.center.set(0.5, 4 / 76); // the pin's tip is the meeting point
      sprite.position.copy(from);
      sprite.renderOrder = 25;
      g.add(sprite);
      pins.current.set(m.id, sprite);
      add(tween(700, (k) => sprite.position.lerpVectors(from, to, bounceOut(k))));
    }
    redraw.current();
  }, [members, meUid, meetups, state]);

  // a phone that stopped sending fades without waiting for news from anyone else
  useEffect(() => {
    const id = setInterval(() => {
      for (const c of crew.current.values()) if (!c.me) fade(c.sprite, freshness(c.t));
      redraw.current();
    }, 30_000);
    return () => clearInterval(id);
  }, []);

  // replay: the day's lines are drawn once, the badges move with replayT
  useEffect(() => {
    const g = dynamic.current;
    const w = toWorld.current;
    if (!g || !w || !replay) return;
    const group = new THREE.Group();
    const badges = new Map<string, THREE.Sprite>();
    for (const tr of replay) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < tr.flat.length; i += 4) pts.push(w(tr.flat[i + 1], tr.flat[i + 2], 14));
      if (pts.length < 2) continue;
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: tr.color }));
      line.renderOrder = 5;
      group.add(line);
      const me = tr.uid === meUid;
      const b = badgeSprite(me ? t('You', 'Jij') : tr.name.split(' ')[0], me ? '#7cc4ff' : tr.color, me);
      b.renderOrder = 30;
      b.visible = false;
      badges.set(tr.uid, b);
      group.add(b);
    }
    g.parent!.add(group);
    replayGroup.current = { group, badges };
    return () => {
      group.parent?.remove(group);
      group.traverse(disposeObject);
      replayGroup.current = null;
    };
  }, [replay, state, meUid]);
  useEffect(() => redraw.current(), [replay]);

  useEffect(() => {
    const r = replayGroup.current;
    const w = toWorld.current;
    if (!r || !w || !replay || replayT == null) return;
    for (const tr of replay) {
      const b = r.badges.get(tr.uid);
      const at = trackAt(tr.flat, replayT);
      if (!b) continue;
      b.visible = !!at;
      if (at) b.position.copy(w(at.lat, at.lng, 70));
    }
    redraw.current();
  }, [replayT, replay, state]);

  return (
    <div className="map" ref={el} style={{ touchAction: 'none' }}>
      {state === 'loading' && <div className="center muted" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>{t('Building the mountain…', 'De berg wordt gebouwd…')}</div>}
      {state === 'missing' && <div className="center muted" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24 }}>{t('The 3D model needs the elevation data. Run the map-data workflow.', 'Het 3D-model heeft hoogtedata nodig. Draai de map-data workflow.')}</div>}
    </div>
  );
}

function build(
  host: HTMLDivElement,
  dem: Dem,
  dynamicRef: React.MutableRefObject<THREE.Group | null>,
  toWorldRef: React.MutableRefObject<((lat: number, lng: number, lift?: number) => THREE.Vector3) | null>,
  seatRef: React.MutableRefObject<((lat: number, lng: number) => THREE.Vector3 | null) | null>,
  redrawRef: React.MutableRefObject<() => void>,
  tweensRef: React.MutableRefObject<Tween[]>,
  gfx: Graphics,
  crewRef: React.MutableRefObject<Map<string, { sprite: THREE.Sprite; t: number; me: boolean }>>,
  pins: React.MutableRefObject<Map<string, THREE.Sprite>>,
  onReady?: (api: Mountain3DApi) => void
) {
  const Q = GFX[gfx];
  const lat0 = (CROP.s + CROP.n) / 2;
  const lng0 = (CROP.w + CROP.e) / 2;
  const mLat = 111_320;
  const mLng = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const height = (lat: number, lng: number) => {
    const [c, r] = toGrid(dem, lat, lng);
    return gridHeight(dem, c, r);
  };
  const toWorld = (lat: number, lng: number, lift = 0) => new THREE.Vector3((lng - lng0) * mLng, (height(lat, lng) + lift) * EXAG, -(lat - lat0) * mLat);
  toWorldRef.current = toWorld;
  const inCrop = (lat: number, lng: number) => lat >= CROP.s && lat <= CROP.n && lng >= CROP.w && lng <= CROP.e;

  // ---- renderer, scene, camera ----
  const renderer = new THREE.WebGLRenderer({ antialias: Q.antialias });
  // sharpness by the graphics setting; the map only draws when something changes either way
  renderer.setPixelRatio(Math.min(Q.pixelRatio, window.devicePixelRatio));
  spritePx = SPRITE_K * (host.clientHeight || 700) * renderer.getPixelRatio();
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);
  renderer.domElement.style.display = 'block';

  const scene = new THREE.Scene();
  // a pale winter sky in the daylight theme, a deep evening one otherwise
  const day = document.documentElement.dataset.theme === 'light';
  scene.background = skyTexture(day);
  scene.fog = new THREE.Fog(day ? 0xdfe9f4 : 0x0d1b3d, 9000, 22000);
  const camera = new THREE.PerspectiveCamera(38, 1, 20, 40000);
  scene.add(new THREE.HemisphereLight(0xdce8ff, 0x23365e, 0.75));
  // low afternoon sun from the west-southwest so ridges and gullies read clearly
  const sun = new THREE.DirectionalLight(0xffefd6, 2.9);
  sun.position.set(-6000, 3800, 2500);
  scene.add(sun);

  // ---- terrain: faceted low-poly mesh coloured per face ----
  let floor = Infinity;
  const positions: number[] = [];
  const colors: number[] = [];
  const r = rng(7);
  const verts: THREE.Vector3[][] = [];
  for (let i = 0; i <= GRID; i++) {
    const row: THREE.Vector3[] = [];
    for (let j = 0; j <= GRID; j++) {
      const lat = CROP.n - ((CROP.n - CROP.s) * i) / GRID;
      const lng = CROP.w + ((CROP.e - CROP.w) * j) / GRID;
      const v = toWorld(lat, lng);
      floor = Math.min(floor, v.y);
      row.push(v);
    }
    verts.push(row);
  }
  const base = floor - 260 * EXAG;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const n = new THREE.Vector3();
  const face = (p: THREE.Vector3, q: THREE.Vector3, s: THREE.Vector3) => {
    a.subVectors(q, p);
    b.subVectors(s, p);
    n.crossVectors(a, b).normalize();
    const h = (p.y + q.y + s.y) / 3 / EXAG;
    const steep = 1 - Math.abs(n.y);
    const jitter = (r() - 0.5) * 0.06;
    let c: [number, number, number];
    const snowline = SNOWLINE + (r() - 0.5) * 60;
    if (h > snowline) c = steep > 0.5 ? [0.56, 0.62, 0.72] : [0.9, 0.93, 0.98];
    else if (steep > 0.62) c = [0.33, 0.39, 0.48];
    else if (h > snowline - 120) c = [0.78, 0.85, 0.92]; // patchy snow at the tree line
    else if (h < 1150) c = [0.23, 0.38, 0.36];
    else c = [0.19, 0.35, 0.36];
    for (const v of [p, q, s]) {
      positions.push(v.x, v.y, v.z);
      colors.push(c[0] + jitter, c[1] + jitter, c[2] + jitter);
    }
  };
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++) {
      const p00 = verts[i][j];
      const p01 = verts[i][j + 1];
      const p10 = verts[i + 1][j];
      const p11 = verts[i + 1][j + 1];
      face(p00, p10, p01);
      face(p01, p10, p11);
    }
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }));
  scene.add(terrain);

  // ---- diorama sides: navy layers down to a flat base ----
  const side: number[] = [];
  const sideCol: number[] = [];
  const top = new THREE.Color(0x2a4f96);
  const bottom = new THREE.Color(0x0a1430);
  const wall = (edge: THREE.Vector3[]) => {
    for (let k = 0; k < edge.length - 1; k++) {
      const p = edge[k];
      const q = edge[k + 1];
      const pb = new THREE.Vector3(p.x, base, p.z);
      const qb = new THREE.Vector3(q.x, base, q.z);
      for (const [v, c] of [[p, top], [pb, bottom], [q, top], [q, top], [pb, bottom], [qb, bottom]] as [THREE.Vector3, THREE.Color][]) {
        side.push(v.x, v.y, v.z);
        sideCol.push(c.r, c.g, c.b);
      }
    }
  };
  wall(verts[0].slice().reverse());
  wall(verts[GRID]);
  wall(verts.map((row) => row[0]));
  wall(verts.map((row) => row[GRID]).reverse());
  const sideGeo = new THREE.BufferGeometry();
  sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(side, 3));
  sideGeo.setAttribute('color', new THREE.Float32BufferAttribute(sideCol, 3));
  sideGeo.computeVertexNormals();
  scene.add(new THREE.Mesh(sideGeo, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1 })));

  // ---- pistes as groomed slopes lying on the terrain ----
  // Heights come from the faceted mesh itself (not the smooth grid) so the slopes sit exactly on it.
  const surface = (lat: number, lng: number) => {
    const fi = Math.min(GRID - 1e-6, Math.max(0, ((CROP.n - lat) / (CROP.n - CROP.s)) * GRID));
    const fj = Math.min(GRID - 1e-6, Math.max(0, ((lng - CROP.w) / (CROP.e - CROP.w)) * GRID));
    const i = Math.floor(fi);
    const j = Math.floor(fj);
    const fy = fi - i;
    const fx = fj - j;
    const y00 = verts[i][j].y;
    const y01 = verts[i][j + 1].y;
    const y10 = verts[i + 1][j].y;
    const y11 = verts[i + 1][j + 1].y;
    return fx + fy <= 1 ? y00 + fx * (y01 - y00) + fy * (y10 - y00) : y11 + (1 - fx) * (y10 - y11) + (1 - fy) * (y01 - y11);
  };
  const statics = new THREE.Group();
  // things that show their name on a tap (lifts, places, piste numbers)
  const pickables: { pos: THREE.Vector3; title: string; sub?: string }[] = [];
  scene.add(statics);
  const pistePaths = resort.pistes.flatMap(pisteLines);
  const slopeMat = new Map<string, THREE.Material>();
  const LAYER: Record<string, number> = { green: -0.5, blue: 0, red: 1, route: 1.5, black: 2 }; // stacking where slopes overlap
  for (const p of resort.pistes) {
    const route = p.difficulty === 'route';
    if (!slopeMat.has(p.difficulty)) {
      const tex = slopeTexture(difficultyColor[p.difficulty], route);
      const col = new THREE.Color(difficultyColor[p.difficulty]);
      slopeMat.set(
        p.difficulty,
        new THREE.MeshStandardMaterial({ map: tex, emissive: col, emissiveIntensity: 0.22, roughness: 0.85, alphaTest: route ? 0.5 : 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
      );
    }
    const half = route ? 8 : (p.width ?? 40) / 2 + 1; // as wide as on the official piste map
    for (const line of pisteLines(p)) {
      const geo = slopeGeometry(line, half, 2 + LAYER[p.difficulty] * 0.8);
      if (!geo) continue;
      // Overlapping slopes would z-fight, so they don't write depth and are layered by draw order instead
      const mesh = new THREE.Mesh(geo, slopeMat.get(p.difficulty));
      mesh.renderOrder = 1 + LAYER[p.difficulty];
      statics.add(mesh);
    }
    // a sign on every stretch long enough to ski, not just the main line
    for (const line of pisteLines(p).filter((l, i) => i === 0 || pathLength(l) >= SIGN_MIN_M)) {
      const mid = pointAlong(line, pathLength(line) / 2);
      if (!inCrop(mid[0], mid[1])) continue;
      const label = pisteSprite(p.label ?? String(p.number), difficultyColor[p.difficulty], route);
      label.position.copy(toWorld(mid[0], mid[1], 3));
      statics.add(label);
      pickables.push({ pos: label.position.clone(), title: pisteTitle(p) });
    }
  }

  for (const sh of SHARED_SIGNS) {
    const mid = pointAlong(sh.line, pathLength(sh.line) / 2);
    const label = pisteSprite(sh.label, difficultyColor[sh.difficulty], false);
    label.position.copy(toWorld(mid[0], mid[1], 3));
    statics.add(label);
    pickables.push({ pos: label.position.clone(), title: sh.title });
  }

  /** A strip `half` metres either side of the line, five vertices across so it drapes over the facets. */
  function slopeGeometry(line: [number, number, number][], half: number, lift: number) {
    const centre: { lat: number; lng: number; d: number }[] = [];
    const len = pathLength(line);
    for (let d = 0; d <= len + 0.1; d += 9) {
      const [lat, lng] = pointAlong(line, Math.min(d, len));
      if (inCrop(lat, lng)) centre.push({ lat, lng, d });
    }
    if (centre.length < 2) return null;
    const ACROSS = 5;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    centre.forEach((c, k) => {
      const a = centre[Math.max(0, k - 1)];
      const b = centre[Math.min(centre.length - 1, k + 1)];
      // direction in metres, then the perpendicular in lat/lng
      const dx = (b.lng - a.lng) * mLng;
      const dz = (b.lat - a.lat) * mLat;
      const l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l;
      const nz = dx / l;
      // taper the ends so slopes don't stop in a hard square
      const taper = Math.min(1, 0.45 + Math.min(c.d, len - c.d) / 40);
      for (let q = 0; q < ACROSS; q++) {
        const off = (q / (ACROSS - 1) - 0.5) * 2 * half * taper;
        const lat = c.lat + (nz * off) / mLat;
        const lng = c.lng + (nx * off) / mLng;
        pos.push((lng - lng0) * mLng, surface(lat, lng) + lift * EXAG, -(lat - lat0) * mLat);
        uv.push(q / (ACROSS - 1), c.d / 36);
      }
      if (k > 0) {
        for (let q = 0; q < ACROSS - 1; q++) {
          const p0 = (k - 1) * ACROSS + q;
          const p1 = k * ACROSS + q;
          idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
        }
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  // ---- lifts: a cable loop (up on one side, down on the other), pylons with cross arms,
  // stations, and the chairs or cabins hanging from the cable. On "high" they ride. ----
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x10131c, roughness: 0.5 });
  const pylonMat = new THREE.MeshStandardMaterial({ color: 0x5b6475, roughness: 0.5, metalness: 0.3 });
  const stationMat = new THREE.MeshStandardMaterial({ color: 0xffe08a, roughness: 0.7 });
  const CABLE_H = 22; // m above the snow (before height exaggeration of the terrain)
  const riders: { mesh: THREE.InstancedMesh; curves: THREE.CatmullRomCurve3[]; lens: number[]; u: number[]; speed: number }[] = [];
  const seats: { pts: [number, number, number][]; side: THREE.Vector3; h: number; surface: boolean }[] = [];
  for (const l of resort.lifts) {
    const pts = l.path.filter((q) => inCrop(q[0], q[1]));
    if (pts.length < 2) continue;
    const len = pathLength(pts);
    const surface = l.kind === 'tbar' || l.kind === 'button';
    const gap = l.kind === 'gondola' ? 9 : l.kind === 'chair6' ? 8 : l.kind === 'chair4' ? 7 : 3; // half the distance between up and down cable, m
    const h = surface ? 9 : CABLE_H;
    const centre: THREE.Vector3[] = [];
    for (let d = 0; d <= len; d += 40) {
      const [lat, lng] = pointAlong(pts, Math.min(d, len));
      centre.push(toWorld(lat, lng, h));
    }
    centre.push(toWorld(pts[pts.length - 1][0], pts[pts.length - 1][1], h));
    // the two cables, offset sideways from the line
    const dir = centre[centre.length - 1].clone().sub(centre[0]).setY(0).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(gap);
    const up = new THREE.CatmullRomCurve3(centre.map((v) => v.clone().add(side)));
    const down = new THREE.CatmullRomCurve3(centre.map((v) => v.clone().sub(side)).reverse());
    const lines = Q.detail ? [up, down] : [new THREE.CatmullRomCurve3(centre)];
    seats.push({ pts, side: Q.detail ? side : new THREE.Vector3(), h, surface });
    for (const c of lines) statics.add(new THREE.Mesh(new THREE.TubeGeometry(c, centre.length * 2, Q.detail ? 1.6 : 3, 4, false), cableMat));
    // pylons: a mast with a cross arm carrying both cables
    for (let d = 120; d < len - 60; d += surface ? 90 : 140) {
      const [lat, lng] = pointAlong(pts, d);
      const g = toWorld(lat, lng);
      const mastH = h * EXAG;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.4, mastH, Q.detail ? 6 : 4), pylonMat);
      mast.position.set(g.x, g.y + mastH / 2, g.z);
      statics.add(mast);
      if (Q.detail && !surface) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(gap * 2 + 6, 2.2, 2.6), pylonMat);
        arm.position.set(g.x, g.y + mastH + 1, g.z);
        arm.rotation.y = Math.atan2(side.x, side.z) + Math.PI / 2;
        statics.add(arm);
      }
    }
    for (const end of [pts[0], pts[pts.length - 1]]) {
      const station = new THREE.Mesh(new THREE.BoxGeometry(34 + gap * 2, 22, 26), stationMat);
      station.position.copy(toWorld(end[0], end[1], 11));
      station.rotation.y = Math.atan2(dir.x, dir.z);
      statics.add(station);
    }
    // names only on a tap, like the 2D map
    for (const end of [pts[0], pts[pts.length - 1]]) pickables.push({ pos: toWorld(end[0], end[1], 11), title: l.name, sub: l.official });

    // chairs / cabins / T-bars along both cables
    if (Q.chairs) {
      const spacing = l.kind === 'gondola' ? 70 : surface ? 30 : 45;
      const geo = carrierGeometry(l.kind);
      const n = Math.max(2, Math.floor(len / spacing));
      const mesh = new THREE.InstancedMesh(geo, carrierMat(l.kind), n * 2);
      const curves = [up, down];
      const u: number[] = [];
      for (let k = 0; k < n * 2; k++) u.push((k % n) / n);
      riders.push({ mesh, curves, lens: curves.map((c) => c.getLength()), u, speed: l.kind === 'gondola' ? 5 : surface ? 2.5 : 4.5 });
      statics.add(mesh);
    }
  }
  // a rider sits where the chairs hang: the up cable, about 9 m under it (the hanger), or on
  // the snow for a T-bar or button lift. The GPS is a few metres off, so snap to the lift line.
  seatRef.current = (lat, lng) => {
    let best: { s: (typeof seats)[number]; along: number; dist: number } | null = null;
    for (const s of seats) {
      const pr = projectOnPath(lat, lng, s.pts);
      if (pr.dist < 40 && (!best || pr.dist < best.dist)) best = { s, along: pr.along, dist: pr.dist };
    }
    if (!best) return null;
    const [la, ln] = pointAlong(best.s.pts, best.along);
    if (best.s.surface) return toWorld(la, ln, 2).add(best.s.side);
    return toWorld(la, ln, best.s.h).add(best.s.side).add(new THREE.Vector3(0, -8, 0));
  };
  const pos3 = new THREE.Vector3();
  const tan3 = new THREE.Vector3();
  const m4c = new THREE.Matrix4();
  const qc = new THREE.Quaternion();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1);
  /** places every chair at its spot on the loop; moves them on by `dt` seconds of riding */
  const placeRiders = (dt: number) => {
    for (const r of riders) {
      const n = r.u.length / 2;
      for (let k = 0; k < r.u.length; k++) {
        const side = k < n ? 0 : 1;
        const curve = r.curves[side];
        r.u[k] = (r.u[k] + (dt * r.speed) / r.lens[side]) % 1;
        curve.getPointAt(r.u[k], pos3);
        curve.getTangentAt(r.u[k], tan3);
        qc.setFromAxisAngle(yAxis, Math.atan2(tan3.x, tan3.z));
        m4c.compose(pos3, qc, one);
        r.mesh.setMatrixAt(k, m4c);
      }
      r.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  placeRiders(0);
  let lastRide = 0;

  // ---- huts ----
  const wood = new THREE.MeshStandardMaterial({ color: 0xc98b52, roughness: 0.9 });
  const roof = new THREE.MeshStandardMaterial({ color: 0x7a3b2e, roughness: 0.8 });
  for (const poi of resort.pois.filter((p) => p.kind === 'hut' && inCrop(p.pos[0], p.pos[1]))) {
    const g = toWorld(poi.pos[0], poi.pos[1]);
    const house = new THREE.Mesh(new THREE.BoxGeometry(30, 20, 24), wood);
    house.position.set(g.x, g.y + 10, g.z);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(26, 18, 4), roof);
    cap.position.set(g.x, g.y + 29, g.z);
    cap.rotation.y = Math.PI / 4;
    statics.add(house, cap);
  }

  // ---- place icons: the same black squares with white icons as the 2D map ----
  for (const poi of resort.pois.filter((p) => p.kind !== 'home' && POI_ICON[p.kind] && inCrop(p.pos[0], p.pos[1]))) {
    const s = poiSprite(POI_ICON[poi.kind], () => redraw());
    s.position.copy(toWorld(poi.pos[0], poi.pos[1], poi.kind === 'hut' ? 32 : 40)); // just above the hut
    statics.add(s);
    pickables.push({ pos: s.position.clone(), title: poi.name });
  }

  // ---- our stay ----
  for (const poi of resort.pois.filter((p) => p.kind === 'home' && inCrop(p.pos[0], p.pos[1]))) {
    const g = toWorld(poi.pos[0], poi.pos[1]);
    const house = new THREE.Mesh(new THREE.BoxGeometry(40, 26, 30), new THREE.MeshStandardMaterial({ color: 0xf3e6cf, roughness: 0.9 }));
    house.position.set(g.x, g.y + 13, g.z);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(34, 22, 4), new THREE.MeshStandardMaterial({ color: 0x7cc4ff, emissive: 0x7cc4ff, emissiveIntensity: 0.25, roughness: 0.7 }));
    cap.position.set(g.x, g.y + 37, g.z);
    cap.rotation.y = Math.PI / 4;
    const icon = poiSprite('home', () => redraw());
    icon.position.copy(toWorld(poi.pos[0], poi.pos[1], 70));
    statics.add(house, cap, icon);
    pickables.push({ pos: icon.position.clone(), title: poi.name });
  }

  // ---- forest: spruces below the tree line, kept off the pistes. Each tree is a trunk and
  // stacked tiers (fewer on "eco"), turned and leaning a little, in a spread of greens; on "high"
  // the upper ones carry snow. ----
  const tree = spruceGeometry(Q.tiers);
  const treeMat = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.92, vertexColors: true });
  const MAX_TREES = Q.trees;
  const forest = new THREE.InstancedMesh(tree, treeMat, MAX_TREES);
  const snowCaps = Q.snowOnTrees ? new THREE.InstancedMesh(snowCapGeometry(), new THREE.MeshStandardMaterial({ color: 0xf4f8ff, flatShading: true, roughness: 0.85 }), MAX_TREES) : null;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const tint = new THREE.Color();
  let count = 0;
  let caps = 0;
  for (let k = 0; k < MAX_TREES * 4 && count < MAX_TREES; k++) {
    const lat = CROP.s + r() * (CROP.n - CROP.s);
    const lng = CROP.w + r() * (CROP.e - CROP.w);
    const h = height(lat, lng);
    if (h > SNOWLINE - 40 - r() * 80 || h < 900) continue;
    const slope = Math.abs(height(lat + 0.0002, lng) - height(lat - 0.0002, lng)) / 44 + Math.abs(height(lat, lng + 0.0003) - height(lat, lng - 0.0003)) / 46;
    if (slope > 1.1) continue;
    if (pistePaths.some((path) => projectOnPath(lat, lng, path).dist < 45)) continue;
    if (resort.lifts.some((l) => projectOnPath(lat, lng, l.path).dist < 25)) continue;
    // smaller and sparser towards the tree line
    const toLine = Math.max(0, Math.min(1, (SNOWLINE - h) / 500));
    const s = (0.55 + r() * 0.55) * (0.65 + 0.35 * toLine);
    const v = toWorld(lat, lng);
    euler.set((r() - 0.5) * 0.08, r() * Math.PI * 2, (r() - 0.5) * 0.08);
    q.setFromEuler(euler);
    m4.compose(v, q, new THREE.Vector3(s, s * (0.85 + r() * 0.45), s));
    forest.setMatrixAt(count, m4);
    // dark spruce greens, a few bluer or yellower; darker in the valley
    const g = 0.22 + r() * 0.1 - (1 - toLine) * 0.03;
    forest.setColorAt(count, tint.setRGB(0.07 + r() * 0.06, g, 0.16 + r() * 0.08));
    if (snowCaps && h > SNOWLINE - 380) snowCaps.setMatrixAt(caps++, m4);
    count++;
  }
  forest.count = count;
  scene.add(forest);
  if (snowCaps) {
    snowCaps.count = caps;
    scene.add(snowCaps);
  }

  // ---- crew and meetups live in their own group ----
  const dynamic = new THREE.Group();
  scene.add(dynamic);
  dynamicRef.current = dynamic;

  let raf = 0; // pending frame; see redraw() below
  let rideTimer = 0;
  // ---- camera & controls ----
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = 1.32;
  // one finger turns and tilts, two fingers pinch to zoom and drag to move (mouse: left turns,
  // right moves, wheel zooms)
  controls.minDistance = 700;
  controls.maxDistance = 11000;
  controls.autoRotate = false;
  controls.autoRotateSpeed = 0.35;
  controls.zoomToCursor = true; // pinch and wheel zoom towards your fingers, not the middle
  controls.addEventListener('start', () => {
    controls.autoRotate = false;
    if (!anim?.soft) anim = null; // grabbing the map takes over from a flight (a follow glide keeps going)
  });
  controls.addEventListener('change', () => redraw());
  let introTurn = 0;
  // home: every piste in view, centred, clear of the buttons on top and the crew sheet below,
  // whatever the shape of the screen. Found by projecting the pistes with a stand-in camera.
  const homePts: THREE.Vector3[] = [];
  for (const path of pistePaths) path.forEach(([lat, lng], i) => i % 3 === 0 && inCrop(lat, lng) && homePts.push(toWorld(lat, lng)));
  const homeView = () => {
    const dir = new THREE.Vector3(-0.24, 0.78, 0.6).normalize(); // from the south-southwest, high enough to see every piste
    const cam = camera.clone();
    const target = homePts.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(homePts.length || 1);
    const ndc = new THREE.Vector3();
    const extent = (d: number) => {
      cam.position.copy(target).addScaledVector(dir, d);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
      for (const p of homePts) {
        ndc.copy(p).project(cam);
        x0 = Math.min(x0, ndc.x); x1 = Math.max(x1, ndc.x); y0 = Math.min(y0, ndc.y); y1 = Math.max(y1, ndc.y);
      }
      return { x0, x1, y0, y1 };
    };
    // the room left for the mountain, in screen units (-1..1): toggles on top, crew sheet below
    const X = 0.86, TOP = 0.7, BOTTOM = -0.42;
    let d = 4000;
    for (let round = 0; round < 4; round++) {
      let lo = controls.minDistance, hi = controls.maxDistance;
      for (let i = 0; i < 18; i++) {
        const mid = (lo + hi) / 2;
        const e = extent(mid);
        if (e.x1 - e.x0 <= 2 * X && e.y1 - e.y0 <= TOP - BOTTOM) hi = mid;
        else lo = mid;
      }
      d = hi;
      // slide the target so the pistes sit in the middle of that room
      const e = extent(d);
      const halfW = d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect;
      const halfH = d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
      target.addScaledVector(right, ((e.x0 + e.x1) / 2) * halfW);
      target.addScaledVector(up, ((e.y0 + e.y1) / 2 - (TOP + BOTTOM) / 2) * halfH);
    }
    return { target, cam: target.clone().addScaledVector(dir, d) };
  };

  // camera flights: eased, and arcing up over the mountain when they go far, like a drone would
  let anim: { from: THREE.Vector3; to: THREE.Vector3; cFrom: THREE.Vector3; cTo: THREE.Vector3; t0: number; ms: number; lift: number; ease: (k: number) => number; done?: () => void; soft?: boolean } | null = null;
  const fly = (target: THREE.Vector3, cam: THREE.Vector3, opts: { ms?: number; ease?: (k: number) => number; done?: () => void } = {}) => {
    controls.autoRotate = false;
    const dist = target.distanceTo(controls.target);
    const ms = REDUCE ? 1 : (opts.ms ?? Math.min(1500, 650 + dist * 0.18));
    anim = { from: controls.target.clone(), to: target, cFrom: camera.position.clone(), cTo: cam, t0: performance.now(), ms, lift: Math.min(1800, dist * 0.35), ease: opts.ease ?? easeInOut, done: opts.done };
    redraw();
  };
  const flyTo = (target: THREE.Vector3, dist = 2600) => {
    // keep the heading, but settle at a pleasant tilt
    const dir = camera.position.clone().sub(controls.target).setY(0).normalize().multiplyScalar(dist * 0.78).setY(dist * 0.62);
    fly(target, target.clone().add(dir));
  };

  // a card over the bottom of the map: shift the picture up so what's in the middle of the
  // view (who you tapped, where you fly to) stays above it
  let inset = 0;
  const applyInset = () => {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    if (inset < 0.5) camera.clearViewOffset();
    else camera.setViewOffset(w, h, 0, inset / 2, w, h);
  };
  const resize = () => {
    const w = host.clientWidth || 1;
    const h = host.clientHeight || 1;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / h;
    applyInset();
    camera.updateProjectionMatrix();
    redraw();
  };

  // Render on demand: a frame when something changed, and keep going only while the camera is
  // still moving (fly-to, damping after a swipe, the intro turn).
  // names that would overlap on screen: only the first of each crowd keeps its tag
  const proj = new THREE.Vector3();
  const declutter = () => {
    const list = [...crewRef.current.values()].filter((c) => c.sprite.userData.bare && c.sprite.parent);
    const H = renderer.domElement.clientHeight || 1;
    const W = renderer.domElement.clientWidth || 1;
    const unit = H / (2 * Math.tan(((camera.fov / 2) * Math.PI) / 180));
    const show = crowdNames(
      list.map((c) => {
        proj.copy(c.sprite.position).project(camera);
        return { x: ((proj.x + 1) / 2) * W, y: ((1 - proj.y) / 2) * H, nameW: c.sprite.userData.nameW as number, k: (c.sprite.scale.x * unit) / 120, me: c.me, t: c.t };
      })
    );
    list.forEach((c, i) => {
      const mat = c.sprite.material as THREE.SpriteMaterial;
      const want = (show[i] ? c.sprite.userData.full : c.sprite.userData.bare) as THREE.Texture;
      if (mat.map !== want) mat.map = want;
    });
  };
  const loop = (now: number) => {
    raf = 0;
    if (anim) {
      const k = Math.min(1, (now - anim.t0) / anim.ms);
      const e = anim.ease(k);
      if (anim.soft) {
        // a follow glide moves the view along without touching the angle, so turning and
        // zooming around the person keeps working while they move
        const step = new THREE.Vector3().lerpVectors(anim.from, anim.to, e).sub(controls.target);
        controls.target.add(step);
        camera.position.add(step);
      } else {
        controls.target.lerpVectors(anim.from, anim.to, e);
        camera.position.lerpVectors(anim.cFrom, anim.cTo, e);
        camera.position.y += Math.sin(Math.PI * e) * anim.lift; // the arc
      }
      if (k >= 1) {
        const done = anim.done;
        anim = null;
        done?.();
      }
    }
    const tw = tweensRef.current;
    if (tw.length) tweensRef.current = tw.filter((step) => step(now));
    if (Q.ride && riders.length) {
      placeRiders(lastRide ? Math.min(0.1, (now - lastRide) / 1000) : 0);
      lastRide = now;
    }
    controls.update();
    declutter();
    renderer.render(scene, camera);
    placeTip();
    // damping eases out for hundreds of frames in steps nobody can see; stop below 30 cm a frame
    const moved = camera.position.distanceTo(lastCam) + controls.target.distanceTo(lastTarget);
    lastCam.copy(camera.position);
    lastTarget.copy(controls.target);
    if (anim || controls.autoRotate || moved > 0.3) redraw();
    // people gliding along between updates: smooth enough at 25 frames a second, and it saves the battery
    else if (tweensRef.current.length) {
      if (!tweenTimer) tweenTimer = window.setTimeout(() => ((tweenTimer = 0), redraw()), 40);
    }
    // riding chairs keep the map drawing (20 or 30 frames a second), only while it's on screen
    else if (Q.ride && riders.length && document.visibilityState === 'visible' && !rideTimer) rideTimer = window.setTimeout(() => ((rideTimer = 0), redraw()), 1000 / Q.fps);
  };
  // ---- names on a tap: a small label over the nearest station, place or piste sign ----
  const tip = document.createElement('div');
  tip.className = 'map3d-tip';
  tip.hidden = true;
  host.appendChild(tip);
  let tipAt: THREE.Vector3 | null = null;
  const screenOf = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    return { x: ((p.x + 1) / 2) * host.clientWidth, y: ((1 - p.y) / 2) * host.clientHeight, behind: p.z > 1 };
  };
  function placeTip() {
    if (!tipAt) return;
    const { x, y, behind } = screenOf(tipAt);
    tip.hidden = behind;
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, calc(-100% - 18px))`;
  }
  let down: { x: number; y: number; t: number } | null = null;
  const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY, t: performance.now() });
  // moving the map is a two-finger drag (both fingers travel together, unlike a pinch) or a
  // right-button drag with a mouse
  let userPan: (() => void) | null = null;
  let select: ((uid: string) => void) | null = null;
  let meet: ((id: string) => void) | null = null;
  const pointers = new Map<number, { x: number; y: number }>();
  let panFrom: { x: number; y: number } | null = null;
  const mid = () => {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const onPanDown = (e: PointerEvent) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    panFrom = pointers.size === 2 ? mid() : e.pointerType === 'mouse' && e.button === 2 ? { x: e.clientX, y: e.clientY } : null;
  };
  const onPanMove = (e: PointerEvent) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!panFrom) return;
    const now = pointers.size === 2 ? mid() : { x: e.clientX, y: e.clientY };
    if (Math.hypot(now.x - panFrom.x, now.y - panFrom.y) > 14) {
      userPan?.();
      panFrom = null; // once per gesture
    }
  };
  const onPanUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    panFrom = null;
  };
  renderer.domElement.addEventListener('pointerdown', onPanDown);
  renderer.domElement.addEventListener('pointermove', onPanMove);
  renderer.domElement.addEventListener('pointerup', onPanUp);
  renderer.domElement.addEventListener('pointercancel', onPanUp);
  let lastTap = { t: 0, x: 0, y: 0 };
  const ray = new THREE.Raycaster();
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || performance.now() - down.t > 500) return;
    const r = host.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    // a double tap flies in towards that spot on the mountain
    const now = performance.now();
    if (now - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
      lastTap = { t: 0, x: 0, y: 0 };
      ray.setFromCamera(new THREE.Vector2((x / host.clientWidth) * 2 - 1, -(y / host.clientHeight) * 2 + 1), camera);
      const hit = ray.intersectObject(terrain)[0];
      if (hit) flyTo(hit.point, Math.max(controls.minDistance * 1.1, camera.position.distanceTo(controls.target) * 0.5));
      return;
    }
    lastTap = { t: now, x, y };
    // a person first: their badge is what you most likely meant
    let who: string | null = null;
    let wd = 30;
    for (const [uid, c] of crewRef.current) {
      const sp = screenOf(c.sprite.position);
      const d = Math.hypot(sp.x - x, sp.y - y);
      if (!sp.behind && d < wd) (wd = d), (who = uid);
    }
    if (who && select) {
      tipAt = null;
      tip.hidden = true;
      select(who);
      redraw();
      return;
    }
    // then a meetup pin (the sprite stands on its tip, so aim a little above the spot)
    let pin: string | null = null;
    let pd = 30;
    for (const [id, s] of pins.current) {
      const sp = screenOf(s.position);
      const d = Math.hypot(sp.x - x, sp.y - 22 - y);
      if (!sp.behind && d < pd) (pd = d), (pin = id);
    }
    if (pin && meet) {
      tipAt = null;
      tip.hidden = true;
      meet(pin);
      redraw();
      return;
    }
    let best: (typeof pickables)[number] | null = null;
    let bd = 34;
    for (const p of pickables) {
      const sp = screenOf(p.pos);
      const d = Math.hypot(sp.x - x, sp.y - y);
      if (!sp.behind && d < bd) (bd = d), (best = p);
    }
    tipAt = best ? best.pos : null;
    tip.hidden = !best;
    if (best) {
      tip.replaceChildren();
      const b = document.createElement('b');
      b.textContent = best.title;
      tip.append(b);
      if (best.sub) {
        const sub = document.createElement('span');
        sub.textContent = best.sub;
        tip.append(sub);
      }
    }
    redraw();
  };
  renderer.domElement.addEventListener('pointerdown', onDown);
  renderer.domElement.addEventListener('pointerup', onUp);

  let tweenTimer = 0;
  const lastCam = new THREE.Vector3();
  const lastTarget = new THREE.Vector3();
  function redraw() {
    if (!raf) raf = requestAnimationFrame(loop);
  }
  redrawRef.current = redraw;
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize(); // sizes the canvas and draws the first frame

  // the entrance: start high above, glide down onto the mountain, then a slow turn to show it's 3D
  const { target: t0, cam: c0 } = homeView();
  controls.target.copy(t0).add(new THREE.Vector3(0, -200, 0));
  camera.position.copy(c0).add(new THREE.Vector3(2600, 5200, 3000));
  host.classList.add('map3d-enter');
  requestAnimationFrame(() => host.classList.add('map3d-in'));
  fly(t0, c0, {
    ms: 1900,
    ease: easeOutQuint,
    done: () => {
      controls.autoRotate = true;
      introTurn = window.setTimeout(() => {
        controls.autoRotate = false;
        redraw();
      }, 3500); // a short turn, so it stays framed
    }
  });

  let routeMesh: THREE.Mesh | null = null;
  onReady?.({
    focus: (lat, lng) => flyTo(toWorld(lat, lng)),
    setInset: (px) => {
      const from = inset;
      if (Math.abs(px - from) < 0.5) return;
      tweensRef.current.push(
        tween(320, (k) => {
          inset = from + (px - from) * easeInOut(k);
          applyInset();
          camera.updateProjectionMatrix();
        })
      );
      redraw();
    },
    follow: (lat, lng) => {
      anim = null;
      controls.autoRotate = false;
      const to = toWorld(lat, lng);
      const delta = to.clone().sub(controls.target);
      controls.target.add(delta);
      camera.position.add(delta);
      redraw();
    },
    glide: (lat, lng) => {
      if (anim && !anim.soft) return; // let a flight finish first
      const to = toWorld(lat, lng);
      const delta = to.clone().sub(controls.target);
      if (delta.length() < 0.5) return;
      controls.autoRotate = false;
      anim = { from: controls.target.clone(), to, cFrom: camera.position.clone(), cTo: camera.position.clone().add(delta), t0: performance.now(), ms: REDUCE ? 1 : 1000, lift: 0, ease: easeInOut, soft: true };
      redraw();
    },
    onUserPan: (cb) => {
      userPan = cb;
    },
    onSelect: (cb) => {
      select = cb;
    },
    onMeet: (cb) => {
      meet = cb;
    },
    reset: () => {
      const { target, cam } = homeView();
      fly(target, cam, { ms: 1200 });
    },
    showRoute: (line) => {
      if (routeMesh) {
        scene.remove(routeMesh);
        disposeObject(routeMesh);
        routeMesh = null;
      }
      const geo = line && line.length > 1 ? slopeGeometry(line.map(([a, b]) => [a, b, 0]), 9, 6) : null;
      if (geo) {
        routeMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffd60a, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6 }));
        routeMesh.renderOrder = 20;
        scene.add(routeMesh);
      }
      redraw();
    }
  });

  return () => {
    cancelAnimationFrame(raf);
    clearTimeout(introTurn);
    clearTimeout(rideTimer);
    clearTimeout(tweenTimer);
    tweensRef.current = [];
    tip.remove();
    redrawRef.current = () => {};
    ro.disconnect();
    controls.dispose();
    scene.traverse(disposeObject);
    renderer.dispose();
    renderer.domElement.remove();
    dynamicRef.current = null;
    toWorldRef.current = null;
    seatRef.current = null;
  };
}

// ---------- sprites ----------

/** A badge of someone whose position is getting old: faded, then fainter still. */
function fade(sprite: THREE.Sprite, age: 'live' | 'stale' | 'old') {
  const m = sprite.material as THREE.SpriteMaterial;
  const o = age === 'live' ? 1 : age === 'stale' ? 0.55 : 0.32;
  if (m.opacity !== o) {
    m.opacity = o;
    m.needsUpdate = true;
  }
}

/** Labels keep the same size on screen at any zoom (sizeAttenuation off); width is a fraction of the view. */
// A sprite with sizeAttenuation off spans scale × SPRITE_K × the canvas height on screen
// (SPRITE_K = 1 / (2·tan(fov/2)) for the 38° camera). Label canvases are drawn at exactly that
// many device pixels and sampled without mipmaps, so text stays crisp instead of smeared.
const SPRITE_K = 1 / (2 * Math.tan((38 * Math.PI) / 360));
let spritePx = SPRITE_K * 700 * 2;

function crisp(tex: THREE.CanvasTexture) {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function canvasSprite(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, screenWidth: number) {
  const c = document.createElement('canvas');
  const k = Math.max(0.5, (screenWidth * spritePx) / w);
  c.width = Math.round(w * k);
  c.height = Math.round(h * k);
  const ctx = c.getContext('2d')!;
  ctx.scale(c.width / w, c.height / h);
  draw(ctx);
  const tex = crisp(new THREE.CanvasTexture(c));
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  s.scale.set(screenWidth, (screenWidth * h) / w, 1);
  s.renderOrder = 10;
  return s;
}

function pisteSprite(label: string, color: string, diamond = false) {
  return canvasSprite(64, 44, (ctx) => {
    ctx.fillStyle = color;
    if (diamond) {
      // the ski route's number sits in a red diamond, as on the piste map
      ctx.beginPath();
      ctx.moveTo(32, 1);
      ctx.lineTo(53, 22);
      ctx.lineTo(32, 43);
      ctx.lineTo(11, 22);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 3;
      ctx.stroke();
    } else {
      // a round sign with a white ring, like the piste map (a pill for a shared "1|8")
      ctx.beginPath();
      if (label.length > 2) ctx.roundRect(5, 4, 54, 36, 18);
      else ctx.arc(32, 22, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${label.length > 2 ? 15 : label.length > 1 ? 17 : 20}px "Inter Tight", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 32, 23);
  }, 0.021);
}

/** A black rounded square with a white icon, drawn from the same SVG paths as the 2D pins. */
function poiSprite(icon: IconName, onLoad: () => void) {
  const c = document.createElement('canvas');
  c.width = c.height = Math.max(32, Math.round(0.017 * spritePx));
  const ctx = c.getContext('2d')!;
  ctx.scale(c.width / 64, c.height / 64);
  ctx.fillStyle = '#0b1324';
  roundRect(ctx, 4, 4, 56, 56, 14);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  const tex = crisp(new THREE.CanvasTexture(c));
  const img = new Image();
  img.onload = () => {
    ctx.drawImage(img, 14, 14, 36, 36);
    tex.needsUpdate = true;
    onLoad();
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" ${iconHtml(icon, 36, '#ffffff').slice(5)}`)}`;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  s.scale.set(0.017, 0.017, 1);
  s.renderOrder = 9;
  return s;
}

/** Groomed-snow texture for a slope: the piste colour with corduroy lines and bright edges. Dashed for the ski route. */
function slopeTexture(color: string, dashed: boolean) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  if (dashed) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 64, 40);
  } else {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    for (let x = 10; x < 54; x += 6) ctx.fillRect(x, 0, 2, 64); // corduroy
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fillRect(0, 0, 4, 64);
    ctx.fillRect(60, 0, 4, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function badgeSprite(name: string, color: string, me: boolean, photo?: string, onPhoto?: () => void) {
  const sprite = canvasSprite(120, 92, (ctx) => drawBadge(ctx, name, color, me), 0.05);
  const full = (sprite.material as THREE.SpriteMaterial).map as THREE.CanvasTexture;
  // the same badge without the name tag: shown where people stand so close their names would overlap
  const bare = canvasSprite(120, 92, (ctx) => drawBadge(ctx, name, color, me, undefined, false), 0.05);
  const bareTex = (bare.material as THREE.SpriteMaterial).map as THREE.CanvasTexture;
  bare.material.dispose();
  sprite.userData = { full, bare: bareTex, nameW: nameWidth(name) };
  if (photo) {
    // the face replaces the initial once the picture has decoded
    const img = new Image();
    img.onload = () => {
      for (const [tex, withName] of [[full, true], [bareTex, false]] as const) {
        const c = tex.image as HTMLCanvasElement;
        const ctx = c.getContext('2d')!;
        ctx.setTransform(c.width / 120, 0, 0, c.height / 92, 0, 0);
        ctx.clearRect(0, 0, 120, 92);
        drawBadge(ctx, name, color, me, img, withName);
        tex.needsUpdate = true;
      }
      onPhoto?.();
    };
    img.src = photo;
  }
  return sprite;
}

let measure: CanvasRenderingContext2D | null = null;
/** How wide a name tag is, in the badge's own 120-wide units. */
function nameWidth(name: string) {
  measure ??= document.createElement('canvas').getContext('2d');
  if (!measure) return 60;
  measure.font = '700 16px "Inter Tight", system-ui, sans-serif';
  return Math.min(120, measure.measureText(name).width + 14);
}

/**
 * Where friends stand close together (the lift queue, a hut), only the first name of each crowd is
 * drawn: you, then whoever updated most recently. The rest keep their circle, so nobody disappears.
 */
export function crowdNames(items: { x: number; y: number; nameW: number; k: number; me: boolean; t: number }[]): boolean[] {
  const order = items.map((_, i) => i).sort((a, b) => Number(items[b].me) - Number(items[a].me) || items[b].t - items[a].t);
  const shown: number[] = [];
  const out = items.map(() => true);
  for (const i of order) {
    const a = items[i];
    const clash = shown.some((j) => {
      const b = items[j];
      return Math.abs(a.x - b.x) < ((a.nameW * a.k + b.nameW * b.k) / 2) + 4 && Math.abs(a.y - b.y) < 26 * Math.max(a.k, b.k);
    });
    if (clash) out[i] = false;
    else shown.push(i);
  }
  return out;
}

function drawBadge(ctx: CanvasRenderingContext2D, name: string, color: string, me: boolean, img?: HTMLImageElement, withName = true) {
  {
    ctx.beginPath();
    ctx.arc(60, 30, me ? 24 : 20, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (img) {
      const r = me ? 21.5 : 17.5;
      ctx.save();
      ctx.beginPath();
      ctx.arc(60, 30, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, 60 - r, 30 - r, r * 2, r * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = '#06162f';
      ctx.font = '800 18px "Inter Tight", system-ui, sans-serif';
      ctx.fillText(name.slice(0, 1).toUpperCase(), 60, 31);
    }
    if (!withName) return;
    ctx.font = '700 16px "Inter Tight", system-ui, sans-serif';
    const w = ctx.measureText(name).width + 14;
    ctx.fillStyle = 'rgba(8,17,42,.9)';
    roundRect(ctx, 60 - w / 2, 60, w, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(name, 60, 73);
  }
}

function pinSprite(color: string) {
  return canvasSprite(60, 76, (ctx) => {
    ctx.beginPath();
    ctx.arc(30, 28, 22, Math.PI, 0);
    ctx.lineTo(30, 72);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(30, 28, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }, 0.028);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function skyTexture(day: boolean) {
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  const stops = day ? ['#9cc3ea', '#cfe2f5', '#eef4fa'] : ['#050c1e', '#14295c', '#3a5fa8'];
  g.addColorStop(0, stops[0]);
  g.addColorStop(0.55, stops[1]);
  g.addColorStop(1, stops[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeObject(o: THREE.Object3D) {
  const mesh = o as THREE.Mesh;
  (o.userData?.bare as THREE.Texture | undefined)?.dispose();
  (o.userData?.full as THREE.Texture | undefined)?.dispose();
  mesh.geometry?.dispose?.();
  const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
  for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
    (m as THREE.SpriteMaterial).map?.dispose();
    m.dispose();
  }
}


// ---------- little animations ----------

/** One step of an animation; returns false once it's done. */
export type Tween = (now: number) => boolean;

const REDUCE = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function tween(ms: number, apply: (k: number) => void, done?: () => void): Tween {
  if (REDUCE) ms = 1;
  let t0 = -1;
  return (now) => {
    if (t0 < 0) t0 = now;
    const k = Math.min(1, (now - t0) / ms);
    apply(k);
    if (k >= 1) done?.();
    return k < 1;
  };
}

const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOutQuint = (k: number) => 1 - Math.pow(1 - k, 5);
/** overshoots a little and settles, for things popping in */
const springOut = (k: number) => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);
/** lands and bounces twice, for pins dropping onto the map */
function bounceOut(k: number) {
  const n = 7.5625;
  const d = 2.75;
  if (k < 1 / d) return n * k * k;
  if (k < 2 / d) return n * (k -= 1.5 / d) * k + 0.75;
  if (k < 2.5 / d) return n * (k -= 2.25 / d) * k + 0.9375;
  return n * (k -= 2.625 / d) * k + 0.984375;
}

// ---------- graphics levels ----------

export type Graphics = 'eco' | 'balanced' | 'high';
// `fps`: how often the riding chairs redraw the map
const GFX: Record<Graphics, { pixelRatio: number; antialias: boolean; trees: number; tiers: number; detail: boolean; chairs: boolean; ride: boolean; fps: number; snowOnTrees: boolean }> = {
  eco: { pixelRatio: 1, antialias: false, trees: 1200, tiers: 1, detail: false, chairs: false, ride: false, fps: 0, snowOnTrees: false },
  balanced: { pixelRatio: 1.5, antialias: true, trees: 2600, tiers: 3, detail: true, chairs: true, ride: true, fps: 20, snowOnTrees: false },
  high: { pixelRatio: 2, antialias: true, trees: 4200, tiers: 4, detail: true, chairs: true, ride: true, fps: 30, snowOnTrees: true }
};

/** A spruce: a short trunk and `tiers` cones stacked and narrowing, ~52 m tall at scale 1. */
function spruceGeometry(tiers: number) {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, c: number) => {
    const col = new THREE.Color(c);
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [col.r, col.g, col.b][i % 3]), 3));
    return g;
  };
  const trunk = new THREE.CylinderGeometry(2, 2.8, 12, 5);
  trunk.translate(0, 6, 0);
  parts.push(paint(trunk, 0x3a2a1e));
  if (tiers <= 1) {
    const cone = new THREE.ConeGeometry(15, 46, 6);
    cone.translate(0, 8 + 23, 0);
    parts.push(paint(cone, 0xffffff));
  } else {
    for (let i = 0; i < tiers; i++) {
      const k = i / tiers;
      const rad = 17 * (1 - k * 0.72);
      const hgt = 26 * (1 - k * 0.35);
      const cone = new THREE.ConeGeometry(rad, hgt, 7);
      cone.translate(0, 8 + i * 11 + hgt / 2, 0);
      parts.push(paint(cone, 0xffffff));
    }
  }
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
  merged.computeVertexNormals();
  return merged;
}

/** Snow on the upper tiers of a spruce, the same size so it sits on the tree. */
function snowCapGeometry() {
  const cap = new THREE.ConeGeometry(8.5, 13, 7);
  cap.translate(0, 8 + 3 * 11 + 6, 0);
  const brim = new THREE.ConeGeometry(12.5, 5, 7);
  brim.translate(0, 8 + 2 * 11 + 18, 0);
  return mergeGeometries([cap.toNonIndexed(), brim.toNonIndexed()])!;
}

/** What hangs from the cable: a chair (seat, back, safety bar), a cabin, or a T-bar. */
function carrierGeometry(kind: Lift['kind']) {
  const parts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    parts.push(g.toNonIndexed());
  };
  if (kind === 'gondola') {
    box(0.8, 7, 0.8, 0, -3.5, 0); // hanger
    box(5, 5.5, 6, 0, -10, 0); // cabin
  } else if (kind === 'tbar' || kind === 'button') {
    box(0.4, 7, 0.4, 0, -3.5, 0);
    box(kind === 'tbar' ? 4 : 1.6, 0.6, 0.6, 0, -7, 0);
  } else {
    const w = kind === 'chair6' ? 11 : 8;
    box(0.6, 9, 0.6, 0, -4.5, 0); // hanger
    box(w, 0.8, 3.2, 0, -10, 0.6); // seat
    box(w, 3.8, 0.6, 0, -8, -1.1); // back
    box(w, 0.4, 0.4, 0, -6.6, 2.6); // safety bar
  }
  return mergeGeometries(parts)!;
}

const carrierMats = new Map<string, THREE.Material>();
function carrierMat(kind: Lift['kind']) {
  const key = kind === 'gondola' ? 'cabin' : 'chair';
  if (!carrierMats.has(key)) carrierMats.set(key, new THREE.MeshStandardMaterial({ color: key === 'cabin' ? 0xd94848 : 0x2b3242, roughness: 0.5, metalness: 0.25 }));
  return carrierMats.get(key)!;
}
