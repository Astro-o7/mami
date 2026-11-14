import { describe, expect, it } from 'vitest';
import { gradeAlong, Recorder, setTerrain } from './recorder';
import { analyzeDay } from './analyze';
import { simulateFixes, skier, type SimState } from './sim';
import { haversine } from '../geo';
import type { RawFix, TrackPoint } from './types';

function record(seed: number, seconds: number, skill = 1) {
  const rec = new Recorder();
  const pts: TrackPoint[] = [];
  for (const f of simulateFixes(seed, Date.UTC(2026, 0, 10, 8, 30), seconds, skill)) {
    const p = rec.push(f);
    if (p) pts.push(p);
  }
  return pts;
}

function truth(seed: number, seconds: number, skill = 1) {
  const g = skier(seed, skill);
  const states: SimState[] = [];
  for (let i = 0; i < seconds; i++) states.push(g.next().value as SimState);
  let ski = 0;
  let lift = 0;
  let maxSki = 0;
  for (let i = 1; i < states.length; i++) {
    const d = haversine(states[i - 1].lat, states[i - 1].lng, states[i].lat, states[i].lng);
    if (states[i].activity === 'ski') {
      ski += d;
      // top speed is defined as held over two consecutive fixes (rejects single-sample spikes)
      if (states[i - 1].activity === 'ski') maxSki = Math.max(maxSki, Math.min(states[i].speed, states[i - 1].speed));
    } else if (states[i].activity === 'lift') lift += d;
  }
  return { ski, lift, maxSki, runs: states.filter((s, i) => i && s.activity === 'ski' && states[i - 1].activity !== 'ski').length };
}

describe('tracking engine', () => {
  for (const seed of [1, 7, 42]) {
    it(`separates skiing from lifts accurately (seed ${seed})`, () => {
      const secs = 2 * 3600;
      const pts = record(seed, secs);
      const day = analyzeDay('2026-01-10', pts);
      const t = truth(seed, secs);
      expect(day.runs.length).toBeGreaterThanOrEqual(t.runs - 1);
      expect(day.runs.length).toBeLessThanOrEqual(t.runs + 1);
      expect(Math.abs(day.skiDistance - t.ski) / t.ski).toBeLessThan(0.12);
      expect(Math.abs(day.liftDistance - t.lift) / t.lift).toBeLessThan(0.12);
      // max speed within 2 km/h of the truth despite GPS noise
      expect(Math.abs(day.maxSpeed - t.maxSki) * 3.6).toBeLessThan(2);
      expect(day.lifts.every((l) => l.liftId !== 'unknown')).toBe(true);
    });
  }

  it('rejects a GPS teleport spike', () => {
    const rec = new Recorder();
    const base = { alt: 2000, acc: 5, speed: 10, heading: 0 };
    expect(rec.push({ t: 0, lat: 46.87, lng: 12.78, ...base })).not.toBeNull();
    expect(rec.push({ t: 1000, lat: 46.8701, lng: 12.78, ...base })).not.toBeNull();
    expect(rec.push({ t: 2000, lat: 46.88, lng: 12.78, ...base })).toBeNull();
  });

  it('identifies pistes skied', () => {
    const day = analyzeDay('x', record(3, 3 * 3600));
    expect(Object.keys(day.pisteCounts).length).toBeGreaterThan(1);
    expect(day.runs.every((r) => r.primary)).toBe(true);
  });
});

describe('pistes alongside a lift', () => {
  it('counts each lap on the Pannenkoeken lift next to the baby piste', async () => {
    const { liftById, pisteById } = await import('../../data/resort');
    const { pathLength, pointAlong } = await import('../geo');
    const { noisyFix, rng } = await import('./sim');
    const lift = liftById.get('bidner')!;
    // blue 10 (Bidneralm in OSM) is now one of the two lines of the green baby piste
    const baby = pisteById.get('babypiste')!;
    const line = baby.branches?.[0] ?? baby.path;
    const r = rng(9);
    const rec = new Recorder();
    const pts: TrackPoint[] = [];
    let t = Date.UTC(2026, 0, 10, 9);
    const push = (p: number[], speed: number, activity: SimState['activity']) => {
      const q = rec.push(noisyFix({ lat: p[0], lng: p[1], alt: p[2], speed, heading: 0, activity, where: '' }, (t += 1000), r));
      if (q) pts.push(q);
    };
    const laps = 6;
    for (let lap = 0; lap < laps; lap++) {
      for (let i = 0; i < 30; i++) push(lift.path[0], 0, 'idle');
      for (let d = 0; d < pathLength(lift.path); d += 2.4) push(pointAlong(lift.path, d), 2.4, 'lift');
      for (let d = 0; d < pathLength(line); d += 6) push(pointAlong(line, d), 6, 'ski');
    }
    const day = analyzeDay('x', pts);
    expect(day.lifts.length).toBe(laps);
    expect(day.lifts.every((l) => l.liftId === 'bidner')).toBe(true);
    expect(day.runs.length).toBe(laps);
  });
});

describe('race timer', () => {
  it('times a full top-to-bottom run within 3%', async () => {
    const { liftById, pisteById } = await import('../../data/resort');
    const { pathLength, pointAlong } = await import('../geo');
    const { noisyFix, rng, bearing } = await import('./sim');
    const { pisteLength } = await import('./analyze');
    const lift = liftById.get('steinermandl')!;
    const piste = pisteById.get('mittelhang')!;
    const r = rng(4);
    const rec = new Recorder();
    const pts: TrackPoint[] = [];
    let t = Date.UTC(2026, 0, 10, 9);
    let prev: number[] | null = null;
    const push = (p: number[], speed: number, activity: SimState['activity']) => {
      const heading = prev ? bearing(prev, p) : 0;
      prev = p;
      const q = rec.push(noisyFix({ lat: p[0], lng: p[1], alt: p[2], speed, heading, activity, where: '' }, (t += 1000), r));
      if (q) pts.push(q);
    };
    for (let d = 0; d < pathLength(lift.path); d += 4.6) push(pointAlong(lift.path, d), 4.6, 'lift');
    for (let d = 0; d < pathLength(piste.path); d += 10) push(pointAlong(piste.path, d), 10, 'ski');
    const day = analyzeDay('x', pts);
    const expected = (pisteLength('mittelhang') * 0.76) / 10 * 1000;
    const got = day.bestTimeByPiste['mittelhang']?.ms;
    expect(got).toBeDefined();
    expect(Math.abs(got! - expected) / expected).toBeLessThan(0.03);
  });
});

describe('speed accuracy', () => {
  const fix = (i: number, speed: number, lat = 46.87 - i * 0.0001): RawFix => ({ t: 1_700_000_000_000 + i * 1000, lat, lng: 12.79, alt: 2000, acc: 5, speed, heading: 180 });

  it('caps a Doppler spike that gravity cannot explain, and lets real braking through', () => {
    const rec = new Recorder();
    const v = [15, 15.5, 16, 34, 16.5, 17, 3, 2.5].map((s, i) => rec.push(fix(i, s))!.v);
    expect(v[3]).toBeLessThanOrEqual(16 + 7.01); // the 34 m/s glitch is held to +7 m/s² × 1 s
    expect(v[4]).toBeCloseTo(16.5, 1);
    expect(v[6]).toBeCloseTo(3, 1); // a hard stop is real
  });

  it('turns speed over the map into speed along the snow on a slope', () => {
    // a 25° slope falling to the south: 0.466 m of drop per metre
    setTerrain((lat) => 2000 - (46.87 - lat) * 111_320 * Math.tan((25 * Math.PI) / 180));
    try {
      expect(gradeAlong((lat) => 2000 - (46.87 - lat) * 111_320 * 0.5, 46.87, 12.79, 180)).toBeCloseTo(-0.5, 2); // downhill
      const rec = new Recorder();
      let p = rec.push(fix(0, 20))!;
      p = rec.push(fix(1, 20))!;
      expect(p.v).toBeCloseTo(20 / Math.cos((25 * Math.PI) / 180), 1); // 22.1 m/s, not 20
      // across the slope (heading east) there is no correction
      const across = new Recorder();
      across.push({ ...fix(0, 20), heading: 90 });
      expect(across.push({ ...fix(1, 20), lat: 46.87, lng: 12.7903, heading: 90 })!.v).toBeCloseTo(20, 1);
    } finally {
      setTerrain(null);
    }
  });
});
