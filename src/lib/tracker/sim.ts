import { haversine, pathLength, pointAlong } from '../geo';
import { resort, type Lift, type Piste } from '../../data/resort';
import type { RawFix } from './types';

/** Small seeded PRNG so simulated skiers are reproducible. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LIFT_SPEED: Record<Lift['kind'], number> = { gondola: 5, chair6: 5, chair4: 4.6, tbar: 3, button: 2.4 };
const SKI_SPEED: Record<Piste['difficulty'], number> = { green: 5.5, blue: 7, red: 8.5, black: 9, route: 7.5 };

export interface SimState {
  lat: number;
  lng: number;
  alt: number;
  speed: number;
  heading: number;
  activity: 'ski' | 'lift' | 'idle';
  where: string; // lift or piste id
}

const near = (a: readonly number[], b: readonly number[], m: number) => haversine(a[0], a[1], b[0], b[1]) < m;

/**
 * Endless simulated skier: queue → lift → piste → … at 1 Hz. Used for the demo group,
 * the "simulate a day" button and the engine tests.
 */
export function* skier(seed: number, skill = 1): Generator<SimState> {
  const r = rng(seed);
  // start at a random lift bottom on the mountain
  const mountainLifts = resort.lifts.filter((l) => l.kind !== 'gondola');
  let pos: readonly number[] = mountainLifts[Math.floor(r() * mountainLifts.length)].path[0];
  let lastLift = '';
  let repeats = 0;
  for (;;) {
    let lifts = resort.lifts.filter((l) => l.kind !== 'gondola' && near(l.path[0], pos, 260));
    // after a few laps on the same lift, skate over to another one nearby
    if (repeats >= 3) {
      const other = mountainLifts.filter((l) => l.id !== lastLift && near(l.path[0], pos, 700));
      if (other.length) {
        const target = other[Math.floor(r() * other.length)].path[0];
        const from = pos;
        const dist = haversine(from[0], from[1], target[0], target[1]);
        for (let d = 0; d < dist; d += 3) {
          const k = d / dist;
          yield { lat: from[0] + (target[0] - from[0]) * k, lng: from[1] + (target[1] - from[1]) * k, alt: from[2] + (target[2] - from[2]) * k, speed: 3, heading: bearing(from, target), activity: 'ski', where: 'skate' };
        }
        pos = target;
        lifts = resort.lifts.filter((l) => l.kind !== 'gondola' && near(l.path[0], pos, 50));
        repeats = 0;
      }
    }
    let pistes = resort.pistes.filter((p) => near(p.path[0], pos, 260));
    if (!lifts.length || !pistes.length || r() < 0.7) {
      const lift = lifts.length
        ? lifts[Math.floor(r() * lifts.length)]
        : mountainLifts.slice().sort((a, b) => haversine(a.path[0][0], a.path[0][1], pos[0], pos[1]) - haversine(b.path[0][0], b.path[0][1], pos[0], pos[1]))[0];

      yield* glide(pos, lift.path[0]);
      // queue
      const wait = 40 + Math.floor(r() * 200);
      for (let i = 0; i < wait; i++) yield { lat: lift.path[0][0], lng: lift.path[0][1], alt: lift.path[0][2], speed: 0, heading: 0, activity: 'idle', where: lift.id };

      repeats = lift.id === lastLift ? repeats + 1 : 0;
      lastLift = lift.id;
      const lLen = pathLength(lift.path);
      const lv = LIFT_SPEED[lift.kind];
      for (let d = 0; d < lLen; d += lv) {
        const [lat, lng, alt] = pointAlong(lift.path, d);
        yield { lat, lng, alt, speed: lv, heading: bearing(lift.path[0], lift.path[lift.path.length - 1]), activity: 'lift', where: lift.id };
      }
      pos = lift.path[lift.path.length - 1];
      pistes = resort.pistes.filter((p) => near(p.path[0], pos, 260));
    }
    if (!pistes.length) pistes = resort.pistes.filter((p) => near(p.path[0], pos, 600));
    const piste = pistes[Math.floor(r() * pistes.length)] ?? resort.pistes[0];
    yield* glide(pos, piste.path[0]);
    const pLen = pathLength(piste.path);
    const base = SKI_SPEED[piste.difficulty] * skill * (0.85 + r() * 0.3);
    const schussAt = r() * pLen;
    let d = 0;
    let tt = 0;
    let prev = pointAlong(piste.path, 0);
    while (d < pLen) {
      // carving turns + a straight schuss somewhere on the run
      const schuss = Math.max(0, 1 - Math.abs(d - schussAt) / 180);
      const v = Math.max(3, base * (1 + 0.18 * Math.sin(tt / 3.2)) + schuss * base * 0.95 * skill);
      d += v;
      tt++;
      const p = pointAlong(piste.path, Math.min(d, pLen));
      yield { lat: p[0], lng: p[1], alt: p[2], speed: v, heading: bearing(prev, p), activity: 'ski', where: piste.id };
      prev = p;
    }
    pos = piste.path[piste.path.length - 1];
  }
}

/** Skate/side-slip between two nearby points at 4 m/s, so the track never teleports. */
function* glide(from: readonly number[], to: readonly number[]): Generator<SimState> {
  const dist = haversine(from[0], from[1], to[0], to[1]);
  for (let d = 4; d < dist; d += 4) {
    const k = d / dist;
    yield { lat: from[0] + (to[0] - from[0]) * k, lng: from[1] + (to[1] - from[1]) * k, alt: (from[2] ?? 0) + ((to[2] ?? 0) - (from[2] ?? 0)) * k, speed: 4, heading: bearing(from, to), activity: 'ski', where: 'glide' };
  }
}

export function bearing(a: readonly number[], b: readonly number[]) {
  const y = Math.sin(((b[1] - a[1]) * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180);
  const x =
    Math.cos((a[0] * Math.PI) / 180) * Math.sin((b[0] * Math.PI) / 180) -
    Math.sin((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.cos(((b[1] - a[1]) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Converts a simulated state into a realistic noisy GPS fix. */
export function noisyFix(s: SimState, t: number, r: () => number): RawFix {
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
  const acc = 3 + r() * 5;
  return {
    t,
    lat: s.lat + (gauss() * acc * 0.5) / 111_320,
    lng: s.lng + (gauss() * acc * 0.5) / (111_320 * Math.cos((s.lat * Math.PI) / 180)),
    alt: s.alt + gauss() * 4,
    acc,
    speed: Math.max(0, s.speed + gauss() * 0.2),
    heading: s.speed > 0.5 ? s.heading : null
  };
}

/** A full simulated session of `seconds` length — handy for demos and tests. */
export function simulateFixes(seed: number, startT: number, seconds: number, skill = 1): RawFix[] {
  const g = skier(seed, skill);
  const r = rng(seed * 7 + 1);
  const out: RawFix[] = [];
  for (let i = 0; i < seconds; i++) out.push(noisyFix(g.next().value as SimState, startT + i * 1000, r));
  return out;
}
