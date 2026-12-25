// The phone's web view is throttled with the screen off, so live fixes stop arriving. The native
// side journals every fix; this checks that the app replays it and the ride has no hole.
import { describe, expect, it, vi } from 'vitest';
import type { RawFix } from './tracker/types';

const h = vi.hoisted(() => ({
  feed: null as null | ((f: RawFix) => void),
  journal: [] as RawFix[],
  stopAt: 0,
  gate: null as null | Promise<void>,
  jumps: [] as { t: number; airMs: number }[],
  jumpsOn: false, turnsOn: false, turnsFlushed: 0,
  shared: [] as { airMs: number; kicker: string; v: number }[],
  notes: [] as { title: string; text: string; stop: string }[],
  flushed: 0
}));

vi.mock('./tracker/source', () => ({
  STILL_DISTANCE: 40,
  startFixSource: async (onFix: (f: RawFix) => void) => {
    h.feed = onFix;
    return { stop() {}, setMode() {} };
  }
}));
vi.mock('./power', () => ({
  isAndroidApp: () => true,
  hasNativePower: () => true,
  isIosApp: () => false,
  showNotification: () => {},
  batteryStatus: async () => ({ exempt: 'ok', saver: 'ok', notifications: 'ok' }),
  saverNudge: async () => {},
  batteryNow: async () => null,
  drainBattery: async () => [],
  watchBattery: () => () => {},
  cancelSaverNudge: async () => {},
  drainFixes: async () => {
    if (h.gate) await h.gate;
    const r = { fixes: h.journal, stopAt: h.stopAt };
    h.journal = [];
    h.stopAt = 0;
    return r;
  },
  showOngoing: async (o: { title: string; text: string; stop: string }) => void h.notes.push(o),
  hideOngoing: async () => {},
  askNotifications: async () => true,
  onStopTap() {},
  startJumps: async () => ((h.jumpsOn = true), true),
  stopJumps: async () => void (h.jumpsOn = false),
  startTurns: async () => ((h.turnsOn = true), true),
  stopTurns: async () => void (h.turnsOn = false),
  drainTurns: async (o?: { flush?: boolean }) => {
    if (o?.flush) h.turnsFlushed++;
    return { turns: [], impacts: [] };
  },
  drainJumps: async (o?: { flush?: boolean }) => {
    if (o?.flush) h.flushed++;
    const j = h.jumps;
    h.jumps = [];
    return j;
  }
}));
(globalThis as unknown as { document: object }).document = { visibilityState: 'hidden', addEventListener() {}, removeEventListener() {} };

async function setup() {
  const { store } = await import('./store');
  const services = await import('./services');
  const { simulateFixes } = await import('./tracker/sim');
  const noop = async () => {};
  const unsub = () => () => {};
  store.set({
    me: { uid: 'me', name: 'Test', color: '#7CC4FF' },
    backend: {
      mode: 'demo', onAuth: unsub, signIn: noop, signUp: noop, resetPassword: noop, signOut: noop, updateProfile: noop,
      publishLocation: noop, onLocations: unsub, publishStats: noop, onStats: unsub, createMeetup: noop, rsvp: noop,
      deleteMeetup: noop, onMeetups: unsub, vote: noop, onVotes: unsub, addPhoto: noop, deletePhoto: noop, addClip: noop, getClip: async () => null, onPhotos: unsub, addVoice: noop, onVoice: unsub, deleteVoice: noop, deleteTrack: noop,
      addJump: async (j: { airMs: number; kicker: string; v: number }) => void h.shared.push(j), onJumps: unsub, setLiftStatus: noop, onLiftStatus: unsub, setSnow: noop, onSnow: unsub, publishTrack: noop, getTracks: async () => [], enablePush: async () => false, deleteMyData: noop
    }
  });
  return { store, services, simulateFixes };
}

describe('recording while the screen is off', () => {
  it('fills the gap from the native journal, in order, without duplicates', async () => {
    const t0 = new Date(2027, 0, 12, 9, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { store, services, simulateFixes } = await setup();
    const fixes = simulateFixes(11, t0 + 1000, 20 * 60);
    await services.startTracking();
    // 2 minutes live, then 18 minutes with the web view asleep: only the journal has them
    fixes.slice(0, 120).forEach((f) => h.feed!(f));
    h.journal = fixes.slice(0, fixes.length); // the journal has everything, the live part twice
    await services.catchUp();
    const pts = store.get().todayPoints;
    const gaps = pts.slice(1).map((p, i) => p.t - pts[i].t);
    expect(pts.length).toBeGreaterThan(fixes.length * 0.9);
    expect(Math.max(...gaps)).toBeLessThan(5000); // no hole where the page was frozen
    expect(Math.min(...gaps)).toBeGreaterThan(0); // in order, nothing twice
    expect(new Set(pts.map((p) => p.t)).size).toBe(pts.length);
    expect(store.get().days[store.get().todayKey]?.runs.length).toBeGreaterThan(0);
    expect(h.notes.length).toBeGreaterThan(0); // the notification was posted
    await services.stopTracking();
    vi.useRealTimers();
  });

  it('stops the recording when Stop is pressed in the notification', async () => {
    const t0 = new Date(2027, 0, 13, 9, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { store, services } = await setup();
    await services.startTracking();
    expect(store.get().tracking).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    h.stopAt = Date.now();
    await services.catchUp();
    expect(store.get().tracking).toBe(false);
    vi.useRealTimers();
  });

  it('ignores a Stop press from before this recording started', async () => {
    const t0 = new Date(2027, 0, 14, 9, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { store, services } = await setup();
    h.stopAt = t0 - 3_600_000; // an hour old
    await services.startTracking();
    await services.catchUp();
    expect(store.get().tracking).toBe(true);
    await services.stopTracking();
    vi.useRealTimers();
  });

  it('holds live fixes that arrive while the journal is read, and keeps the order', async () => {
    const t0 = new Date(2027, 0, 15, 9, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { store, services, simulateFixes } = await setup();
    const fixes = simulateFixes(21, t0 + 1000, 10 * 60);
    await services.startTracking();
    let open!: () => void;
    h.gate = new Promise<void>((r) => (open = r));
    h.journal = fixes.slice(0, 400);
    const done = services.catchUp();
    fixes.slice(400, 430).forEach((f) => h.feed!(f)); // the page wakes up and live fixes come in mid-read
    open();
    h.gate = null;
    await done;
    const pts = store.get().todayPoints;
    const ts = pts.map((p) => p.t);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
    expect(new Set(ts).size).toBe(ts.length);
    expect(ts[ts.length - 1]).toBe(fixes[429].t); // nothing lost at the end either
    expect(Math.max(...ts.slice(1).map((t, i) => t - ts[i]))).toBeLessThan(5000);
    await services.stopTracking();
    vi.useRealTimers();
  });

  it('leaves out fixes from another day', async () => {
    const t0 = new Date(2027, 0, 16, 9, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { store, services, simulateFixes } = await setup();
    await services.startTracking();
    const yesterday = simulateFixes(31, t0 - 26 * 3600_000, 60);
    const now = simulateFixes(32, t0 + 1000, 120);
    h.journal = [...yesterday, ...now];
    await services.catchUp();
    const pts = store.get().todayPoints;
    expect(pts.length).toBeGreaterThan(100);
    expect(pts.every((p) => p.t >= t0)).toBe(true);
    await services.stopTracking();
    vi.useRealTimers();
  });

  it('after a restart mid-recording, only adds what the saved day does not have', async () => {
    const t0 = new Date(2027, 0, 17, 9, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { store, services, simulateFixes } = await setup();
    const { ls } = await import('./safeStorage');
    const { Recorder } = await import('./tracker/recorder');
    const fixes = simulateFixes(41, t0 + 1000, 5 * 60);
    // the saved day has the first 100 s
    const rec = new Recorder();
    const saved = fixes.slice(0, 100).map((f) => rec.push(f)!).filter(Boolean);
    store.set({ todayKey: new Date(t0).toISOString().slice(0, 10), todayPoints: saved });
    ls.set('mami.tracking', '1');
    h.journal = fixes; // the journal reaches back further than what was saved
    await services.startTracking({ resume: true }); // what boot() does after a restart: resumes and catches up
    await vi.advanceTimersByTimeAsync(50);
    const ts = store.get().todayPoints.map((p) => p.t);
    expect(new Set(ts).size).toBe(ts.length);
    expect(ts).toEqual([...ts].sort((a, b) => a - b));
    expect(ts.length).toBeGreaterThan(fixes.length * 0.9);
    await services.stopTracking();
    vi.useRealTimers();
  });

  it('still stops when Stop is pressed while a read is under way', async () => {
    const t0 = new Date(2027, 0, 18, 9, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { store, services } = await setup();
    await services.startTracking();
    let open!: () => void;
    h.gate = new Promise<void>((r) => (open = r));
    const first = services.catchUp(); // reading...
    h.stopAt = Date.now() + 1; // ...Stop pressed meanwhile: the notification's own catch-up call finds a read going
    await services.catchUp();
    open();
    h.gate = null;
    await first;
    await vi.advanceTimersByTimeAsync(10);
    expect(store.get().tracking).toBe(false);
    vi.useRealTimers();
  });

  it('after a restart picks up the same mode on the same day, and nothing after the stop time or the next day', async () => {
    const { services } = await setup();
    const { ls } = await import('./safeStorage');
    const at = (h: number, m = 0, d = 20) => new Date(2027, 0, d, h, m);
    ls.set('mami.tracking', 'standby:2027-01-20');
    expect(services.resumeMode(at(9))).toBe('standby');
    ls.set('mami.tracking', 'record:2027-01-20');
    expect(services.resumeMode(at(14))).toBe('record');
    expect(services.resumeMode(at(19))).toBeNull(); // after 16:15: the day is over
    expect(ls.get('mami.tracking')).toBeNull();
    ls.set('mami.tracking', 'record:2027-01-20');
    expect(services.resumeMode(at(9, 0, 21))).toBeNull(); // the next morning
    ls.set('mami.tracking', '1'); // written by an older version
    expect(services.resumeMode(at(11))).toBe('record');
    // started by hand after the stop time (an evening run): a restart picks it up again
    ls.set('mami.tracking', `record:2027-01-20:${at(17, 30).getTime()}`);
    expect(services.resumeMode(at(17, 50))).toBe('record');
    // started in the morning: past 16:15 the day is still over
    ls.set('mami.tracking', `record:2027-01-20:${at(9).getTime()}`);
    expect(services.resumeMode(at(17, 50))).toBeNull();
  });

  it('measures jumps on the Speeltuin only: on when you get there, off 90 s after you leave', async () => {
    const t0 = new Date(2027, 0, 19, 11, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { store, services } = await setup();
    const { PARK_LINE } = await import('../data/resort');
    const settle = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    h.shared = [];
    // a skier at 10 m/s: first elsewhere on the mountain, then down the Speeltuin, then away from it
    const fixes: RawFix[] = [];
    let t = t0 + 1000;
    const at = (lat: number, lng: number, speed = 10) => fixes.push({ t: (t += 1000), lat, lng, alt: 1900, acc: 5, speed, heading: 180 });
    // 700 m north-west of the park's top, skiing straight to it (no jumps in position: the
    // recorder rightly drops those as GPS spikes)
    const top = PARK_LINE[0];
    const from = [top[0] + 0.0045, top[1] - 0.0066];
    for (let i = 0; i < 70; i++) at(from[0] + ((top[0] - from[0]) * i) / 70, from[1] + ((top[1] - from[1]) * i) / 70);
    // the top of the park is close (under 45 m) from about the last 4 of these
    const parkFrom = fixes.findIndex((f) => Math.hypot((f.lat - top[0]) * 111_320, (f.lng - top[1]) * 76_000) < 40);
    for (let k = 1; k < PARK_LINE.length; k++) {
      const [a, b] = [PARK_LINE[k - 1], PARK_LINE[k]];
      const metres = Math.hypot((b[0] - a[0]) * 111_320, (b[1] - a[1]) * 111_320 * 0.684);
      for (let i = 0; i < metres / 10; i++) at(a[0] + ((b[0] - a[0]) * i * 10) / metres, a[1] + ((b[1] - a[1]) * i * 10) / metres);
    }
    const parkTo = fixes.length;
    const end = PARK_LINE[PARK_LINE.length - 1];
    for (let i = 1; i <= 150; i++) at(end[0] - i * 0.00009, end[1] - i * 0.0001);

    await services.startTracking();
    const feed = async (from: number, to: number) => {
      for (const f of fixes.slice(from, to)) {
        vi.setSystemTime(f.t);
        h.feed!(f);
      }
      await settle();
    };
    await feed(0, parkFrom - 6);
    expect(h.jumpsOn).toBe(false); // skiing elsewhere: the motion sensor stays off
    await feed(parkFrom - 6, parkFrom + 1);
    expect(h.jumpsOn).toBe(true); // on the Speeltuin: on at the first fix there
    expect(store.get().onPark).toBe(true);
    await feed(parkFrom + 1, parkTo);
    // a jump on the park counts; a "jump" from before, elsewhere on the mountain, does not
    const onPark = fixes[parkFrom + 20];
    const elsewhere = fixes[40];
    await services.ingestJumps([
      { t: onPark.t + 400, airMs: 640 },
      { t: elsewhere.t + 400, airMs: 520 }
    ]);
    const kept = store.get().air[store.get().todayKey] ?? [];
    expect(kept.map((j) => j.ms)).toEqual([640]);
    expect(h.shared.map((j) => [j.airMs, j.kicker])).toEqual([[640, '-']]);
    // the same jump read twice is not counted twice
    await services.ingestJumps([{ t: onPark.t + 400, airMs: 640 }]);
    expect((store.get().air[store.get().todayKey] ?? []).length).toBe(1);
    // away from the park: still on for a while (a stray fix doesn't switch it), off after 90 s
    await feed(parkTo, parkTo + 30);
    expect(h.jumpsOn).toBe(true);
    await feed(parkTo + 30, fixes.length);
    expect(h.jumpsOn).toBe(false);
    expect(store.get().onPark).toBe(false);
    await services.stopTracking();
    vi.useRealTimers();
  });

  it('saves battery without losing anything: the motion sensor rests with the GPS, the notification only changes when its text does', async () => {
    const t0 = new Date(2027, 0, 15, 11, 0).getTime();
    vi.useFakeTimers({ now: t0, toFake: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'Date'] });
    const { services } = await setup();
    const settle = async () => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    await services.startTracking();
    // a break at the top of the Speeltuin (the detector only runs there)
    const lat = 46.86512;
    const lng = 12.79605;
    for (let i = -4; i < 0; i++) {
      vi.setSystemTime(t0 + i * 1000);
      h.feed!({ t: t0 + i * 1000, lat, lng, alt: 1850, acc: 6, speed: 0.1, heading: null });
    }
    await settle();
    expect(h.jumpsOn).toBe(true);
    expect(h.turnsOn).toBe(true); // the turn detector runs all day, not just on the Speeltuin
    // six minutes in the same spot
    const notesBefore = h.notes.length;
    for (let i = 0; i < 6 * 60; i++) {
      vi.setSystemTime(t0 + i * 1000);
      h.feed!({ t: t0 + i * 1000, lat: lat + (i % 3) * 1e-6, lng, alt: 2000, acc: 6, speed: 0.1, heading: null });
    }
    await settle();
    expect(h.jumpsOn).toBe(false); // the GPS rests, so does the sensor: a jump there couldn't be checked anyway
    expect(h.turnsOn).toBe(false);
    // nothing changed in six minutes: the notification wasn't rebuilt every 30 s (12 times)
    expect(h.notes.length - notesBefore).toBeLessThanOrEqual(1);
    // asked to refresh with the same text (a lift ride, a queue): not rebuilt; changed text: rebuilt
    const n0 = h.notes.length;
    for (let k = 1; k <= 4; k++) {
      vi.setSystemTime(t0 + 6 * 60_000 + k * 31_000);
      services.refreshOngoing();
    }
    expect(h.notes.length - n0).toBeLessThanOrEqual(1);
    // off again: 60 m further down the Speeltuin
    const t1 = t0 + 6 * 60_000 + 1000;
    vi.setSystemTime(t1);
    h.feed!({ t: t1, lat: lat + (46.86402 - lat) * 0.41, lng: lng + (12.79714 - lng) * 0.41, alt: 1835, acc: 6, speed: 8, heading: 150 });
    await settle();
    expect(h.jumpsOn).toBe(true);
    // the end of the day takes the readings still in the sensor's batch first
    expect(h.turnsOn).toBe(true);
    const flushedBefore = h.flushed;
    const turnsFlushedBefore = h.turnsFlushed;
    await services.stopTracking();
    expect(h.flushed).toBe(flushedBefore + 1);
    expect(h.turnsFlushed).toBe(turnsFlushedBefore + 1);
    await Promise.resolve();
    expect(h.turnsOn).toBe(false);
    vi.useRealTimers();
  });
});
