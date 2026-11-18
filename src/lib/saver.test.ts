// Battery saver around the ski day: ask to switch it off at the start, and back on at the end
// only when it was on before. Apps can't flip it themselves, so these are asks, never switches.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const status = vi.fn();
const nudge = vi.fn(async (_o: unknown) => {});
const cancel = vi.fn(async () => {});
let android = true;
vi.mock('./power', () => ({
  isAndroidApp: () => android,
  batteryStatus: () => status(),
  saverNudge: (o: unknown) => nudge(o),
  cancelSaverNudge: () => cancel()
}));
const { saverDayStart, saverDayEnd } = await import('./saver');
const { store } = await import('./store');
const { ls } = await import('./safeStorage');
const saverOn = (on: boolean) => status.mockResolvedValue({ exempt: 'ok', notifications: 'ok', saver: on ? 'todo' : 'ok' });

describe('battery saver around the ski day', () => {
  beforeEach(() => {
    android = true;
    ls.remove('mami.saverWasOn');
    nudge.mockClear();
    cancel.mockClear();
    store.set({ saverAsk: undefined });
  });

  it('on at the start: asks to turn it off, and at the end asks to turn it back on', async () => {
    saverOn(true);
    await saverDayStart('2027-01-12');
    expect(nudge).toHaveBeenCalledTimes(1);
    expect(store.get().saverAsk).toBe('off');
    saverOn(false); // the skier switched it off
    await saverDayEnd();
    expect(nudge).toHaveBeenCalledTimes(2);
    expect(nudge.mock.calls[1][0]).toMatchObject({ button: expect.any(String) });
    expect(store.get().saverAsk).toBe('on');
  });

  it('off at the start: no ask at the start, none at the end', async () => {
    saverOn(false);
    await saverDayStart('2027-01-12');
    await saverDayEnd();
    expect(nudge).not.toHaveBeenCalled();
    expect(store.get().saverAsk).toBeUndefined();
  });

  it('left on all day: nothing to turn back on at the end', async () => {
    saverOn(true);
    await saverDayStart('2027-01-12');
    await saverDayEnd();
    expect(nudge).toHaveBeenCalledTimes(1); // only the morning ask
    expect(store.get().saverAsk).toBeUndefined(); // the morning popup is closed at the end
  });

  it('asks once a day, also when the app restarts mid-day', async () => {
    saverOn(true);
    await saverDayStart('2027-01-12');
    await saverDayStart('2027-01-12');
    expect(nudge).toHaveBeenCalledTimes(1);
  });

  it('turned on during the day (not in the morning): no ask at the end', async () => {
    saverOn(false);
    await saverDayStart('2027-01-12');
    saverOn(true);
    await saverDayEnd();
    expect(nudge).not.toHaveBeenCalled();
  });

  it('nothing outside the Android app', async () => {
    android = false;
    saverOn(true);
    await saverDayStart('2027-01-12');
    await saverDayEnd();
    expect(nudge).not.toHaveBeenCalled();
  });
});
