// Jump detection from the motion sensors. In free fall the accelerometer reads close to zero;
// the landing is a hard spike. Just for fun: a phone in a jacket pocket only roughly agrees.

export const FREE_FALL = 2.5; // m/s², well under gravity
const LANDED = 6;
const MIN_MS = 180;
const MAX_MS = 2500;

type MotionCtor = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** iOS only grants motion access from a tap, so call this from a button handler. */
export async function requestMotion(): Promise<boolean> {
  if (typeof DeviceMotionEvent === 'undefined') return false;
  const req = (DeviceMotionEvent as unknown as MotionCtor).requestPermission;
  if (!req) return true;
  try {
    return (await req()) === 'granted';
  } catch {
    return false;
  }
}

/**
 * Feed it the strength of the acceleration (m/s²) with a timestamp; it returns the airtime in
 * ms when a jump has just landed. Pure, so it can be tested with made-up sensor data.
 */
export function jumpDetector() {
  let fallStart: number | null = null;
  let lastJump = -Infinity;
  return (g: number, now: number): number | null => {
    if (g < FREE_FALL) fallStart ??= now;
    else if (fallStart != null && g > LANDED) {
      const ms = now - fallStart;
      fallStart = null;
      if (ms >= MIN_MS && ms <= MAX_MS && now - lastJump > 1500) {
        lastJump = now;
        return Math.round(ms);
      }
    }
    return null;
  };
}

/** Listens to the motion sensor; `onSample` sees every reading (for the test screen). */
export function startAirtime(onJump: (ms: number) => void, onSample?: (g: number, falling: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') return () => {};
  const detect = jumpDetector();
  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    const g = Math.hypot(a.x, a.y, a.z);
    const ms = detect(g, performance.now());
    onSample?.(g, g < FREE_FALL);
    if (ms != null) onJump(ms);
  };
  window.addEventListener('devicemotion', onMotion);
  return () => window.removeEventListener('devicemotion', onMotion);
}

/** Height of a jump from its airtime: up and down take half the time each. */
export const jumpHeight = (ms: number) => (9.81 * (ms / 1000) ** 2) / 8;
