// The phone's web view is throttled with the screen off, so live fixes stop arriving. The native
// side journals every fix; this checks that the app replays it and the ride has no hole.
import { describe, expect, it, vi } from 'vitest';
import type { RawFix } from './tracker/types';

const h = vi.hoisted(() => ({
  feed: null as null | ((f: RawFix) => void),
  journal: [] as RawFix[],
  stopAt: 0,
  notes: [] as { title: string; text: string; stop: string }[]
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
  drainFixes: async () => {
    const r = { fixes: h.journal, stopAt: h.stopAt };
    h.journal = [];
    h.stopAt = 0;
    return r;
  },
  showOngoing: async (o: { title: string; text: string; stop: string }) => void h.notes.push(o),
  hideOngoing: async () => {},
  askNotifications: async () => true,
  onStopTap() {}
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
      mode: 'demo', onAuth: unsub, signIn: noop, signUp: noop, signOut: noop, updateProfile: noop,
      publishLocation: noop, onLocations: unsub, publishStats: noop, onStats: unsub, createMeetup: noop, rsvp: noop,
      deleteMeetup: noop, onMeetups: unsub, vote: noop, onVotes: unsub, addPhoto: noop, deletePhoto: noop, onPhotos: unsub,
      addJump: noop, onJumps: unsub, setLiftStatus: noop, onLiftStatus: unsub, publishTrack: noop, getTracks: async () => [], enablePush: async () => false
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
});
