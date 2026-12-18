import { afterEach, describe, expect, it, vi } from 'vitest';
import { store, undoable } from './store';

// node has no window: a bare EventTarget stands in for it
const win = new EventTarget();
Object.assign(globalThis, { addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), dispatchEvent: win.dispatchEvent.bind(win) });

describe('undo instead of confirm', () => {
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    vi.useFakeTimers();
    const log: string[] = [];
    const undo = undoable({
      icon: 'pin', title: 'Lunch cancelled', undoLabel: 'Undo', failBody: 'No connection',
      apply: () => log.push('apply'), revert: () => log.push('revert'), commit: () => void log.push('commit'),
    });
    return { log, undo };
  };

  it('shows the change at once and only makes it real when the toast runs out', () => {
    const { log } = setup();
    expect(log).toEqual(['apply']);
    expect(store.get().toasts.slice(-1)[0]?.action?.label).toBe('Undo');
    vi.advanceTimersByTime(5900);
    expect(log).toEqual(['apply']);
    vi.advanceTimersByTime(200);
    expect(log).toEqual(['apply', 'commit']);
  });

  it('undo puts it back and nothing reaches the server', () => {
    const { log, undo } = setup();
    undo();
    vi.advanceTimersByTime(10000);
    expect(log).toEqual(['apply', 'revert']);
  });

  it('leaving the app makes it real straight away', () => {
    const { log, undo } = setup();
    dispatchEvent(new Event('pagehide'));
    undo(); // too late
    vi.advanceTimersByTime(10000);
    expect(log).toEqual(['apply', 'commit']);
  });
});
