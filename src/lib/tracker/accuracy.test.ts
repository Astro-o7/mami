// GPS faults a ski day really throws at a phone, each checked against the known truth:
// standing in a queue, reflections that spike the Doppler speed, a position that jumps off a
// rock face, losing the signal in a gully, poor reception under trees, and GPS altitude that
// wanders by tens of metres. The terrain is a synthetic slope, so the true drop is exact.
import { afterEach, describe, expect, it } from 'vitest';
import { Recorder, setTerrain } from './recorder';
import { analyzeDay, stepDist } from './analyze';
import { rng } from './sim';
import type { RawFix, TrackPoint } from './types';

const LAT0 = 46.875;
const LNG0 = 12.79;
const M_LAT = 111_320;
const GRADE = 0.36; // 20°, a red piste
/** The ground: a slope falling to the south. */
const ground = (lat: number) => 2200 - (LAT0 - lat) * M_LAT * GRADE;
afterEach(() => setTerrain(null));

const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

interface Truth {
  t: number;
  /** metres south of the start, along the map */
  y: number;
  /** flat speed, m/s */
  v: number;
}
/** A skier going straight down the slope; returns truth samples at 1 Hz. */
function descent(speed: (s: number) => number, seconds: number, t0 = Date.UTC(2027, 0, 12, 10)): Truth[] {
  const out: Truth[] = [];
  let y = 0;
  for (let s = 0; s < seconds; s++) {
    const v = speed(s);
    out.push({ t: t0 + s * 1000, y, v });
    y += v;
  }
  return out;
}

/** GPS as a phone in a pocket gives it: position noise, Doppler noise, wandering altitude. */
function fixes(truth: Truth[], seed: number, o: { acc?: number; doppler?: number; altBias?: number } = {}): RawFix[] {
  const r = rng(seed);
  const acc = o.acc ?? 6;
  let drift = 0;
  return truth.map((x) => {
    drift = drift * 0.98 + gauss(r) * 1.5; // GPS altitude wanders slowly by ±15 m
    const lat = LAT0 - x.y / M_LAT;
    return {
      t: x.t,
      lat: lat + (gauss(r) * acc * 0.5) / M_LAT,
      lng: LNG0 + (gauss(r) * acc * 0.5) / (M_LAT * Math.cos((LAT0 * Math.PI) / 180)),
      alt: ground(lat) + drift + (o.altBias ?? 0),
      acc,
      speed: Math.max(0, x.v + gauss(r) * (o.doppler ?? 0.2)),
      heading: x.v > 0.5 ? 180 : null
    };
  });
}

function record(fs: RawFix[]): TrackPoint[] {
  const rec = new Recorder();
  const out: TrackPoint[] = [];
  for (const f of fs) {
    const p = rec.push(f);
    if (p) out.push(p);
  }
  return out;
}

/** Distance along the snow of the true path. */
const trueDist = (truth: Truth[]) => (truth[truth.length - 1].y - truth[0].y) * Math.hypot(1, GRADE);
const trueDrop = (truth: Truth[]) => (truth[truth.length - 1].y - truth[0].y) * GRADE;

describe('GPS accuracy against the truth', () => {
  it('a clean run: distance, vertical and top speed within a few percent', () => {
    setTerrain((lat) => ground(lat));
    const truth = descent((s) => 12 + 6 * Math.sin(s / 15), 240);
    const day = analyzeDay('2027-01-12', record(fixes(truth, 1)));
    expect(day.runs.length).toBe(1);
    expect(Math.abs(day.skiDistance - trueDist(truth)) / trueDist(truth)).toBeLessThan(0.04);
    expect(Math.abs(day.vertical - trueDrop(truth)) / trueDrop(truth)).toBeLessThan(0.04);
    const top = 18 * Math.hypot(1, GRADE); // the peak flat speed, along the snow
    expect(Math.abs(day.maxSpeed - top) * 3.6).toBeLessThan(2.5);
    expect(day.maxVerified).toBe(true);
    expect(day.maxEvidence?.length).toBeGreaterThan(3);
  });

  it('standing in a queue for 10 minutes adds no distance, no vertical and no run', () => {
    setTerrain((lat) => ground(lat));
    const r = rng(5);
    const t0 = Date.UTC(2027, 0, 12, 9);
    // the phone reads a little Doppler speed even standing still, and the position jitters
    const fs: RawFix[] = Array.from({ length: 600 }, (_, i) => ({
      t: t0 + i * 1000,
      lat: LAT0 + (gauss(r) * 4) / M_LAT,
      lng: LNG0 + (gauss(r) * 4) / (M_LAT * 0.68),
      alt: 2200 + gauss(r) * 8,
      acc: 8 + r() * 8,
      speed: Math.abs(gauss(r) * 0.35),
      heading: null
    }));
    const day = analyzeDay('2027-01-12', record(fs));
    expect(day.runs.length).toBe(0);
    expect(day.skiDistance).toBeLessThan(30);
    expect(day.vertical).toBeLessThan(5);
  });

  it('a burst the phone itself flags as unsure (speed accuracy) does not become the record', () => {
    setTerrain((lat) => ground(lat));
    const truth = descent(() => 15, 200);
    const fs = fixes(truth, 11).map((f, i) => {
      // seconds 100–105: the Doppler reads 2.5 m/s (9 km/h) too fast, too little for the
      // positions to tell, but the phone says it is only good to 4 m/s there
      const bad = i >= 100 && i < 106;
      const ramp = i === 100 || i === 105 ? 1.2 : 2.5;
      return { ...f, speed: bad ? 15 + ramp : f.speed, sacc: bad ? 4 : 0.4 };
    });
    const top = 15 * Math.hypot(1, GRADE);
    const day = analyzeDay('2027-01-12', record(fs));
    expect(Math.abs(day.maxSpeed - top) * 3.6).toBeLessThan(2);
    // without the phone's own accuracy the same burst would have been the record
    const blind = analyzeDay('2027-01-12', record(fs.map(({ sacc: _, ...f }) => f)));
    expect((blind.maxSpeed - top) * 3.6).toBeGreaterThan(5);
  });

  it('the top speed carries the phone’s own margin, and none when the phone gives none', () => {
    setTerrain((lat) => ground(lat));
    const truth = descent(() => 15, 200);
    const fs = fixes(truth, 11).map((f) => ({ ...f, sacc: 0.6 }));
    expect(analyzeDay('2027-01-12', record(fs)).maxAt?.sa).toBeCloseTo(0.6, 1);
    const none = analyzeDay('2027-01-12', record(fixes(truth, 11)));
    expect(none.maxAt?.sa).toBeUndefined();
  });

  it('a Doppler reflection that reads 30 km/h too fast for a few seconds does not become the record', () => {
    setTerrain((lat) => ground(lat));
    const truth = descent(() => 15, 200);
    const fs = fixes(truth, 2);
    for (let i = 100; i < 104; i++) fs[i] = { ...fs[i], speed: 15 + 8.5 }; // +30 km/h
    const day = analyzeDay('2027-01-12', record(fs));
    const top = 15 * Math.hypot(1, GRADE);
    expect(day.maxSpeed * 3.6).toBeLessThan(top * 3.6 + 3);
  });

  it('a position that jumps 80 m sideways for two fixes does not add a trip', () => {
    setTerrain((lat) => ground(lat));
    const truth = descent(() => 14, 180);
    const fs = fixes(truth, 3);
    for (const i of [90, 91]) fs[i] = { ...fs[i], lng: fs[i].lng + 80 / (M_LAT * 0.68), acc: 12 };
    const day = analyzeDay('2027-01-12', record(fs));
    expect(Math.abs(day.skiDistance - trueDist(truth)) / trueDist(truth)).toBeLessThan(0.05);
  });

  it('losing the signal for 40 s in a gully: the run continues and the distance is bridged', () => {
    setTerrain((lat) => ground(lat));
    const truth = descent(() => 12, 300);
    const fs = fixes(truth, 4).filter((_, i) => i < 120 || i >= 160);
    const day = analyzeDay('2027-01-12', record(fs));
    expect(day.runs.length).toBe(1);
    expect(Math.abs(day.skiDistance - trueDist(truth)) / trueDist(truth)).toBeLessThan(0.06);
  });

  it('poor reception under trees (40–90 m accuracy, noisier Doppler): still the right run, no fake record', () => {
    setTerrain((lat) => ground(lat));
    const truth = descent((s) => 11 + 3 * Math.sin(s / 10), 240);
    const fs = fixes(truth, 6, { acc: 60, doppler: 0.6 });
    const day = analyzeDay('2027-01-12', record(fs));
    expect(day.runs.length).toBe(1);
    expect(Math.abs(day.skiDistance - trueDist(truth)) / trueDist(truth)).toBeLessThan(0.12);
    expect(day.maxSpeed).toBe(0); // no top speed from fixes this poor: better none than a wrong one
  });

  it('GPS altitude 40 m off makes no difference: the height comes from the terrain', () => {
    setTerrain((lat) => ground(lat));
    const truth = descent(() => 13, 200);
    const day = analyzeDay('2027-01-12', record(fixes(truth, 7, { altBias: 40 })));
    expect(Math.abs(day.vertical - trueDrop(truth)) / trueDrop(truth)).toBeLessThan(0.04);
  });

  it('without terrain data the vertical still holds up within 10%', () => {
    const truth = descent(() => 13, 300);
    const day = analyzeDay('2027-01-12', record(fixes(truth, 8)));
    expect(Math.abs(day.vertical - trueDrop(truth)) / trueDrop(truth)).toBeLessThan(0.1);
  });

  it('a step is never longer than the speed allows', () => {
    const a: TrackPoint = { t: 0, lat: LAT0, lng: LNG0, alt: 2000, v: 1, acc: 5 };
    const b: TrackPoint = { t: 1000, lat: LAT0 - 50 / M_LAT, lng: LNG0, alt: 2000, v: 1, acc: 5 };
    expect(stepDist(a, b)).toBeLessThan(4); // a 50 m jump at walking pace counts as ~2 m
  });
});
