// With the phone in a pocket the app stops streaming everyone's positions, stats, votes and
// photos (each update wakes the radio). Meetups keep streaming: they're what pings you.
import { describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ live: new Set<string>(), auth: null as null | ((m: unknown) => void), onVis: null as null | (() => void) }));
const sub = (name: string) => () => {
  h.live.add(name);
  return () => h.live.delete(name);
};

vi.mock('./backend', () => ({
  getBackend: async () => ({
    mode: 'demo',
    onAuth: (cb: (m: unknown) => void) => ((h.auth = cb), () => {}),
    onLocations: sub('locations'),
    onStats: sub('stats'),
    onMeetups: sub('meetups'),
    onLiftStatus: sub('lifts'),
    onSnow: sub('snow'),
    onVoice: sub('voice'),
    onVotes: sub('votes'),
    onPhotos: sub('photos'),
    publishStats: async () => {},
    publishLocation: async () => {}
  })
}));

const doc = { visibilityState: 'visible', addEventListener: (_: string, f: () => void) => (h.onVis = f), removeEventListener() {} };
(globalThis as unknown as { document: object }).document = doc;

describe('background listening', () => {
  it('drops the crew streams in the background and picks them up again', async () => {
    vi.useFakeTimers();
    const { boot } = await import('./services');
    await boot();
    h.auth!({ uid: 'me', name: 'Me', color: '#fff' });
    expect([...h.live].sort()).toEqual(['lifts', 'locations', 'meetups', 'photos', 'snow', 'stats', 'voice', 'votes']);

    doc.visibilityState = 'hidden';
    h.onVis!();
    expect([...h.live].sort()).toEqual(['lifts', 'meetups', 'voice']); // what pings you stays on

    doc.visibilityState = 'visible';
    h.onVis!();
    expect(h.live.size).toBe(8);
    vi.useRealTimers();
  });
});
