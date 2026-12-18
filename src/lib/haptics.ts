/**
 * One small vocabulary of vibrations, so each one means something:
 * - tick: a soft confirmation (tracking starts, an answer is saved)
 * - record: a personal best or a new badge, always the same double pulse
 * - heads: something to look at now (a meetup soon, a friend far away)
 * - alarm: someone may need help, long and impossible to miss
 */
const PATTERNS = {
  tick: 12,
  record: [24, 70, 24, 70, 60],
  heads: [160, 90, 160],
  alarm: [600, 200, 600, 200, 600],
} as const;

export type Haptic = keyof typeof PATTERNS;

export function haptic(kind: Haptic) {
  try {
    const p = PATTERNS[kind];
    navigator.vibrate?.(typeof p === 'number' ? p : [...p]);
  } catch {
    /* no vibration motor, or blocked until the first tap */
  }
}
