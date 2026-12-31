// "How do I get there?" on the mountain: the fastest way over pistes and lifts to a friend or a
// meetup, like the navigation in Skitude or iSKI. Pistes only go downhill (top → bottom as drawn),
// lifts only up, and you can glide over to a piste right next to yours or walk a few metres to a
// lift. Times are rough (an easy pace with stops, a minute and a half to get on a lift), good
// enough to say "about 12 min: lift 1, then piste 4".
import { resort, type Difficulty, type Lift, type Piste, pisteLines } from '../data/resort';
import { haversine } from './geo';
import type { Pace } from './pace';
import type { LiftStatus } from './backend/types';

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
  /** lifts: the part of s spent queueing and getting on */
  board?: number;
}
interface Graph {
  pts: [number, number, number][];
  /** the colour of the piste a point lies on; nothing for lift stations */
  level: (Difficulty | undefined)[];
  out: Edge[][];
}

export interface RouteStep {
  kind: 'ski' | 'lift';
  /** piste or lift id */
  id: string;
  seconds: number;
  meters: number;
  /** reported closed today, and there is no way around it */
  closed?: boolean;
  /** reported stopped a moment ago */
  stopped?: boolean;
  /** seconds in the queue someone just stood in; counted in `seconds` */
  queue?: number;
  /** harder than you asked for, and there is no way around it */
  hard?: boolean;
}

/** the hardest piste the route may use; unset = anything */
export type RouteMax = 'blue' | 'red';
export interface RouteOpts {
  /** today's lift reports */
  lifts?: Map<string, LiftStatus>;
  max?: RouteMax;
  now?: number;
}

/** a queue or a stopped lift says something about now, not about an hour from now */
export const FRESH_MS = 30 * 60_000;
/** what a stopped lift costs: they usually start again within minutes */
const STOPPED_S = 10 * 60;
/** Penalties, only for choosing: so high that any way around wins, never part of the time shown. */
const CLOSED_COST = 1e7;
const HARD_COST_PER_M = 100;

/** The ski route is ungroomed, so it counts as harder than red. */
export const tooHard = (d: Difficulty, max?: RouteMax) => !!max && (d === 'black' || d === 'route' || (max === 'blue' && d === 'red'));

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
  const level: (Difficulty | undefined)[] = [];
  const out: Edge[][] = [];
  const line: number[] = []; // which line a point belongs to
  const add = (p: [number, number, number], l: number, d?: Difficulty) => (pts.push(p), out.push([]), line.push(l), level.push(d), pts.length - 1);
  let lineNo = 0;
  for (const p of pistes) {
    for (const ln of pisteLines(p)) {
      const ids = densify(ln).map((q) => add(q, lineNo, p.difficulty));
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
    out[b].push({ to: t, s: board + ride, board, kind: 'lift', ref: l.id });
    for (let i = 0; i < pisteCount; i++) {
      for (const st of [b, t]) {
        const d = haversine(pts[st][0], pts[st][1], pts[i][0], pts[i][1]);
        if (d > STATION_M) continue;
        out[st].push({ to: i, s: crossS(d, pts[i][2] - pts[st][2]), kind: 'walk' });
        out[i].push({ to: st, s: crossS(d, pts[st][2] - pts[i][2]), kind: 'walk' });
      }
    }
  }
  return { pts, out, level };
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
 *
 * Lifts reported closed and pistes harder than `max` are avoided whenever there is another way,
 * however long. When there is none you still get the way, with those steps marked.
 */
export function routeTo(from: { lat: number; lng: number; alt?: number }, to: { lat: number; lng: number }, opts: RouteOpts = {}, g: Graph = (graph ??= buildGraph(resort.pistes, resort.lifts, pace))): Route | null {
  const starts = near(g, from.lat, from.lng, from.alt);
  let ends = near(g, to.lat, to.lng);
  // the goal is on a piste that's too hard: end there, not on an easier one 100 m to the side of it
  const goalLevel = ends.length ? g.level[ends[0].i] : undefined;
  if (goalLevel && tooHard(goalLevel, opts.max)) ends = ends.filter((x) => x.d <= ends[0].d + LINK_M);
  const goals = new Map(ends.map((x) => [x.i, x]));
  if (!starts.length || !goals.size) return null;
  // close enough to just go there
  const direct = haversine(from.lat, from.lng, to.lat, to.lng);
  const now = opts.now ?? Date.now();
  /** what the crew says about a lift right now */
  const news = (id: string) => {
    const st = opts.lifts?.get(id);
    return {
      closed: st?.state === 'closed',
      stopped: st?.state === 'stopped' && now - st.t < FRESH_MS,
      queue: st?.queue && now - st.queue.t < FRESH_MS ? st.queue.s : undefined
    };
  };
  /** real seconds: the queue someone just stood in replaces the usual one */
  const time = (e: Edge) => {
    if (e.kind !== 'lift' || !e.ref) return e.s;
    const { queue, stopped } = news(e.ref);
    return e.s + (queue != null ? queue + ON_S - (e.board ?? 0) : 0) + (stopped ? STOPPED_S : 0);
  };
  const penalty = (e: Edge, i: number) => {
    if (e.kind === 'lift') return e.ref && news(e.ref).closed ? CLOSED_COST : 0;
    const d = g.level[e.to];
    if (!d || !tooHard(d, opts.max)) return 0;
    return HARD_COST_PER_M * haversine(g.pts[i][0], g.pts[i][1], g.pts[e.to][0], g.pts[e.to][1]);
  };
  const n = g.pts.length;
  const secs = new Float64Array(n);
  const cost = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const via: (Edge | null)[] = new Array(n).fill(null);
  const heap = new Heap();
  for (const s of starts) {
    if (s.s < cost[s.i]) {
      cost[s.i] = s.s;
      secs[s.i] = s.s;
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
      const s = time(e);
      const nc = c + s + penalty(e, i);
      if (nc < cost[e.to]) {
        cost[e.to] = nc;
        secs[e.to] = secs[i] + s;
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
      last.seconds += time(e);
      last.meters += m;
    } else {
      const step: RouteStep = { kind: e.kind as 'ski' | 'lift', id: e.ref, seconds: time(e), meters: m };
      if (e.kind === 'lift') {
        const { closed, stopped, queue } = news(e.ref);
        if (closed) step.closed = true;
        else if (stopped) step.stopped = true;
        if (queue != null) step.queue = queue;
      } else if (tooHard(g.level[path[k]]!, opts.max)) step.hard = true;
      steps.push(step);
    }
  }
  return {
    seconds: secs[end] + goals.get(end)!.d / 1.5,
    // a few metres over a piste corner isn't a step anyone needs to hear about
    steps: steps.filter((s) => s.kind === 'lift' || s.meters >= 80),
    line: [[from.lat, from.lng], ...path.map((i) => [g.pts[i][0], g.pts[i][1]] as [number, number]), [to.lat, to.lng]]
  };
}
