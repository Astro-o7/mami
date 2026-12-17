// Test mode: the location test shares like a ski day (but records none), measures the gaps, and
// the battery test works out a ski day's cost. Simulated days never reach the crew's rankings.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawFix } from './tracker/types';
import type { LiveLocation, MemberStats } from './backend/types';

const h = vi.hoisted(() => ({
  feed: null as null | ((f: RawFix) => void),
  stopped: 0,
  journal: [] as RawFix[],
  native: false,
  spoken: [] as string[],
  impacts: [] as { t: number; g: number }[]
}));

vi.mock('./tracker/source', () => ({
  STILL_DISTANCE: 40,
  startFixSource: async (onFix: (f: RawFix) => void) => {
    h.feed = onFix;
    return { stop: () => void h.stopped++, setMode() {} };
  }
}));
vi.mock('./power', () => ({
  drainJumps: async () => [],
  drainTurns: async () => ({ turns: [], impacts: h.impacts.splice(0) }),
  speak: async (text: string) => void h.spoken.push(text),
  startTurns: async () => false,
  stopTurns: async () => {},
  startJumps: async () => false,
  stopJumps: async () => {},
  showOngoing: async () => {},
  askNotifications: async () => false,
  onStopTap() {},
  isAndroidApp: () => false,
  isIosApp: () => false,
  lastLocationIos: async () => null,
  nativeLocationAllowed: async () => false,
  hasNativePower: () => h.native,
  showNotification: async () => 'none',
  watchBattery: () => () => {},
  drainBattery: async () => [],
  hideOngoing: async () => {},
  saverNudge: async () => {},
  cancelSaverNudge: async () => {},
  batteryStatus: async () => ({ exempt: 'ok', saver: 'ok', notifications: 'ok' }),
  batteryNow: async () => ({ level: 81, charging: false }),
  drainFixes: async () => {
    const fixes = h.journal;
    h.journal = [];
    return { fixes, stopAt: 0 };
  }
}));

const sent: (LiveLocation | null)[] = [];
const backend = {
  mode: 'firebase',
  publishLocation: async (l: LiveLocation | null) => void sent.push(l),
  publishTrack: async () => {},
  publishStats: async () => {},
  onJumps: () => () => {},
  addJump: async () => {}
};

async function setup() {
  const { store } = await import('./store');
  store.set({ me: { uid: 'u1', name: 'Mo', color: '#7CC4FF' }, backend: backend as never, tracking: false, locTest: undefined });
  store.set((s) => ({ settings: { ...s.settings, shareLocation: true } }));
  return { store, tm: await import('./testmode') };
}

// walking north from Amersfoort station, 1.5 m/s, one fix a second
const fix = (i: number, t0: number, o: Partial<RawFix> = {}): RawFix => ({ t: t0 + i * 1000, lat: 52.153 + i * 1.5 * 9e-6, lng: 5.373, alt: 5, acc: 8, speed: 1.5, heading: 0, ...o });

describe('location test', () => {
  beforeEach(() => {
    sent.length = 0;
    h.journal = [];
    h.native = false;
  });

  it('shares like a ski day: the first fix, then after 20 s and 40 m, or 2 min standing', async () => {
    const { store, tm } = await setup();
    expect(await tm.startLocTest()).toBeNull();
    const t0 = 1_700_000_000_000;
    for (let i = 0; i <= 60; i++) h.feed!(fix(i, t0));
    const lt = store.get().locTest!;
    expect(lt.fixes).toHaveLength(61);
    // 0 s (first), then 21 s (31.5 m moved: not yet 40 m)… 27 s (40.5 m), 54 s
    expect(lt.sent.map((t) => (t - t0) / 1000)).toEqual([0, 27, 54]);
    expect(sent).toHaveLength(3);
    expect(sent[0]).toMatchObject({ uid: 'u1', name: 'Mo', activity: 'ski' });
    // standing still where the walk ended: only the two-minute heartbeat
    const end = fix(60, t0);
    for (let i = 61; i <= 400; i++) h.feed!({ ...end, t: t0 + i * 1000, speed: 0 });
    const after = store.get().locTest!.sent.slice(3).map((t) => (t - t0) / 1000);
    expect(after).toEqual([175, 296]);
    expect(sent[3]).toMatchObject({ activity: 'idle' });
    await tm.stopLocTest();
    expect(store.get().locTest).toBeUndefined();
    expect(sent[sent.length - 1]).toBeNull(); // the test dot leaves the map
    expect(h.stopped).toBeGreaterThan(0);
  });

  it('a wild fix (±300 m) is counted but neither drawn as a jump nor shared', async () => {
    const { store, tm } = await setup();
    await tm.startLocTest();
    const t0 = 1_700_000_000_000;
    for (let i = 0; i <= 30; i++) h.feed!(fix(i, t0));
    const before = sent.length;
    h.feed!(fix(31, t0, { lat: 52.156, acc: 300, speed: null }));
    const lt = store.get().locTest!;
    const wild = lt.fixes[lt.fixes.length - 1];
    expect(wild).toMatchObject({ acc: 300, bad: true });
    expect(lt.fixes.filter((f) => !f.bad).every((f) => Math.abs(f.lat - 52.153) < 0.001)).toBe(true);
    for (let i = 32; i <= 70; i++) h.feed!(fix(i, t0));
    expect(sent.slice(before).every((l) => l && Math.abs(l.lat - 52.153) < 0.001)).toBe(true);
    await tm.stopLocTest();
  });

  it('measures the gaps, and the top speed the way a ski day counts it', async () => {
    const { store, tm } = await setup();
    await tm.startLocTest();
    const t0 = Date.now();
    // a train at 30 m/s (108 km/h) for 20 s
    const train = (i: number, o: Partial<RawFix> = {}): RawFix => ({ t: t0 + i * 1000, lat: 52.153 + i * 30 * 9e-6, lng: 5.373, alt: 5, acc: 8, speed: 30, heading: 0, ...o });
    for (let i = 0; i < 20; i++) h.feed!(train(i));
    // then 95 s without GPS (a tunnel), and a wild jump with no speed: 5 km in a second
    h.feed!(train(114, { speed: null, acc: 25 }));
    h.feed!(train(115, { speed: null, acc: 25, lat: 52.2 }));
    const lt = store.get().locTest!;
    expect(lt.maxGap).toBe(95_000);
    expect(lt.topSpeed).toBeCloseTo(30, 0);
    // the raw peak shows the jump the filter kept out
    expect(lt.rawTop).toBeGreaterThan(100);
    expect(lt.fixes[lt.fixes.length - 1].v).toBeLessThanOrEqual(42); // never above what a ski day accepts
    expect(tm.longestSendGap({ ...lt, since: t0, sent: [t0, t0 + 95_000] }, t0 + 100_000)).toBe(95_000);
    await tm.stopLocTest();
  });

  it('a single spike of the phone’s speed is no top speed', async () => {
    const { store, tm } = await setup();
    await tm.startLocTest();
    const t0 = Date.now();
    for (let i = 0; i < 30; i++) h.feed!(fix(i, t0, { speed: i === 15 ? 55 : 1.5 })); // one reading of 200 km/h while walking
    const lt = store.get().locTest!;
    expect(lt.rawTop).toBe(55);
    expect(lt.topSpeed).toBeLessThan(3);
    await tm.stopLocTest();
  });

  it('refuses while a ski day is recorded, and takes in the journal of the apps', async () => {
    const { store, tm } = await setup();
    store.set({ tracking: true });
    expect(await tm.startLocTest()).toBe('tracking');
    expect(store.get().locTest).toBeUndefined();
    store.set({ tracking: false });
    h.native = true;
    await tm.startLocTest();
    const t0 = Date.now();
    h.feed!(fix(0, t0));
    h.journal = [fix(1, t0), fix(2, t0), fix(0, t0)]; // the page slept; one already seen
    await tm.catchUpLocTest();
    expect(store.get().locTest!.fixes.map((f) => f.t - t0)).toEqual([0, 1000, 2000]);
    await tm.stopLocTest();
  });
});

describe('battery test', () => {
  it('keeps start and end and works out a 7-hour day', async () => {
    const { tm } = await setup();
    const now = vi.spyOn(Date, 'now');
    now.mockReturnValue(1_000_000);
    tm.startBatteryTest(90, 'pocket-web');
    expect(tm.batteryTests()[0]).toMatchObject({ startPct: 90, what: 'pocket-web' });
    now.mockReturnValue(1_000_000 + 2 * 3_600_000);
    tm.endBatteryTest(74);
    const b = tm.batteryTests()[0];
    expect(tm.drainPerHour(b)).toBe(8);
    // a second one, too short to say
    tm.startBatteryTest(74, 'normal');
    now.mockReturnValue(1_000_000 + 2 * 3_600_000 + 5 * 60_000);
    tm.endBatteryTest(74);
    expect(tm.drainPerHour(tm.batteryTests()[1])).toBeNull();
    tm.removeBatteryTest(b.start);
    expect(tm.batteryTests()).toHaveLength(1);
    now.mockRestore();
    expect(await tm.phoneBattery()).toBe(81);
  });
});

describe('the crew never sees a test', () => {
  it('leaves simulated days out of the published stats, with the real group', async () => {
    const { store } = await setup();
    const services = await import('./services');
    const published: MemberStats[] = [];
    store.set({ backend: { ...backend, publishStats: async (s: MemberStats) => void published.push(s) } as never });
    const { analyzeDay } = await import('./tracker/analyze');
    await services.simulateDay();
    expect(Object.values(store.get().days).some((d) => d.simulated)).toBe(true);
    await services.publishStats();
    const st = published[published.length - 1];
    expect(st.days).toBe(0);
    expect(st.skiDistance).toBe(0);
    expect(st.dev).toBe('web');
    // in demo mode (nobody else) they count, to explore the app
    store.set({ backend: { ...backend, mode: 'demo', publishStats: async (s: MemberStats) => void published.push(s) } as never });
    await services.publishStats();
    expect(published[published.length - 1].days).toBe(1);
    void analyzeDay;
  });
});

describe('at home during ski hours', () => {
  it('ends auto mode’s wait for a lift, and no auto start interrupts the test', async () => {
    h.native = false; // the website at home
    const { store, tm } = await setup();
    const services = await import('./services');
    store.set((s) => ({ settings: { ...s.settings, autoTrack: true, autoStop: '23:59' } }));
    await services.startTracking({ standby: true });
    expect(store.get()).toMatchObject({ tracking: true, standby: true });
    expect(await tm.startLocTest()).toBeNull();
    expect(store.get().tracking).toBe(false);
    expect(store.get().locTest).toBeTruthy();
    // after the test auto mode waits for the first lift again (before 7 in the morning it doesn't),
    // but only near the mountain
    const geo = await import('./geofence');
    geo.setCoarseSource(async () => ({ lat: 46.87, lng: 12.78, t: Date.now() })); // Lienz
    await tm.stopLocTest();
    await vi.waitFor(() => expect(store.get().tracking).toBe(new Date().getHours() >= 7));
    if (store.get().tracking) await services.stopTracking();
  });

  it('auto mode stays off 30 km or more from the mountain, and goes to sleep when you drive away', async () => {
    h.native = false;
    const { store, tm } = await setup();
    const services = await import('./services');
    const geo = await import('./geofence');
    store.set((s) => ({ settings: { ...s.settings, autoTrack: true, autoStop: '23:59' } }));
    // at home in Amersfoort: the test ends, auto mode doesn't take the GPS
    geo.setCoarseSource(async () => ({ lat: 52.156, lng: 5.387, t: Date.now() }));
    expect(await tm.startLocTest()).toBeNull();
    await tm.stopLocTest();
    await new Promise((r) => setTimeout(r, 20));
    expect(store.get().tracking).toBe(false);
    // no position to be had (location not allowed): no auto start either
    geo.setCoarseSource(async () => null);
    expect(await geo.nearResort()).toBeNull();
    // in standby near the mountain, then a sharp fix from Lienz town 40 km away (wrong old position)
    await services.startTracking({ standby: true });
    expect(store.get().standby).toBe(true);
    geo.setCoarseSource(async () => ({ lat: 46.87, lng: 12.78, t: Date.now() })); // an old position said near
    const t0 = Date.now();
    for (let i = 0; i < 4; i++) h.feed?.({ t: t0 + i * 5000, lat: 46.83 + i * 1e-5, lng: 13.3, acc: 8, alt: 700, speed: 0, heading: null } as RawFix);
    await vi.waitFor(() => expect(store.get().tracking).toBe(false));
    // and it believes the real fix for a while, not the old position: no restart loop
    expect(await geo.nearResort()).toBe(false);
  });
});

describe('the 30 km line', () => {
  it('measures from the middle of Zettersfeld', async () => {
    const geo = await import('./geofence');
    expect(geo.kmFromResort(46.87, 12.779)).toBeLessThan(3);
    expect(geo.kmFromResort(46.829, 12.769)).toBeLessThan(6); // Lienz town
    expect(geo.kmFromResort(47.27, 11.39)).toBeGreaterThan(100); // Innsbruck
    expect(geo.kmFromResort(52.156, 5.387)).toBeGreaterThan(700); // Amersfoort
  });

  it('asks where you are at most every 10 minutes', async () => {
    const geo = await import('./geofence');
    let asks = 0;
    let at = { lat: 52.156, lng: 5.387, t: 0 };
    geo.setCoarseSource(async () => (asks++, at));
    const t0 = 1_000_000;
    expect(await geo.nearResort(t0)).toBe(false);
    at = { lat: 46.86, lng: 12.6, t: 0 }; // arrived (about 14 km off)
    expect(await geo.nearResort(t0 + 5 * 60_000)).toBe(false); // still the old answer
    expect(await geo.nearResort(t0 + 11 * 60_000)).toBe(true);
    expect(asks).toBe(2);
    geo.setCoarseSource(null);
  });
});

describe('the kicker reminder', () => {
  it('reminds once a day on arriving at the Speeltuin, only when switched on', async () => {
    h.native = false;
    const { store } = await setup();
    const services = await import('./services');
    const titles = () => store.get().toasts.map((x) => x.title).filter((x) => /kicker|schans/i.test(x));
    (await import('./safeStorage')).ls.remove('mami.kickerReminded');
    const ride = async () => {
      await services.startTracking();
      const t0 = Date.now();
      // down the Speeltuin line at skiing speed, sharp fixes
      for (let i = 0; i < 6; i++) h.feed?.({ t: t0 + i * 1000, lat: 46.86653 - i * 0.00005, lng: 12.79513 + i * 0.00003, acc: 5, alt: 1890 - i, speed: 6, heading: null } as RawFix);
      await new Promise((r) => setTimeout(r, 20));
      await services.stopTracking();
    };
    store.set((s) => ({ settings: { ...s.settings, kickerReminder: false }, toasts: [] }));
    await ride();
    expect(titles()).toEqual([]);
    store.set((s) => ({ settings: { ...s.settings, kickerReminder: true }, toasts: [] }));
    await ride();
    expect(titles()).toHaveLength(1);
    expect(store.get().toasts.find((x) => /schans|kicker/i.test(x.title))?.body).toMatch(/Waterpas|Level/);
    store.set({ toasts: [] });
    await ride(); // the same day again: no second reminder
    expect(titles()).toEqual([]);
  });
});


describe('the voice coach', () => {
  it('talks once per run, after the lift ride is found, not about old runs and not when off', async () => {
    const { store } = await import('./store');
    const { coachRun } = await import('./services');
    const now = Date.now();
    const run = (start: number) => ({ start, end: start + 120_000, distance: 900, drop: 200, maxSpeed: 15, maxAt: { t: start, lat: 0, lng: 0 }, avgSpeed: 8, pistes: [], bestByPiste: {}, timeByPiste: {}, i0: 0, i1: 1 });
    const r1 = run(now - 300_000);
    const day = { runs: [r1], lifts: [] as { start: number }[] } as unknown as import('./tracker/types').DaySummary;
    const turns = Array.from({ length: 8 }, (_, i) => ({ t: r1.start + 10_000 + i * 1000, dir: (i % 2 ? -1 : 1) as 1 | -1, ms: 1000, deg: 60, lean: 30, peak: 1.2, v: 10 }));
    store.set({ tracking: true, standby: false, demo: false, todayKey: 'k', days: { k: day }, turns: { k: turns }, settings: { ...store.get().settings, voiceCoach: false, lang: 'nl' } });
    h.spoken = [];
    await coachRun(now);
    expect(h.spoken).toEqual([]); // switched off
    store.set({ settings: { ...store.get().settings, voiceCoach: true } });
    await coachRun(now);
    expect(h.spoken).toEqual([]); // still skiing: no lift yet
    store.set({ days: { k: { ...day, lifts: [{ start: r1.end + 60_000 }] } as unknown as import('./tracker/types').DaySummary } });
    await coachRun(now);
    expect(h.spoken.length).toBe(1);
    expect(h.spoken[0]).toContain('8 bochten');
    await coachRun(now);
    expect(h.spoken.length).toBe(1); // once
    // a run from long ago (found after a restart): kept quiet
    const old = run(now);
    store.set({ days: { k: { runs: [old], lifts: [{ start: old.end + 60_000 }] } as unknown as import('./tracker/types').DaySummary } });
    await coachRun(now + 3_600_000);
    expect(h.spoken.length).toBe(1);
    store.set({ tracking: false });
  });
});

describe('fall detection', () => {
  it('a knock at speed, then lying still: asks, counts down, then alerts the crew; "I am OK" stops it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { store } = await import('./store');
    const { ingestTurns, checkFalls, cancelFall } = await import('./services');
    const sent: { kind: string; title: string }[] = [];
    const T = Date.now() - 50_000;
    const pts = [];
    for (let s = -10; s <= 45; s++) pts.push({ t: T + s * 1000, lat: 46.86 + (s < 0 ? s * 12 : 0) / 111_320, lng: 12.8, alt: 2000, v: s < 0 ? 12 : 0.1, acc: 5 });
    const backend = { createMeetup: async (m: { kind: string; title: string }) => void sent.push(m) } as unknown as NonNullable<ReturnType<typeof store.get>['backend']>;
    store.set({ tracking: true, demo: false, standby: false, todayKey: 'k', days: {}, todayPoints: pts, live: undefined, backend, fall: undefined, settings: { ...store.get().settings, lang: 'nl', fallDetection: true } });
    h.impacts = [{ t: T, g: 4.5 }];
    h.spoken = [];
    await ingestTurns();
    expect(store.get().fall).toBeDefined();
    expect(h.spoken[0]).toContain('Ben je gevallen');
    // "I'm OK"
    cancelFall();
    await vi.advanceTimersByTimeAsync(61_000);
    expect(sent).toEqual([]);
    // again, and this time no answer
    h.impacts = [{ t: T + 1, g: 4.5 }];
    await ingestTurns();
    expect(store.get().fall).toBeDefined();
    await vi.advanceTimersByTimeAsync(61_000);
    expect(sent.map((m) => m.kind)).toEqual(['sos']);
    expect(store.get().fall).toBeUndefined();
    // switched off: a knock is ignored
    store.set({ settings: { ...store.get().settings, fallDetection: false } });
    h.impacts = [{ t: T + 2, g: 4.5 }];
    await ingestTurns();
    checkFalls();
    expect(store.get().fall).toBeUndefined();
    vi.useRealTimers();
    store.set({ tracking: false, backend: undefined });
  });
});

describe('on time home', () => {
  it('a heads-up at 20 min to spare and when it is time to go, once each a day; off with no closing time', async () => {
    const { store } = await import('./store');
    const { homeRun } = await import('./services');
    const { resort } = await import('../data/resort');
    const { routeTo } = await import('./route');
    const b = resort.lifts.find((l) => l.id === 'faschingalm')!.path[0];
    const close = new Date(2027, 0, 12, 16, 0);
    const home = resort.pois.find((p) => p.kind === 'home')!;
    const need = Math.round(routeTo({ lat: b[0], lng: b[1], alt: b[2] }, { lat: home.pos[0], lng: home.pos[1] })!.seconds / 60);
    const at = (minBefore: number) => new Date(close.getTime() - minBefore * 60_000);
    const live = (d: Date) => ({ t: d.getTime(), lat: b[0], lng: b[1], alt: b[2], v: 0, acc: 5 });
    const homeToasts = () => store.get().toasts.filter((x) => /huis|lift/i.test(x.title + x.body));
    store.set((s) => ({ toasts: [], settings: { ...s.settings, liftsClose: '', lang: 'nl' } }));
    store.set({ live: live(at(need + 10)) });
    homeRun(at(need + 10));
    expect(homeToasts()).toEqual([]); // switched off
    store.set((s) => ({ settings: { ...s.settings, liftsClose: '16:00' } }));
    homeRun(at(need + 10));
    homeRun(at(need + 9)); // not twice
    expect(homeToasts().map((x) => x.title)).toEqual(['Liften sluiten bijna']);
    store.set({ live: live(at(need + 2)) });
    homeRun(at(need + 2));
    expect(homeToasts().map((x) => x.title).sort()).toEqual(['Liften sluiten bijna', 'Tijd om naar huis te gaan']);
  });
});
