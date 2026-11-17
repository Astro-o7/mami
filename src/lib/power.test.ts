// The pocket check's location step: in the Android app the answer must come from Android itself,
// because the WebView's permission query says "prompt" forever, even after you allowed it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const status = vi.fn();
let platform = 'android';
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => platform !== 'web', getPlatform: () => platform },
  registerPlugin: () => ({ status })
}));
const { locationStatus } = await import('./power');

describe('locationStatus', () => {
  beforeEach(() => {
    platform = 'android';
    status.mockReset();
    // what a WebView answers whatever the app's permission is
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'prompt' }) } });
  });

  it('turns green once Android says all the time and precise', async () => {
    status.mockResolvedValue({ exempt: true, saver: false, notifications: true, location: true, precise: true, always: true });
    expect(await locationStatus()).toEqual({ state: 'ok', gap: 'none' });
  });

  it('says what is missing: all the time, precise, or both', async () => {
    status.mockResolvedValue({ location: true, precise: true, always: false });
    expect(await locationStatus()).toEqual({ state: 'todo', gap: 'always' });
    status.mockResolvedValue({ location: true, precise: false, always: true });
    expect(await locationStatus()).toEqual({ state: 'todo', gap: 'precise' });
    status.mockResolvedValue({ location: false, precise: false, always: false });
    expect(await locationStatus()).toEqual({ state: 'todo', gap: 'both' });
  });

  it('an older app without the check falls back to the browser answer', async () => {
    status.mockResolvedValue({ exempt: true, saver: false, notifications: true });
    expect(await locationStatus()).toEqual({ state: 'unknown' });
  });

  it('in a browser it uses the browser answer', async () => {
    platform = 'web';
    Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'granted' }) } });
    expect(await locationStatus()).toEqual({ state: 'ok' });
    expect(status).not.toHaveBeenCalled();
  });
});
