import { haversine, projectOnPath } from '../geo';
import { liftById, pisteById, resort } from '../../data/resort';
import { SPRINT_M, sprintFor } from '../segments';
import type { Activity, DaySummary, LiftRide, Run, Segment, TrackPoint } from './types';

const MOVING = 0.8; // m/s
const QUEUE_ZONE = 80; // m around the bottom station
const QUEUE_MAX = 20 * 60_000; // longer than this is a break, not a queue

/** How long you stood around the bottom station before the lift took you up. */
export function queueTime(pts: TrackPoint[], i0: number, liftId: string): number | null {
  const lift = liftById.get(liftId);
  if (!lift) return null;
  const [lat, lng] = lift.path[0];
  let j = i0;
  while (j > 0 && pts[j - 1].t > pts[j].t - 180_000 && haversine(pts[j - 1].lat, pts[j - 1].lng, lat, lng) < QUEUE_ZONE && pts[j - 1].v < 3) j--;
  // the first point in the zone is still the run coming in: the queue starts when you stop
  const ms = pts[i0].t - pts[j].t;
  return ms > QUEUE_MAX ? null : ms;
}

const lengths = new Map<string, number>();
export function pisteLength(id: string) {
  if (!lengths.has(id)) {
    const piste = pisteById.get(id);
    lengths.set(id, piste ? piste.path.reduce((acc, q, k) => (k ? acc + haversine(piste.path[k - 1][0], piste.path[k - 1][1], q[0], q[1]) : 0), 0) : 1);
  }
  return lengths.get(id)!;
}
const MAX_GAP = 90_000; // don't bridge distance over gaps longer than this
const MAX_SPEED_ACC = 20; // only trust max speed from good fixes
const HOLD_SPEED = 50 / 3.6;
/** a top speed only from fixes whose speed the phone itself trusts to within this, m/s (~7 km/h) */
const MAX_SPEED_SACC = 2;

/** A Doppler speed the raw positions back up (within 25% + 2 m/s), or one we can't check. */
const backedUp = (p: TrackPoint) => p.vp == null || p.v <= p.vp * 1.25 + 2;

/**
 * Max speed that held for two consecutive good fixes, and that the positions agree with. Kills
 * single-sample spikes and Doppler reflections (a phone near a lift pylon can read 30 km/h too
 * fast for a few seconds while its position says otherwise).
 */
export function sustainedSpeed(pts: TrackPoint[], i: number): number {
  const p = pts[i];
  const q = pts[i - 1];
  if (!q || p.acc > MAX_SPEED_ACC || q.acc > MAX_SPEED_ACC || p.t - q.t > 4000) return 0;
  if (!backedUp(p) || !backedUp(q)) return 0;
  if ((p.sa ?? 0) > MAX_SPEED_SACC || (q.sa ?? 0) > MAX_SPEED_SACC) return 0;
  return Math.min(p.v, q.v);
}

/** The phone's own speed uncertainty at the top speed (worst of the two fixes), when it reports one. */
function speedMargin(pts: TrackPoint[], i: number): { sa?: number } {
  const a = pts[i]?.sa;
  const b = pts[i - 1]?.sa;
  if (a == null && b == null) return {};
  return { sa: Math.max(a ?? 0, b ?? 0) };
}

/**
 * Distance from one fix to the next along the snow. The positions are trusted only as far as
 * the speed says you could have moved: standing in a queue, GPS jitter would otherwise add up
 * to kilometres, and a jump of the position (a reflection off a rock face) isn't a trip.
 */
export function stepDist(q: TrackPoint, p: TrackPoint): number {
  const flat = haversine(q.lat, q.lng, p.lat, p.lng);
  const d = Math.hypot(flat, p.alt - q.alt);
  const dt = (p.t - q.t) / 1000;
  return Math.min(d, ((p.v + q.v) / 2) * dt * 1.3 + 1.5);
}

function dist(pts: TrackPoint[], i0: number, i1: number) {
  let d = 0;
  for (let i = i0 + 1; i <= i1; i++) {
    if (pts[i].t - pts[i - 1].t > MAX_GAP || pts[i].v < MOVING) continue;
    d += stepDist(pts[i - 1], pts[i]);
  }
  return d;
}

/**
 * Race timer: time from the top 12% of a piste to its bottom 12% without leaving it.
 * Checks every piste, because pistes share starts and finishes and the nearest-piste tag
 * can't tell which one you're on there.
 */
// Bounding boxes grown by the 40 m race corridor: a point outside one can't be on that piste,
// which skips almost every projection (the race timer was most of the day analysis' CPU time).
const RACE_RANGE = 40;
const boxes = new Map<string, [number, number, number, number]>();
function raceBox(id: string, path: readonly (readonly number[])[]) {
  let b = boxes.get(id);
  if (!b) {
    const lat = path.map((q) => q[0]);
    const lng = path.map((q) => q[1]);
    const dLat = RACE_RANGE / 111_320;
    const dLng = RACE_RANGE / (111_320 * Math.cos((lat[0] * Math.PI) / 180));
    b = [Math.min(...lat) - dLat, Math.max(...lat) + dLat, Math.min(...lng) - dLng, Math.max(...lng) + dLng];
    boxes.set(id, b);
  }
  return b;
}

export function raceTimes(pts: TrackPoint[], i0: number, i1: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const piste of resort.pistes) {
    const len = pisteLength(piste.id);
    const [s, n, w, e] = raceBox(piste.id, piste.path);
    const sprint = sprintFor(piste.id);
    let started: number | null = null;
    let off = 0;
    // the sprint: start and finish times between fixes, where you crossed the line
    let sStart: number | null = null;
    let prev: { t: number; along: number } | null = null;
    for (let i = i0; i <= i1; i++) {
      const p = pts[i];
      const inBox = p.lat >= s && p.lat <= n && p.lng >= w && p.lng <= e;
      const pr = inBox ? projectOnPath(p.lat, p.lng, piste.path) : null;
      if (!pr || pr.dist > RACE_RANGE) {
        if (++off > 5) started = sStart = prev = null; // left the piste
        continue;
      }
      off = 0;
      if (pr.along <= len * 0.12) started = p.t;
      else if (pr.along >= len * 0.88 && started != null) {
        const ms = p.t - started;
        // sanity: faster than 130 km/h average is a glitch, slower than 30 min isn't a race
        if (ms > (len * 0.76 * 3600) / 130 && ms < 30 * 60_000 && ms < (out[piste.id] ?? Infinity)) out[piste.id] = ms;
        started = null;
      }
      if (sprint) {
        const at = (x: number) => prev!.t + ((p.t - prev!.t) * (x - prev!.along)) / Math.max(1e-6, pr.along - prev!.along);
        if (prev && prev.along <= sprint.from && pr.along > sprint.from && sprint.from - prev.along < 100) sStart = at(sprint.from);
        if (prev && sStart != null && prev.along < sprint.to && pr.along >= sprint.to) {
          const ms = Math.round(at(sprint.to) - sStart);
          if (ms > (SPRINT_M * 3600) / 130 && ms < 5 * 60_000 && ms < (out[sprint.id] ?? Infinity)) out[sprint.id] = ms;
          sStart = null;
        }
        if (pr.along < sprint.from - 100) sStart = null; // walked back up
        prev = { t: p.t, along: pr.along };
      }
    }
  }
  return out;
}

/** Find lift rides: stretches near one lift line that make real progress up it. */
function findLifts(pts: TrackPoint[]): { kind: Activity; liftId?: string }[] {
  const out: { kind: Activity; liftId?: string }[] = pts.map((p) => ({ kind: p.v < MOVING ? 'idle' : 'ski' }));
  let i = 0;
  while (i < pts.length) {
    const id = pts[i].lf;
    if (!id) {
      i++;
      continue;
    }
    // Follow the lift line while progress along it doesn't go backwards. Skiing down a piste
    // that runs right next to the lift (e.g. Märchenwiese by the Biedner) moves *down* the line,
    // so it ends the window instead of merging with the next ride.
    let best = pts[i].la ?? 0;
    let top = i; // index where the furthest progress was reached
    let miss = 0;
    let k = i + 1;
    for (; k < pts.length; k++) {
      if (pts[k].lf !== id) {
        if (++miss > 3) break;
        continue;
      }
      miss = 0;
      const la = pts[k].la ?? 0;
      if (la < best - 15) break;
      if (la > best) {
        best = la;
        top = k;
      }
    }
    // trim the queue: the ride starts at the last fix still at the starting point
    const startLa = pts[i].la ?? 0;
    let a = i;
    for (let m = i; m <= top; m++) if (pts[m].lf === id && (pts[m].la ?? 0) <= startLa + 8) a = m;
    const lift = liftById.get(id);
    const len = lift ? haversine(lift.path[0][0], lift.path[0][1], lift.path[lift.path.length - 1][0], lift.path[lift.path.length - 1][1]) : 500;
    const progress = best - (pts[a].la ?? 0);
    const dur = pts[top].t - pts[a].t;
    // Lifts go up steadily: enough progress, and no faster than a gondola.
    if (progress > Math.max(60, len * 0.3) && dur > 25_000 && progress / (dur / 1000) < 8) {
      for (let m = a; m <= top; m++) out[m] = { kind: 'lift', liftId: id };
      i = top + 1;
    } else i = Math.max(i + 1, Math.min(k, top + 1));
  }

  // A GPS wobble can split one ride in two: rejoin rides on the same lift separated by a short
  // pause that didn't lose height.
  let lastEnd = -1;
  for (let k = 0; k < pts.length; k++) {
    if (out[k].kind !== 'lift') continue;
    if (lastEnd >= 0 && k - lastEnd > 1 && out[lastEnd].liftId === out[k].liftId && pts[k].t - pts[lastEnd].t < 90_000 && pts[k].alt >= pts[lastEnd].alt - 10) {
      for (let m = lastEnd + 1; m < k; m++) out[m] = { kind: 'lift', liftId: out[k].liftId };
    }
    lastEnd = k;
  }

  // Fallback for lifts we don't have geometry for: sustained steady climbing.
  let s = 0;
  for (let k = 1; k <= pts.length; k++) {
    const climbing = k < pts.length && out[k].kind !== 'lift' && pts[k].alt >= pts[k - 1].alt - 1.5 && pts[k].v < 8;
    if (!climbing) {
      const gain = pts[k - 1].alt - pts[s].alt;
      const dur = (pts[k - 1].t - pts[s].t) / 1000;
      if (gain > 60 && dur > 60 && gain / dur > 0.4) {
        // a ride cut short (e.g. recording stopped mid-lift) still sits on a known lift line
        const hits: Record<string, number> = {};
        for (let m = s; m < k; m++) if (pts[m].lf) hits[pts[m].lf!] = (hits[pts[m].lf!] ?? 0) + 1;
        const [best, n] = Object.entries(hits).sort((a, b) => b[1] - a[1])[0] ?? ['unknown', 0];
        const liftId = n >= (k - s) * 0.6 ? best : 'unknown';
        for (let m = s; m < k; m++) out[m] = { kind: 'lift', liftId };
      }
      s = k;
    }
  }
  return out;
}

function segmentsOf(cls: { kind: Activity }[]): Segment[] {
  const segs: Segment[] = [];
  for (let i = 0; i < cls.length; i++) {
    const last = segs[segs.length - 1];
    if (last && last.kind === cls[i].kind) last.i1 = i;
    else segs.push({ kind: cls[i].kind, i0: i, i1: i });
  }
  return segs;
}

export function analyzeDay(date: string, pts: TrackPoint[]): DaySummary {
  const sum: DaySummary = {
    date,
    start: pts[0]?.t ?? 0,
    end: pts[pts.length - 1]?.t ?? 0,
    skiDistance: 0,
    liftDistance: 0,
    vertical: 0,
    maxSpeed: 0,
    avgSpeed: 0,
    skiTime: 0,
    liftTime: 0,
    runs: [],
    lifts: [],
    segments: [],
    pisteCounts: {},
    liftCounts: {},
    bestByPiste: {},
    bestTimeByPiste: {}
  };
  if (pts.length < 2) return sum;

  const cls = findLifts(pts);
  sum.segments = segmentsOf(cls);

  // Lift rides
  for (const seg of sum.segments) {
    if (seg.kind !== 'lift') continue;
    const ride: LiftRide = {
      liftId: cls[seg.i0].liftId ?? 'unknown',
      start: pts[seg.i0].t,
      end: pts[seg.i1].t,
      distance: dist(pts, seg.i0, seg.i1),
      gain: Math.max(0, pts[seg.i1].alt - pts[seg.i0].alt),
      i0: seg.i0,
      i1: seg.i1
    };
    const wait = queueTime(pts, seg.i0, ride.liftId);
    if (wait != null) ride.wait = wait;
    sum.lifts.push(ride);
    sum.liftDistance += ride.distance;
    sum.liftTime += ride.end - ride.start;
    sum.liftCounts[ride.liftId] = (sum.liftCounts[ride.liftId] ?? 0) + 1;
  }
  sum.firstLift = sum.lifts[0]?.start;

  // Runs = everything between lift rides, split on long idle breaks (lunch!).
  const bounds: [number, number][] = [];
  let a = 0;
  for (const seg of sum.segments) {
    if (seg.kind === 'lift') {
      if (seg.i0 - 1 >= a) bounds.push([a, seg.i0 - 1]);
      a = seg.i1 + 1;
    } else if (seg.kind === 'idle' && pts[seg.i1].t - pts[seg.i0].t > 5 * 60_000) {
      if (seg.i0 - 1 >= a) bounds.push([a, seg.i0 - 1]);
      a = seg.i1 + 1;
    }
  }
  if (a < pts.length) bounds.push([a, pts.length - 1]);

  let movingTime = 0;
  let movingDist = 0;
  for (const [i0, i1] of bounds) {
    let peak = pts[i0].alt;
    let drop = 0;
    let maxSpeed = 0;
    let maxI = i0;
    let d = 0;
    let moving = 0;
    const pisteHits: Record<string, number> = {};
    const pisteRange: Record<string, [number, number]> = {};
    const best: Record<string, number> = {};
    let holdFrom: number | null = null;
    for (let i = i0; i <= i1; i++) {
      const p = pts[i];
      // vertical with 3 m hysteresis so altitude noise doesn't add up; standing still never adds any
      if (p.alt > peak || p.v < MOVING) peak = p.alt;
      else if (peak - p.alt > 3) {
        drop += peak - p.alt;
        peak = p.alt;
      }
      // standing still only adds GPS jitter, so distance counts moving fixes only
      if (i > i0 && p.t - pts[i - 1].t < MAX_GAP && p.v >= MOVING) {
        d += stepDist(pts[i - 1], p);
        moving += p.t - pts[i - 1].t;
      }
      const s = sustainedSpeed(pts, i);
      // holding 50 km/h: consecutive good fixes at that speed, no more than 4 s apart
      if (s >= HOLD_SPEED) {
        holdFrom ??= pts[i - 1].t;
        sum.hold50 = Math.max(sum.hold50 ?? 0, Math.round((p.t - holdFrom) / 1000));
      } else holdFrom = null;
      if (s > maxSpeed) {
        maxSpeed = s;
        maxI = i;
      }
      if (p.pi) {
        pisteHits[p.pi] = (pisteHits[p.pi] ?? 0) + 1;
        if (p.pa != null) {
          const r = (pisteRange[p.pi] ??= [Infinity, -Infinity]);
          r[0] = Math.min(r[0], p.pa);
          r[1] = Math.max(r[1], p.pa);
        }
        if (s > (best[p.pi] ?? 0)) best[p.pi] = s;
      }
    }
    if (drop < 25 && d < 250) continue; // just shuffling around
    const timeByPiste = raceTimes(pts, i0, i1);
    const covered = Object.keys(pisteRange).filter((id) => {
      if (!pisteById.has(id)) return false;
      return pisteRange[id][1] - pisteRange[id][0] >= pisteLength(id) * 0.5;
    });
    const primary = Object.entries(pisteHits).sort((x, y) => y[1] - x[1])[0]?.[0];
    const run: Run = {
      start: pts[i0].t,
      end: pts[i1].t,
      distance: d,
      drop,
      maxSpeed,
      maxAt: { t: pts[maxI].t, lat: pts[maxI].lat, lng: pts[maxI].lng, ...speedMargin(pts, maxI) },
      avgSpeed: moving ? d / (moving / 1000) : 0,
      primary,
      pistes: covered.length ? covered : primary ? [primary] : [],
      bestByPiste: best,
      timeByPiste,
      i0,
      i1
    };
    sum.runs.push(run);
    sum.skiDistance += d;
    sum.vertical += drop;
    sum.skiTime += moving;
    movingTime += moving;
    movingDist += d;
    if (maxSpeed > sum.maxSpeed) {
      sum.maxSpeed = maxSpeed;
      sum.maxAt = run.maxAt;
      // the evidence: the fixes around the top speed, and whether the positions back it up
      sum.maxEvidence = pts.slice(Math.max(i0, maxI - 3), Math.min(i1, maxI + 3) + 1).map((x) => ({ t: x.t, v: x.v, vp: x.vp, acc: x.acc }));
      sum.maxVerified = pts[maxI].vp != null && pts[maxI - 1]?.vp != null;
    }
    for (const id of run.pistes) sum.pisteCounts[id] = (sum.pisteCounts[id] ?? 0) + 1;
    for (const [id, ms] of Object.entries(timeByPiste)) {
      if (ms < (sum.bestTimeByPiste[id]?.ms ?? Infinity)) sum.bestTimeByPiste[id] = { ms, t: run.start };
    }
    for (const [id, v] of Object.entries(best)) {
      if (v > (sum.bestByPiste[id]?.speed ?? 0)) sum.bestByPiste[id] = { speed: v, t: run.start };
    }
    sum.lastRun = run.end;
  }
  sum.avgSpeed = movingTime ? movingDist / (movingTime / 1000) : 0;
  if (date) sum.huts = hutVisits(pts);
  return sum;
}

const HUT_RANGE = 70; // m
const HUT_MIN_STAY = 10 * 60_000;

/**
 * Lunch stops: at least 10 minutes within 70 m of a hut. GPS often drops out indoors,
 * so a gap is fine as long as the next fix is still at the same hut.
 */
export function hutVisits(pts: TrackPoint[]): { id: string; start: number; end: number }[] {
  const huts = resort.pois.filter((p) => p.kind === 'hut');
  const out: { id: string; start: number; end: number }[] = [];
  let cur: { id: string; start: number; end: number } | null = null;
  for (const p of pts) {
    if (p.v > 3) {
      // moving fast means skiing or a lift ride, not lunch
      if (cur && cur.end - cur.start >= HUT_MIN_STAY) out.push(cur);
      cur = null;
      continue;
    }
    const hut = huts.find((h) => haversine(p.lat, p.lng, h.pos[0], h.pos[1]) < HUT_RANGE);
    if (hut && cur?.id === hut.id) cur.end = p.t;
    else {
      if (cur && cur.end - cur.start >= HUT_MIN_STAY) out.push(cur);
      cur = hut ? { id: hut.id, start: p.t, end: p.t } : null;
    }
  }
  if (cur && cur.end - cur.start >= HUT_MIN_STAY) out.push(cur);
  return out;
}

/** Activity at the latest point, for the live speedometer badge. */
export function currentActivity(pts: TrackPoint[]): Activity {
  const tail = pts.slice(-40);
  if (!tail.length) return 'idle';
  const last = tail[tail.length - 1];
  // Steady progress up a lift line over the last 40 s. The day analysis wants a third of the lift
  // before it calls something a ride, which a long chair only reaches minutes in.
  if (last.lf) {
    const on = tail.filter((p) => p.lf === last.lf && last.t - p.t <= 40_000);
    const gain = (last.la ?? 0) - (on[0]?.la ?? 0);
    const secs = on.length ? (last.t - on[0].t) / 1000 : 0;
    if (on.length >= 5 && secs >= 15 && gain > 30 && gain / secs > 0.8 && gain / secs < 8) return 'lift';
  }
  if (last.v < MOVING) return 'idle';
  const seg = analyzeDay('', tail).segments;
  return seg[seg.length - 1]?.kind ?? 'ski';
}
