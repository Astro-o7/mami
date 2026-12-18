/** A raw fix as delivered by the device (Web Geolocation or the native background plugin). */
export interface RawFix {
  t: number;
  lat: number;
  lng: number;
  alt: number | null;
  acc: number; // horizontal accuracy, metres (1σ)
  speed: number | null; // Doppler speed, m/s — far more accurate than position deltas
  heading: number | null; // degrees, 0 = north
  /** how far the Doppler speed may be off, m/s (1σ), when the phone says (iOS, Android 8+) */
  sacc?: number | null;
}

/** A filtered, stored point. Short keys keep a full day (~30k points) compact in IndexedDB. */
export interface TrackPoint {
  t: number;
  lat: number;
  lng: number;
  alt: number; // smoothed altitude, m
  v: number; // speed, m/s
  acc: number;
  /** speed from raw positions alone over the last few seconds, m/s: checks the Doppler speed */
  vp?: number;
  /** the phone's own speed accuracy for this fix, m/s (when it reports one) */
  sa?: number;
  lf?: string; // nearest lift within range
  la?: number; // distance along that lift, m
  pi?: string; // nearest piste within range
  pa?: number; // distance along that piste, m
}

export type Activity = 'ski' | 'lift' | 'idle';

export interface Run {
  start: number;
  end: number;
  distance: number;
  drop: number;
  maxSpeed: number;
  /** sa: the phone's speed uncertainty there, m/s (1σ), when it reports one */
  maxAt: { t: number; lat: number; lng: number; sa?: number };
  avgSpeed: number;
  primary?: string; // piste with most points
  pistes: string[]; // pistes covered for ≥ half their length
  bestByPiste: Record<string, number>;
  /** top-to-bottom race time per piste in this run, ms */
  timeByPiste: Record<string, number>;
  i0: number;
  i1: number;
}

export interface LiftRide {
  liftId: string; // 'unknown' when detected by altitude gain only
  start: number;
  end: number;
  distance: number;
  gain: number;
  i0: number;
  i1: number;
  /** time spent at the bottom station before the ride, ms (the queue) */
  wait?: number;
}

export interface Segment {
  kind: Activity;
  i0: number;
  i1: number;
}

export interface DaySummary {
  date: string;
  start: number;
  end: number;
  skiDistance: number;
  liftDistance: number;
  vertical: number;
  maxSpeed: number;
  maxAt?: { t: number; lat: number; lng: number; sa?: number };
  /**
   * The fixes around the top speed, kept as proof: Doppler speed, position-only speed and
   * accuracy. `maxVerified` when the position-only speed backs the Doppler one up.
   */
  maxEvidence?: { t: number; v: number; vp?: number; acc: number }[];
  maxVerified?: boolean;
  /** the longest stretch held at 50 km/h or more in one go, seconds (with the speed backed up) */
  hold50?: number;
  avgSpeed: number;
  skiTime: number;
  liftTime: number;
  runs: Run[];
  lifts: LiftRide[];
  segments: Segment[];
  pisteCounts: Record<string, number>;
  liftCounts: Record<string, number>;
  bestByPiste: Record<string, { speed: number; t: number }>;
  bestTimeByPiste: Record<string, { ms: number; t: number }>;
  firstLift?: number;
  lastRun?: number;
  /** lunch stops at huts */
  huts?: { id: string; start: number; end: number }[];
  simulated?: boolean;
  /** when a simulated day was made (it is dated in the past, but made now) */
  simAt?: number;
}
