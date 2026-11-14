import { t } from '../lib/i18n';
// Zettersfeld Lienz (Lienzer Bergbahnen, East Tyrol).
//
// Lift and piste names follow the official lift list and the Bergfex piste map
// (6 lifts, ~21 km of pistes, 1,672–2,278 m), numbered and split as on the official
// Lienzer Bergbahnen map (see withOfficialLayout). The geometry below is a hand-drawn
// approximation good enough for run detection. Run `npm run fetch-osm` on a
// machine with internet access to replace it with exact OpenStreetMap geometry
// (written to src/data/resort.osm.json, which is picked up automatically).

export type Difficulty = 'green' | 'blue' | 'red' | 'black' | 'route';
export type LatLngAlt = [number, number, number];

export interface Piste {
  id: string;
  number: number;
  /** what the piste map shows, e.g. "2a" */
  label?: string;
  name: string;
  /** what the group calls it ("Babypiste"), shown next to the number */
  nick?: string;
  difficulty: Difficulty;
  path: LatLngAlt[]; // top → bottom
  /** side arms and alternative lines of the same piste, also top → bottom */
  branches?: LatLngAlt[][];
  /** groomed width in metres, as drawn on the official piste map (default 40) */
  width?: number;
}

/** The main line plus every branch. */
export const pisteLines = (p: Piste): LatLngAlt[][] => [p.path, ...(p.branches ?? [])];

export interface Lift {
  id: string;
  name: string; // the name the group uses
  official?: string; // the lift company's name
  kind: 'gondola' | 'chair6' | 'chair4' | 'tbar' | 'button';
  path: LatLngAlt[]; // bottom → top
  rideMinutes?: number;
}

export interface Poi {
  id: string;
  name: string;
  kind: 'hut' | 'lift' | 'park' | 'kids' | 'summit' | 'meet' | 'home';
  pos: [number, number];
}

export interface Resort {
  name: string;
  center: [number, number];
  bounds: [[number, number], [number, number]];
  pistes: Piste[];
  lifts: Lift[];
  pois: Poi[];
  source: 'approximate' | 'openstreetmap';
}

type Node = LatLngAlt;
const G0: Node = [46.8352, 12.7712, 740];
const G1: Node = [46.8618, 12.7795, 1820];
const SM0: Node = [46.8628, 12.781, 1826];
const SM1: Node = [46.8752, 12.7838, 2218];
const FA0: Node = [46.8598, 12.757, 1672];
const FA1: Node = [46.8738, 12.7712, 2188];
const WB0: Node = [46.866, 12.793, 1880];
const WB1: Node = [46.8758, 12.7905, 2205];
const SK0: Node = [46.8762, 12.786, 2195];
const SK1: Node = [46.8812, 12.7885, 2278];
const BI0: Node = [46.8605, 12.7835, 1800];
const BI1: Node = [46.863, 12.7872, 1858];

// Builds a path from a start node through waypoints to an end node,
// interpolating altitude by distance so every vertex has an elevation.
function path(a: Node, mids: [number, number][], b: Node): LatLngAlt[] {
  const pts: [number, number][] = [[a[0], a[1]], ...mids, [b[0], b[1]]];
  const d = [0];
  for (let i = 1; i < pts.length; i++) {
    const dy = (pts[i][0] - pts[i - 1][0]) * 111_320;
    const dx = (pts[i][1] - pts[i - 1][1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180);
    d.push(d[i - 1] + Math.hypot(dx, dy));
  }
  const total = d[d.length - 1] || 1;
  return pts.map((p, i) => [p[0], p[1], Math.round(a[2] + (b[2] - a[2]) * (d[i] / total))]);
}

const approximate: Resort = {
  name: 'Zettersfeld Lienz',
  center: [46.8685, 12.7795],
  bounds: [
    [46.856, 12.75],
    [46.884, 12.801]
  ],
  source: 'approximate',
  lifts: [
    { id: 'zettersfeldbahn', name: 'Zettersfeldbahn', kind: 'gondola', path: [G0, G1], rideMinutes: 12 },
    { id: 'steinermandl', name: 'Steinermandl', kind: 'chair4', path: [SM0, SM1], rideMinutes: 5 },
    { id: 'faschingalm', name: 'Faschingalm', kind: 'chair6', path: [FA0, FA1], rideMinutes: 7 },
    { id: 'wartschenbrunn', name: 'Wartschenbrunn', kind: 'chair4', path: [WB0, WB1], rideMinutes: 6 },
    { id: 'schoberkoepfl', name: 'Schoberköpfl', kind: 'tbar', path: [SK0, SK1], rideMinutes: 3 },
    { id: 'biedner', name: 'Biedner', kind: 'button', path: [BI0, BI1], rideMinutes: 2 }
  ],
  pistes: [
    { id: 'familienabfahrt', number: 1, name: 'Familienabfahrt', difficulty: 'blue', path: path(SM1, [[46.8735, 12.788], [46.87, 12.7868], [46.8672, 12.7836], [46.8645, 12.785]], G1) },
    { id: 'osthang', number: 2, name: 'Osthang', difficulty: 'black', path: path(WB1, [[46.8725, 12.7946], [46.869, 12.7952]], WB0) },
    { id: 'osthangumfahrung', number: 3, name: 'Osthangumfahrung', difficulty: 'blue', path: path(WB1, [[46.8745, 12.796], [46.871, 12.7985], [46.8675, 12.7965]], WB0) },
    { id: 'mittelhang', number: 4, name: 'Mittelhang', difficulty: 'red', path: path(SM1, [[46.871, 12.784], [46.867, 12.7816]], SM0) },
    { id: 'goldener-pflug', number: 5, name: 'Goldener Pflug', difficulty: 'red', path: path(SM1, [[46.8725, 12.78], [46.868, 12.779]], SM0) },
    { id: 'pflugumfahrung', number: 6, name: 'Pflugumfahrung', difficulty: 'blue', path: path(SM1, [[46.874, 12.7775], [46.87, 12.7765], [46.866, 12.778]], SM0) },
    { id: 'stieglerschuss', number: 7, name: 'Stieglerschuss', difficulty: 'red', path: path(WB1, [[46.872, 12.7915], [46.8685, 12.7905], [46.8655, 12.787]], SM0) },
    { id: 'schoberkoepfl', number: 8, name: 'Schoberköpfl', difficulty: 'red', path: path(SK1, [[46.8795, 12.785], [46.877, 12.7845]], SK0) },
    { id: 'maerchenwiese', number: 9, name: 'Märchenwiese', difficulty: 'blue', path: path(BI1, [[46.862, 12.786]], BI0) },
    { id: 'idlboden', number: 10, name: 'Idlboden', difficulty: 'blue', path: path(WB0, [[46.8645, 12.7895], [46.8625, 12.786]], BI0) },
    { id: 'faschingalm', number: 11, name: 'Faschingalm', difficulty: 'red', path: path(FA1, [[46.8705, 12.768], [46.8665, 12.763], [46.8625, 12.7595]], FA0) },
    { id: 'peheim', number: 12, name: 'Peheim', difficulty: 'red', path: path(FA1, [[46.8715, 12.7735], [46.867, 12.769], [46.863, 12.762]], FA0) },
    { id: 'panorama', number: 13, name: 'Panorama', difficulty: 'blue', path: path(SM1, [[46.8752, 12.779], [46.8745, 12.7745]], FA1) },
    { id: 'bidneralm', number: 14, name: 'Bidneralm', difficulty: 'blue', path: path(FA1, [[46.869, 12.7745], [46.865, 12.777]], G1) },
    { id: 'rottmann', number: 15, name: 'Rottmann (ski route)', difficulty: 'route', path: path(FA1, [[46.876, 12.765], [46.869, 12.758]], FA0) }
  ],
  pois: [
    { id: 'zettersfeld', name: 'Zettersfeld top station', kind: 'meet', pos: [G1[0], G1[1]] },
    { id: 'faschingalm-hut', name: 'Faschingalm hut', kind: 'hut', pos: [FA0[0] + 0.0006, FA0[1] - 0.0004] },
    { id: 'steinermandl-top', name: 'Steinermandl top', kind: 'summit', pos: [SM1[0], SM1[1]] },
    { id: 'schoberkoepfl-top', name: 'Schoberköpfl 2,278 m', kind: 'summit', pos: [SK1[0], SK1[1]] },
    { id: 'sunsite-park', name: 'Sunsite Park', kind: 'park', pos: [46.8695, 12.7808] },
    { id: 'kids', name: 'Kids area', kind: 'kids', pos: [46.8612, 12.7852] }
  ]
};

const osm = import.meta.glob('./resort.osm.json', { eager: true, import: 'default' }) as Record<string, Resort>;

/** OSM rarely tags elevation on pistes; borrow it from the approximate model (inverse-distance weighting). */
function fillAltitudes(r: Resort): Resort {
  const ref = [...approximate.pistes, ...approximate.lifts].flatMap((x) => x.path);
  const alt = (lat: number, lng: number) => {
    let w = 0;
    let a = 0;
    for (const q of ref) {
      const d = Math.hypot((q[0] - lat) * 111_320, (q[1] - lng) * 76_000) + 1;
      const k = 1 / (d * d);
      w += k;
      a += k * q[2];
    }
    return Math.round(a / w);
  };
  const fix = (path: LatLngAlt[]) => path.map((q) => (q[2] ? q : ([q[0], q[1], alt(q[0], q[1])] as LatLngAlt)));
  return { ...r, pistes: r.pistes.map((p) => ({ ...p, path: fix(p.path) })), lifts: r.lifts.map((l) => ({ ...l, path: fix(l.path) })) };
}

/** What our group calls the lifts (OSM id → nickname). */
const NICKNAMES: Record<string, string> = {
  zettersfeldbahn: 'Gondola',
  steinermandl: 'Peppo lift',
  wartschenbrunn: 'Bidner lift',
  faschingalm: 'Fasching lift',
  schoberkopfl: 'Anker lift',
  bidner: 'Pannenkoeken lift'
};
/** Lift codes on the official Lienzer Bergbahnen piste map. */
const LIFT_CODES: Record<string, string> = { zettersfeldbahn: 'Z1', steinermandl: 'Z2', bidner: 'Z3', schoberkopfl: 'Z4', wartschenbrunn: 'Z6', faschingalm: 'Z7' };
const LIFT_KINDS: Record<string, Lift['kind']> = { faschingalm: 'chair6' };
/** Piste numbers as on the official piste map, where OSM differs. */
const PISTE_LABELS: Record<string, string> = { peheimabfahrt: '8a' };
/** What our group calls the pistes and huts. */
const PISTE_NAMES: Record<string, string> = { faschingalm: 'Fasching' };
const POI_NAMES: Record<string, string> = { 'alpengasthof-bidner': 'Bidner', 'die-alm': 'Alm', moar: 'Peppo’s', 'mecki-s': 'Mecki’s' };
/** The fun park ("de speeltuin"): blue 7 from where the Fasching crosses it down to the bottom of the Bidner lift. */
export const PARK_LINE: LatLngAlt[] = [
  [46.86653, 12.79513, 1890],
  [46.86512, 12.79605, 1850],
  [46.86402, 12.79714, 1822],
  [46.86352, 12.79752, 1802],
  [46.86335, 12.79737, 1799],
  [46.8625, 12.79583, 1778]
];
const PARK: Poi = { id: 'fun-park', name: 'Speeltuin', kind: 'park', pos: [PARK_LINE[0][0], PARK_LINE[0][1]] };

/** Our stay, halfway up the Pannenkoeken lift on its left (south-west) side. */
const HOME: Poi = { id: 'pension-zettersfeld', name: 'Zettersfeld', kind: 'home', pos: [46.86312, 12.79312] };
/** Not in OpenStreetMap; position from tirol.at (Vinzenz-Biedner-Hütte, 1,850 m). */
const EXTRA_HUTS: Poi[] = [{ id: 'naturfreundehuette', name: 'Naturfreundehütte', kind: 'hut', pos: [46.86547, 12.80954] }];
/** Ski paths OSM doesn't have, as extra lines on a piste: the traverse from 8a to the Naturfreundehütte. */
const EXTRA_BRANCHES: Record<string, LatLngAlt[][]> = {
  peheimabfahrt: [
    [
      [46.86522, 12.80619, 1876],
      [46.86532, 12.80700, 1870],
      [46.86541, 12.80790, 1863],
      [46.86546, 12.80875, 1856],
      [46.86547, 12.80954, 1850]
    ]
  ]
};
// Only our huts, no peaks: "Pepo's am Berg" sits next to the Alm, and for us Peppo's is the hut at the top.
const HIDDEN_POIS = new Set(['goiselemandl', 'steinermandl', 'schoberkopfl', 'pepo-s-am-berg', 'faschingalm']);

/**
 * OpenStreetMap splits and numbers some pistes differently from the official Lienzer Bergbahnen
 * map. This puts them back the official way, without moving any geometry:
 *  - 1 runs from the Steinermandl over the shared 1|8 stretch and then west, down to the base;
 *  - 8 (our Fasching) leaves 1|8 and goes down to Faschingalm, with the arm from the Bidner lift;
 *  - 3 is black and ends where it meets 2a; the last stretch to the base is 2a;
 *  - the lower part OSM calls "Osthang 2" is 2a, and the right-hand arm of 4 is 4d.
 */
/** Signs for a stretch two pistes share, like 1|8 on the official map. */
export const SHARED_SIGNS: { label: string; difficulty: Difficulty; line: LatLngAlt[]; title: string }[] = [];

function withOfficialLayout(pistes: Piste[]): Piste[] {
  const byId = new Map(pistes.map((p) => [p.id, p]));
  const one = byId.get('familienabfahrt');
  const eight = byId.get('faschingalm');
  const three = byId.get('mittelhang');
  const twoA = byId.get('osthang-red');
  const four = byId.get('pflugabfahrt');
  const near = (a: LatLngAlt, b: LatLngAlt) => Math.hypot((a[0] - b[0]) * 111_320, (a[1] - b[1]) * 76_000);
  const closest = (line: LatLngAlt[], q: LatLngAlt) => line.reduce((best, x, i) => (near(x, q) < near(line[best], q) ? i : best), 0);
  const out = new Map(pistes.map((p) => [p.id, { ...p }]));
  const extra: Piste[] = [];

  if (one && eight && eight.branches?.length) {
    const upper = eight.path; // Z7 top → 1|8 → west to the base
    const lower = eight.branches[0]; // Bidner lift top → split → Faschingalm
    const join = closest(upper, one.path[one.path.length - 1]); // where 1 meets 8
    // the split: the point the two OSM lines share, below the join
    let best = { i: -1, j: 0, d: Infinity };
    upper.forEach((a, i) => lower.forEach((b, j) => i > join && near(a, b) < best.d && (best = { i, j, d: near(a, b) })));
    if (best.d < 15) {
      SHARED_SIGNS.push({ label: '1|8', difficulty: 'blue', line: upper.slice(join, best.i + 1), title: t('Blue 1 and 8, together', 'Blauw 1 en 8, samen') });
      out.set('familienabfahrt', { ...out.get('familienabfahrt')!, path: [...one.path, ...upper.slice(join + 1)] });
      out.set('faschingalm', {
        ...out.get('faschingalm')!,
        path: [...upper.slice(0, best.i + 1), ...lower.slice(best.j + 1)],
        branches: [lower.slice(0, best.j + 1), ...eight.branches.slice(1)]
      });
    }
  }
  if (three && twoA) {
    const meet = closest(three.path, twoA.path[twoA.path.length - 1]);
    if (meet > 0 && meet < three.path.length - 1) {
      out.set('mittelhang', { ...out.get('mittelhang')!, difficulty: 'black', path: three.path.slice(0, meet + 1) });
      out.set('osthang-red', { ...out.get('osthang-red')!, path: [...twoA.path, ...three.path.slice(meet + 1)] });
    }
  }
  if (four && (four.branches?.length ?? 0) >= 2) {
    out.set('pflugabfahrt', { ...out.get('pflugabfahrt')!, branches: four.branches!.filter((_, i) => i !== 1) });
    extra.push({ id: 'pflugabfahrt-4d', number: 4, label: '4d', name: 'Pflugabfahrt', difficulty: 'red', path: four.branches![1] });
  }
  // one 2a, as on the map: the run down to the base is the main line, the loop round the
  // black 2 is its arm
  const lower = out.get('osthang-red');
  const loop = out.get('osthang-umfahrung');
  if (lower && loop) {
    out.set('osthang-red', { ...lower, branches: [...(lower.branches ?? []), loop.path, ...(loop.branches ?? [])] });
    out.delete('osthang-umfahrung');
  }
  return [...pistes.filter((p) => out.has(p.id)).map((p) => out.get(p.id)!), ...extra];
}

/** Piste numbers as on the official piste map, where OSM differs. */
const OFFICIAL_LABELS: Record<string, string> = { 'osthang-red': '2a' };
/** Widths as drawn on the official map: the long blue runs are the broad ones. */
const WIDTHS: Record<string, number> = {
  faschingalm: 70,
  familienabfahrt: 55,
  idlboden: 45,
  'osthang-red': 45,
  'osthang-umfahrung': 40,
  osthang: 35,
  mittelhang: 40,
  pflugabfahrt: 38,
  pflugumfahrung: 38,
  'pflugabfahrt-4d': 30,
  stieglerschuss: 30,
  schoberkopflabfahrt: 34,
  marchenabfahrt: 34,
  panoramaabfahrt: 34,
  peheimabfahrt: 40,
  babypiste: 50
};

/**
 * The baby piste: the gentle slopes either side of our stay (blue 10 and the arm of blue 1 that
 * runs past Zettersfeld) are one green piste for the group, "Groen 1 · Babypiste".
 */
function withBabyPiste(pistes: Piste[]): Piste[] {
  const near = (l: LatLngAlt[]) => Math.min(...l.map((q) => Math.hypot((q[0] - HOME.pos[0]) * 111_320, (q[1] - HOME.pos[1]) * 76_000)));
  const one = pistes.find((p) => p.id === 'familienabfahrt');
  const ten = pistes.find((p) => p.id === 'bidneralm');
  const i = one?.branches?.findIndex((l) => near(l) < 60) ?? -1;
  const lines = [...(one && i >= 0 ? [one.branches![i]] : []), ...(ten ? [ten.path] : [])];
  if (!lines.length) return pistes;
  const baby: Piste = { id: 'babypiste', number: 1, label: '1', name: 'Babypiste', nick: 'Babypiste', difficulty: 'green', path: lines[0], branches: lines.slice(1) };
  return [
    ...pistes.filter((p) => p !== ten).map((p) => (p === one && i >= 0 ? { ...p, branches: p.branches!.filter((_, k) => k !== i) } : p)),
    baby
  ];
}

function withGroupNames(r: Resort): Resort {
  return {
    ...r,
    pistes: withBabyPiste(withOfficialLayout(r.pistes))
      .map((p) => {
        const label = OFFICIAL_LABELS[p.id] ?? PISTE_LABELS[p.id] ?? p.label ?? String(p.number);
        const extra = EXTRA_BRANCHES[p.id];
        const nick = PISTE_NAMES[p.id] ?? p.nick;
        const piste: Piste = { ...p, name: nick ?? p.name, nick, label, number: parseInt(label), width: WIDTHS[p.id] ?? p.width, ...(extra ? { branches: [...(p.branches ?? []), ...extra] } : {}) };
        return piste;
      })
      .sort((a, b) => parseInt(a.label!) - parseInt(b.label!) || a.label!.localeCompare(b.label!)),
    lifts: r.lifts.map((l) => ({
      ...l,
      kind: LIFT_KINDS[l.id] ?? l.kind,
      ...(NICKNAMES[l.id] ? { official: `${LIFT_CODES[l.id] ? LIFT_CODES[l.id] + ' · ' : ''}${l.name}`, name: NICKNAMES[l.id] } : {})
    })),
    pois: [HOME, PARK, ...EXTRA_HUTS, ...r.pois.filter((p) => !HIDDEN_POIS.has(p.id)).map((p) => ({ ...p, name: POI_NAMES[p.id] ?? p.name }))]
  };
}

const fromOsm = Object.values(osm)[0];
export const resort: Resort = withGroupNames(fromOsm ? fillAltitudes(fromOsm) : approximate);

export const difficultyColor: Record<Difficulty, string> = {
  green: '#2EA44F', // the baby piste
  blue: '#2F7DF6',
  red: '#E5484D',
  black: '#0B0F19',
  route: '#E5484D' // the ski route is drawn red and dashed, like on the piste map
};

export const pisteById = new Map(resort.pistes.map((p) => [p.id, p]));
export const liftById = new Map(resort.lifts.map((l) => [l.id, l]));

/** Branches at least this long (m) get their own number sign on the maps. */
export const SIGN_MIN_M = 350;

/** "Blauw 10 · Babypiste": colour, number and the group's name for it if it has one. */
export const pisteTitle = (p: Piste) => `${difficultyName[p.difficulty]} ${p.label ?? p.number}${p.nick ? ` · ${p.nick}` : ''}`;

export const pisteLabel = (id: string) => pisteById.get(id)?.label ?? '?';
export const difficultyName: Record<Difficulty, string> = {
  get green() {
    return t('Green', 'Groen');
  },
  get blue() {
    return t('Blue', 'Blauw');
  },
  get red() {
    return t('Red', 'Rood');
  },
  get black() {
    return t('Black', 'Zwart');
  },
  get route() {
    return t('Ski route', 'Skiroute');
  }
};
