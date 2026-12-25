// Battery budget for a full ski day. Runs the real tracking pipeline (services.ts) through a
// simulated day with the phone in a pocket (app hidden), and measures the things that cost
// battery: how long the GPS is on, CPU time, bytes written to storage and network writes.
//
//   07:00–08:30  breakfast at Pension Zettersfeld (auto-tracking waits for the first lift)
//   08:30–12:00  skiing
//   12:00–13:00  lunch at a hut
//   13:00–16:15  skiing, then auto-stop
import { describe, expect, it, vi } from 'vitest';
import type { RawFix } from './tracker/types';

const h = vi.hoisted(() => ({
  onFix: null as null | ((f: RawFix) => void),
  on: false,
  onSince: 0,
  gpsOnMs: 0,
  mode: 'active' as 'active' | 'still',
  modeSince: 0,
  stillMs: 0,
  lastSent: null as null | { lat: number; lng: number },
  starts: 0,
  fixes: 0,
  writes: 0,
  bytes: 0,
  loc: 0,
  stats: 0
}));

// Behaves like the native plugin: in still mode it only reports after 40 m of movement.
vi.mock('./tracker/source', () => ({
  STILL_DISTANCE: 40,
  startFixSource: async (onFix: (f: RawFix) => void) => {
    h.onFix = onFix;
    h.on = true;
    h.starts++;
    h.onSince = h.modeSince = Date.now();
    h.mode = 'active';
    const closeMode = () => {
      if (h.mode === 'still') h.stillMs += Date.now() - h.modeSince;
      h.modeSince = Date.now();
    };
    return {
      stop() {
        closeMode();
        if (h.on) h.gpsOnMs += Date.now() - h.onSince;
        h.on = false;
      },
      setMode(m: 'active' | 'still') {
        if (m === h.mode) return;
        closeMode();
        h.mode = m;
      }
    };
  }
}));
const metres = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => Math.hypot((a.lat - b.lat) * 111_320, (a.lng - b.lng) * 76_000);

vi.mock('./safeStorage', async (orig) => {
  const m = await orig<typeof import('./safeStorage')>();
  return {
    ...m,
    set: async (k: string, v: unknown) => {
      h.writes++;
      h.bytes += JSON.stringify(v)?.length ?? 0;
      return m.set(k, v);
    }
  };
});

// the phone is in a pocket all day
(globalThis as unknown as { document: object }).document = { visibilityState: 'hidden', addEventListener() {}, removeEventListener() {} };

describe('battery budget for a ski day', () => {
  it('runs a full day within budget', async () => {
    const { resort } = await import('../data/resort');
    const { simulateFixes, rng } = await import('./tracker/sim');
    const { store } = await import('./store');
    const services = await import('./services');

    const day = (hh: number, mm = 0) => new Date(2027, 0, 12, hh, mm).getTime();
    vi.useFakeTimers({ now: day(7), toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });

    const noop = async () => {};
    const unsub = () => () => {};
    store.set({
      me: { uid: 'me', name: 'Test', color: '#7CC4FF' },
      backend: {
        mode: 'demo',
        onAuth: unsub, signIn: noop, signUp: noop, resetPassword: noop, signOut: noop, updateProfile: noop,
        publishLocation: async () => void h.loc++,
        onLocations: unsub,
        publishStats: async () => void h.stats++,
        onStats: unsub, createMeetup: noop, rsvp: noop, deleteMeetup: noop, onMeetups: unsub,
        vote: noop, onVotes: unsub, addPhoto: noop, deletePhoto: noop, addClip: noop, getClip: async () => null, onPhotos: unsub, addVoice: noop, onVoice: unsub, deleteVoice: noop, deleteTrack: noop,
        addJump: noop, onJumps: unsub, setLiftStatus: noop, onLiftStatus: unsub, setSnow: noop, onSnow: unsub,
        publishTrack: noop, getTracks: async () => [], enablePush: async () => false, deleteMyData: noop
      }
    });

    const r = rng(3);
    const still = (lat: number, lng: number) => (t: number): RawFix => ({ t, lat: lat + (r() - 0.5) * 0.00008, lng: lng + (r() - 0.5) * 0.00012, alt: null, acc: 8 + r() * 6, speed: r() * 0.3, heading: null });
    const home = resort.pois.find((p) => p.kind === 'home')!.pos;
    const hut = resort.pois.find((p) => p.kind === 'hut')!.pos;
    const am = simulateFixes(11, day(8, 30), 3.5 * 3600);
    const pm = simulateFixes(12, day(13), 3.25 * 3600);
    const fixAt = (t: number): RawFix =>
      t < day(8, 30) ? still(home[0], home[1])(t) : t < day(12) ? { ...am[Math.floor((t - day(8, 30)) / 1000)], t } : t < day(13) ? still(hut[0], hut[1])(t) : { ...pm[Math.min(pm.length - 1, Math.floor((t - day(13)) / 1000))], t };

    let cpu = 0;
    const t0 = performance.now();
    await services.startTracking({ standby: true });
    cpu += performance.now() - t0;
    for (let t = day(7) + 1000; t <= day(16, 15); t += 1000) {
      const a = performance.now();
      await vi.advanceTimersByTimeAsync(1000);
      if (h.on && h.onFix) {
        const f = fixAt(t);
        if (h.mode === 'active' || !h.lastSent || metres(f, h.lastSent) > 40) {
          h.fixes++;
          h.lastSent = { lat: f.lat, lng: f.lng };
          h.onFix(f);
        }
      }
      cpu += performance.now() - a;
    }
    const b = performance.now();
    await services.stopTracking();
    cpu += performance.now() - b;
    vi.useRealTimers();

    const summary = store.get().days[store.get().todayKey] ?? Object.values(store.get().days)[0];
    const report = {
      gpsOnHours: +(h.gpsOnMs / 3_600_000).toFixed(2),
      gpsFullPowerHours: +((h.gpsOnMs - h.stillMs) / 3_600_000).toFixed(2),
      gpsStillHours: +(h.stillMs / 3_600_000).toFixed(2),
      gpsStarts: h.starts,
      fixesProcessed: h.fixes,
      cpuSeconds: +(cpu / 1000).toFixed(1),
      storageWrites: h.writes,
      storageMB: +(h.bytes / 1e6).toFixed(1),
      locationWrites: h.loc,
      statsWrites: h.stats,
      runs: summary?.runs.length,
      km: summary && +(summary.skiDistance / 1000).toFixed(1),
      lunchStops: summary?.huts?.length ?? 0
    };
    console.log('BATTERY REPORT', JSON.stringify(report, null, 1));
    // the day must still be recorded properly…
    expect(report.runs).toBeGreaterThan(40);
    expect(report.km).toBeGreaterThan(45);
    expect(report.lunchStops).toBe(1);
    // …within budget. Before the battery work this day cost 9.25 h of full-power GPS, 268 s of CPU,
    // 2.8 GB of storage writes, 1,785 location and 95 stats uploads.
    expect(report.gpsFullPowerHours).toBeLessThan(7.2); // breakfast and lunch in still mode
    expect(report.storageMB).toBeLessThan(60);
    expect(report.locationWrites).toBeLessThan(1100);
    expect(report.statsWrites).toBeLessThan(40);
    expect(report.cpuSeconds).toBeLessThan(40); // generous: CI machines vary
  }, 600_000);
});
