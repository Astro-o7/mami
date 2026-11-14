// Jump detection from the motion sensors. In free fall the accelerometer reads close to zero;
// the landing is a hard spike. What makes it dependable in a jacket pocket:
//  - a median of three readings, so one stray sample neither starts nor ends a jump;
//  - two thresholds (in below 3.5, out above 6 m/s²): a phone that swings in a pocket reads
//    2–3 m/s² in the air, and a reading hovering around one threshold would chop the jump up;
//  - a short knock in mid-air (the phone tapping your hip) doesn't end the flight;
//  - take-off and landing are timed between two readings, not on one, so the airtime is good
//    to a few milliseconds instead of one sample (17 ms at 60 Hz).

export const FREE_FALL = 3.5; // m/s²: in the air below this
const GROUND = 6; // m/s²: clearly carried again above this
const IMPACT = 13; // m/s²: a landing
const KNOCK_MS = 70; // a blip above FREE_FALL shorter than this is still the same flight
const MIN_MS = 160;
const MAX_MS = 3000;
const REFRACTORY_MS = 1000; // a bounce right after landing is not a second jump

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
  const buf: [number, number][] = []; // last three raw readings
  let prev: [number, number] | null = null; // last filtered reading
  let t0: number | null = null; // take-off
  let tEnd: number | null = null; // where the reading came back above FREE_FALL
  let free = 0; // readings in free fall this flight
  let all = 0;
  let tail = 0; // readings since it came back above FREE_FALL (the landing, not the flight)
  let lastLanding = -Infinity;
  /**
   * When the reading crossed `level` between two samples. A gentle change is followed along
   * its line; a big step (push-off to weightless, weightless to impact) happened somewhere
   * between the two readings, so the middle is the fair guess: reading it off the line would
   * shorten every jump by most of a sample at each end.
   */
  const cross = (a: [number, number], b: [number, number], level: number) => {
    if (Math.abs(b[1] - a[1]) > 6) return (a[0] + b[0]) / 2;
    return a[1] === b[1] ? b[0] : a[0] + ((level - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
  };

  const detect = (gRaw: number, now: number): number | null => {
    buf.push([now, gRaw]);
    if (buf.length > 3) buf.shift();
    if (buf.length < 3) return null;
    // median of three, stamped with the middle reading's time
    const g = [buf[0][1], buf[1][1], buf[2][1]].sort((x, y) => x - y)[1];
    const cur: [number, number] = [buf[1][0], g];
    const last = prev;
    prev = cur;
    if (!last) return null;
    let out: number | null = null;

    if (t0 == null) {
      if (g < FREE_FALL) {
        t0 = last[1] >= FREE_FALL ? cross(last, cur, FREE_FALL) : cur[0];
        tEnd = null;
        free = all = 1;
        tail = 0;
      }
      return null;
    }
    all++;
    if (g < FREE_FALL) {
      free++;
      tEnd = null; // still (or again) in the air
      tail = 0;
      if (cur[0] - t0 > MAX_MS + 500) t0 = null; // sensor lying on a soft bed, not a jump
      return null;
    }
    tEnd ??= last[1] < FREE_FALL ? cross(last, cur, FREE_FALL) : cur[0];
    tail++;
    const landed = g >= IMPACT || (g >= GROUND && cur[0] - tEnd >= KNOCK_MS) || cur[0] - tEnd >= KNOCK_MS * 2;
    if (!landed) return null;
    const ms = tEnd - t0;
    // mostly weightless the whole way: rules out rough snow, where it dips and spikes in turn
    if (ms >= MIN_MS && ms <= MAX_MS && free / (all - tail) >= 0.75 && tEnd - lastLanding > REFRACTORY_MS) {
      lastLanding = tEnd;
      detect.landedAt = tEnd;
      out = Math.round(ms);
    }
    t0 = tEnd = null;
    return out;
  };
  /** sensor time of the last landing, for lining other sensors up with the flight */
  detect.landedAt = 0;
  return detect;
}

/** Sensor time for a reading: the event's own stamp when it is on the page clock, else now. */
export function motionTime(e: Event): number {
  const now = performance.now();
  return e.timeStamp > 0 && Math.abs(e.timeStamp - now) < 250 ? e.timeStamp : now;
}

/** Listens to the motion sensor; `onSample` sees every reading (for the test screen). */
export function startAirtime(onJump: (ms: number) => void, onSample?: (g: number, falling: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof DeviceMotionEvent === 'undefined') return () => {};
  const detect = jumpDetector();
  const onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) return;
    const g = Math.hypot(a.x, a.y, a.z);
    const ms = detect(g, motionTime(e));
    onSample?.(g, g < FREE_FALL);
    if (ms != null) onJump(ms);
  };
  window.addEventListener('devicemotion', onMotion);
  return () => window.removeEventListener('devicemotion', onMotion);
}

/** Height of a jump from its airtime: up and down take half the time each. */
export const jumpHeight = (ms: number) => (9.81 * (ms / 1000) ** 2) / 8;
