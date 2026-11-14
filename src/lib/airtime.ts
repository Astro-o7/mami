// Jump detection from the motion sensors. In free fall the accelerometer reads close to zero;
// the landing is a hard spike. What makes it dependable in a jacket pocket:
//  - a median of three readings, so one stray sample neither starts nor ends a jump;
//  - two thresholds (in below 4.5, out above 6.5 m/s²): a phone that swings in a pocket reads
//    0.5–3 m/s² in the air, and a reading hovering around one threshold would chop the jump up;
//  - the flight must read weightless on average (3.8 m/s² at most), which rules out the
//    unweighting in a turn or on a bumpy road, where it only dips towards 5;
//  - a short knock in mid-air (the phone tapping your hip) doesn't end the flight;
//  - take-off and landing are timed between two readings, not on one, so the airtime is good
//    to about one reading (17 ms at 60 Hz), and a slow sensor gets some slack on short jumps.

export const FREE_FALL = 4.5; // m/s²: in the air below this
const GROUND = 6.5; // m/s²: clearly carried again above this
const IMPACT = 13; // m/s²: a landing
const KNOCK_MS = 70; // a blip above FREE_FALL shorter than this is still the same flight
const UNSURE_MS = 220; // above FREE_FALL but below GROUND for this long: it has landed
const MAX_MEAN = 3.8; // m/s²: the average reading of a real flight, noise and swing included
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
  let tEnd: number | null = null; // where the reading first came back above FREE_FALL
  // the readings of the flight (for its average), and those since it last came back above FREE_FALL
  let sum = 0;
  let cnt = 0;
  let pSum = 0;
  let pCnt = 0;
  let dt = 17; // typical time between readings, ms (a slow sensor can't time a short flight as tightly)
  let lastRaw = 0;
  let impact: number | null = null; // where a reading stepped up to an impact, since the last reading in the air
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

  /** Ends the flight at `end`; the airtime in ms when it was a real jump. */
  const finish = (median: number): number | null => {
    const end = impact != null && impact >= median - 1 && impact - median <= 120 ? impact : median;
    impact = null;
    const ms = end - (t0 as number);
    const mean = sum / cnt;
    t0 = tEnd = null;
    // weightless on average the whole way: rules out rough snow and unweighting in a turn
    if (ms >= Math.max(MIN_MS - dt / 2, 120) && ms <= MAX_MS && mean <= MAX_MEAN && end - lastLanding > REFRACTORY_MS) {
      lastLanding = end;
      detect.landedAt = end;
      return Math.round(ms);
    }
    return null;
  };

  const detect = (gRaw: number, now: number): number | null => {
    buf.push([now, gRaw]);
    if (buf.length > 3) buf.shift();
    if (lastRaw && now > lastRaw) dt = Math.min(100, dt * 0.9 + (now - lastRaw) * 0.1);
    lastRaw = now;
    // A landing is a reading far above anything in the air. The median needs a second
    // high reading to agree, which at a slow sensor rate eats a reading off the flight: so note
    // where the step was, and time the landing there if the flight really ends with it.
    if (t0 != null && impact == null && gRaw >= GROUND && buf.length >= 2 && buf[buf.length - 2][1] < GROUND) impact = (buf[buf.length - 2][0] + now) / 2;
    if (buf.length < 3) return null;
    // median of three, stamped with the middle reading's time
    const g = [buf[0][1], buf[1][1], buf[2][1]].sort((x, y) => x - y)[1];
    const cur: [number, number] = [buf[1][0], g];
    const last = prev;
    prev = cur;
    if (!last) return null;

    if (t0 == null) {
      if (g < FREE_FALL) {
        t0 = last[1] >= FREE_FALL ? cross(last, cur, FREE_FALL) : cur[0];
        tEnd = null;
        sum = g;
        cnt = 1;
        pSum = pCnt = 0;
        impact = null;
      }
      return null;
    }
    if (g < FREE_FALL) {
      // (again) in the air: the readings in between were noise in the flight, not a landing
      sum += pSum + g;
      cnt += pCnt + 1;
      pSum = pCnt = 0;
      tEnd = null;
      impact = null; // that was a knock in the air, not the landing
      if (cur[0] - t0 > MAX_MS + 500) t0 = null; // sensor lying on a soft bed, not a jump
      return null;
    }
    tEnd ??= last[1] < FREE_FALL ? cross(last, cur, FREE_FALL) : cur[0];
    pSum += g;
    pCnt++;
    // landed: a hard hit; carried again (above GROUND) for a moment; or hovering above FREE_FALL for too long
    const landed = g >= IMPACT || (g >= GROUND && cur[0] - tEnd >= KNOCK_MS) || cur[0] - tEnd >= UNSURE_MS;
    if (!landed) return null;
    return finish(tEnd);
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
