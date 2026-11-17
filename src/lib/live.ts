// The crew on the live map. Positions arrive every 20–40 s (a phone shares after moving 40 m,
// at most every 20 s, and every 2 min when standing still), so a dot that jumps to each new spot
// looks broken. Instead it moves to the new spot over about as long as the update took: the dot
// is never more than one update behind, and the movement reads as skiing, not teleporting.

/** Seen within this: shown as live. */
export const LIVE_MS = 3 * 60_000;
/** Older than this: shown faded with a dashed edge, "last seen …". */
export const OLD_MS = 10 * 60_000;

export type Freshness = 'live' | 'stale' | 'old';

export function freshness(t: number, now = Date.now()): Freshness {
  const age = now - t;
  return age <= LIVE_MS ? 'live' : age <= OLD_MS ? 'stale' : 'old';
}

/**
 * How long to take moving a dot from its last spot to the new one: the time between the two
 * updates (so motion is continuous), within 0.8–20 s. A first sighting or a reconnect after
 * a long gap doesn't glide at all.
 */
export function glideMs(prevT: number | undefined, t: number): number {
  if (prevT == null || t <= prevT) return 1000;
  const gap = t - prevT;
  if (gap > 120_000) return 0;
  return Math.min(20_000, Math.max(800, gap * 0.9));
}
