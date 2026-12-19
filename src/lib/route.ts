// "How do I get there?" on the mountain: the fastest way over pistes and lifts to a friend or a
// meetup, like the navigation in Skitude or iSKI. Pistes only go downhill (top → bottom as drawn),
// lifts only up, and you can glide over to a piste right next to yours or walk a few metres to a
// lift. Times are rough (an easy pace with stops, a minute and a half to get on a lift), good
// enough to say "about 12 min: lift 1, then piste 4".
import { resort, type Difficulty, type Lift, type Piste, pisteLines } from '../data/resort';
import { haversine } from './geo';
import type { Pace } from './pace';

/** an easy pace including stops, m/s, by piste colour */
const SKI_V: Record<Difficulty, number> = { green: 5, blue: 6.5, red: 7, black: 7, route: 5.5 };
const LIFT_V: Record<Lift['kind'], number> = { gondola: 5, chair6: 5, chair4: 4.5, tbar: 3, button: 2.5 };
/** queue and getting on */
const BOARD_S = 90;
/** getting on, on top of a measured queue */
const ON_S = 20;
/** points along a piste at most this far apart, so a junction halfway down is found */
const STEP_M = 35;
/** pistes this close touch: you can glide over */
const LINK_M = 35;
/** a lift's station reaches pistes this far away */
const STATION_M = 80;
/** how far off the pistes a start or goal may be */
const REACH_M = 150;

type Kind = 'ski' | 'lift' | 'walk';
interface Edge {
  to: number;
  s: number;
  kind: Kind;
  ref?: string;
}
interface Graph {
  pts: [number, number, number][];
  out: Edge[][];
}

export interface RouteStep {
  kind: 'ski' | 'lift';
  /** piste or lift id */
  id: string;
  seconds: number;
  meters: number;
}
export interface Route {
  seconds: number;
  steps: RouteStep[];
  /** the way, for drawing on the map */
  line: [number, number][];
}

let graph: Graph | null = null;
let pace: Pace | undefined;
let paceKey = '';

/** Route times measured by the crew; the graph is rebuilt only when they really changed. */
export function setRoutePace(p: Pace | undefined) {
  const key = p ? JSON.stringify(p) : '';
  if (key === paceKey) return;
  paceKey = key;
  pace = p;
  graph = null;
}
export const routePace = () => pace;

function densify(line: readonly (readonly number[])[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < line.length; i++) {
    const [la, lo, al] = line[i];
    if (i > 0) {
      const [pa, po, pl] = line[i - 1];
      const d = haversine(pa, po, la, lo);
      const n = Math.floor(d / STEP_M);
      for (let k = 1; k <= n; k++) {
        const f = k / (n + 1);
        out.push([pa + (la - pa) * f, po + (lo - po) * f, (pl ?? 0) + ((al ?? 0) - (pl ?? 0)) * f]);
      }
    }
    out.push([la, lo, al ?? 0]);
  }
  return out;
}

/** gliding over is cheap when it doesn't climb; climbing on foot is slow */
const crossS = (d: number, climb: number) => (climb <= 3 ? d / 3 : d / 1.2 + climb * 8);

export function buildGraph(pistes: Piste[] = resort.pistes, lifts: Lift[] = resort.lifts, pace?: Pace): Graph {
  const pts: [number, number, number][] = [];
  const out: Edge[][] = [];
  const line: number[] = []; // which line a point belongs to
  const add = (p: [number, number, number], l: number) => (pts.push(p), out.push([]), line.push(l), pts.length - 1);
  let lineNo = 0;
  for (const p of pistes) {
    for (const ln of pisteLines(p)) {
      const ids = densify(ln).map((q) => add(q, lineNo));
      lineNo++;
      for (let i = 1; i < ids.length; i++) {
        const d = haversine(pts[ids[i - 1]][0], pts[ids[i - 1]][1], pts[ids[i]][0], pts[ids[i]][1]);
        out[ids[i - 1]].push({ to: ids[i], s: d / (pace?.piste[p.id]?.v ?? SKI_V[p.difficulty]), kind: 'ski', ref: p.id });
      }
    }
  }
  const pisteCount = pts.length;
  // pistes that touch: glide over (both ways, climbing costs)
  for (let a = 0; a < pisteCount; a++) {
    for (let b = a + 1; b < pisteCount; b++) {
      if (line[a] === line[b]) continue;
      if (Math.abs(pts[a][0] - pts[b][0]) > 0.0004) continue; // ~45 m: cheap reject
      const d = haversine(pts[a][0], pts[a][1], pts[b][0], pts[b][1]);
      if (d > LINK_M) continue;
      out[a].push({ to: b, s: crossS(d, pts[b][2] - pts[a][2]), kind: 'walk' });
      out[b].push({ to: a, s: crossS(d, pts[a][2] - pts[b][2]), kind: 'walk' });
    }
  }
  for (const l of lifts) {
    const bottom = l.path[0];
    const top = l.path[l.path.length - 1];
    const b = add([bottom[0], bottom[1], bottom[2] ?? 0], lineNo++);
    const t = add([top[0], top[1], top[2] ?? 0], lineNo++);
    let len = 0;
    for (let i = 1; i < l.path.length; i++) len += haversine(l.path[i - 1][0], l.path[i - 1][1], l.path[i][0], l.path[i][1]);
    const m = pace?.lift[l.id];
    const board = m?.w != null ? m.w + ON_S : BOARD_S;
    const ride = m?.s ?? (l.rideMinutes ? l.rideMinutes * 60 : len / LIFT_V[l.kind]);
    out[b].push({ to: t, s: board + ride, kind: 'lift', ref: l.id });
    for (let i = 0; i < pisteCount; i++) {
      for (const st of [b, t]) {
        const d = haversine(pts[st][0], pts[st][1], pts[i][0], pts[i][1]);
        if (d > STATION_M) continue;
        out[st].push({ to: i, s: crossS(d, pts[i][2] - pts[st][2]), kind: 'walk' });
        out[i].push({ to: st, s: crossS(d, pts[st][2] - pts[i][2]), kind: 'walk' });
      }
    }
  }
  return { pts, out };
}

/** the nearest points of the network, with the time to get there on foot or skis */
function near(g: Graph, lat: number, lng: number, alt?: number) {
  const found: { i: number; d: number }[] = [];
  for (let i = 0; i < g.pts.length; i++) {
    const d = haversine(lat, lng, g.pts[i][0], g.pts[i][1]);
    if (d <= REACH_M) found.push({ i, d });
  }
  found.sort((a, b) => a.d - b.d);
  return found.slice(0, 12).map(({ i, d }) => ({ i, d, s: alt == null ? d / 1.5 : crossS(d, g.pts[i][2] - alt) }));
}

/** small binary heap of [cost, node] */
class Heap {
  private a: [number, number][] = [];
  get size() {
    return this.a.length;
  }
  push(x: [number, number]) {
    const a = this.a;
    a.push(x);
    for (let i = a.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ; ) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * The fastest way from one spot to another on the mountain, or null when either is off the
 * network (in the valley, far off piste) or the way doesn't exist.
 */
export function routeTo(from: { lat: number; lng: number; alt?: number }, to: { lat: number; lng: number }, g: Graph = (graph ??= buildGraph(resort.pistes, resort.lifts, pace))): Route | null {
  const starts = near(g, from.lat, from.lng, from.alt);
  const goals = new Map(near(g, to.lat, to.lng).map((x) => [x.i, x]));
  if (!starts.length || !goals.size) return null;
  // close enough to just go there
  const direct = haversine(from.lat, from.lng, to.lat, to.lng);
  const n = g.pts.length;
  const cost = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const via: (Edge | null)[] = new Array(n).fill(null);
  const heap = new Heap();
  for (const s of starts) {
    if (s.s < cost[s.i]) {
      cost[s.i] = s.s;
      heap.push([s.s, s.i]);
    }
  }
  let best = Infinity;
  let end = -1;
  while (heap.size) {
    const [c, i] = heap.pop();
    if (c > cost[i]) continue;
    if (c >= best) break;
    const goal = goals.get(i);
    if (goal && c + goal.d / 1.5 < best) {
      best = c + goal.d / 1.5;
      end = i;
    }
    for (const e of g.out[i]) {
      const nc = c + e.s;
      if (nc < cost[e.to]) {
        cost[e.to] = nc;
        prev[e.to] = i;
        via[e.to] = e;
        heap.push([nc, e.to]);
      }
    }
  }
  if (direct <= 120 && direct / 1.5 <= best) return { seconds: direct / 1.5, steps: [], line: [[from.lat, from.lng], [to.lat, to.lng]] };
  if (end < 0) return null;
  const path: number[] = [];
  for (let i = end; i >= 0; i = prev[i]) path.push(i);
  path.reverse();
  const steps: RouteStep[] = [];
  for (let k = 1; k < path.length; k++) {
    const e = via[path[k]]!;
    if (e.kind === 'walk' || !e.ref) continue;
    const a = g.pts[path[k - 1]];
    const b = g.pts[path[k]];
    const m = haversine(a[0], a[1], b[0], b[1]);
    const last = steps[steps.length - 1];
    if (last && last.kind === e.kind && last.id === e.ref) {
      last.seconds += e.s;
      last.meters += m;
    } else steps.push({ kind: e.kind as 'ski' | 'lift', id: e.ref, seconds: e.s, meters: m });
  }
  return {
    seconds: best,
    // a few metres over a piste corner isn't a step anyone needs to hear about
    steps: steps.filter((s) => s.kind === 'lift' || s.meters >= 80),
    line: [[from.lat, from.lng], ...path.map((i) => [g.pts[i][0], g.pts[i][1]] as [number, number]), [to.lat, to.lng]]
  };
}
