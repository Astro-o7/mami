import type { Pace } from '../pace';
import type { Activity } from '../tracker/types';

export interface Member {
  uid: string;
  name: string;
  color: string;
  /** only used to switch the speed features off by default for grown-ups */
  birthYear?: number;
  /** can preview the app as a parent sees it; set by hand on the member document */
  admin?: boolean;
  /** profile picture: a small square JPEG as a data URL (~10 kB) */
  photo?: string;
}

export interface MemberStats {
  uid: string;
  name: string;
  color: string;
  /** the profile picture travels with the stats, so everyone's faces show without extra reads */
  photo?: string;
  days: number;
  skiDistance: number;
  liftDistance: number;
  vertical: number;
  maxSpeed: number;
  maxAt?: { t: number; lat: number; lng: number };
  /** the top speed was checked against the raw positions (see sustainedSpeed) */
  maxVerified?: boolean;
  runs: number;
  skiTime: number;
  pisteCounts: Record<string, number>;
  liftCounts: Record<string, number>;
  bestByPiste: Record<string, { speed: number; t: number }>;
  bestTimeByPiste?: Record<string, { ms: number; t: number }>;
  achievements: string[];
  /** every lift ride of the trip, for spotting lift buddies */
  rides?: { l: string; s: number }[];
  /** hut visits (auto-detected lunch stops) per hut */
  huts?: Record<string, number>;
  /** jumps measured by the motion sensors: count and longest airtime in ms */
  air?: { count: number; best: number };
  /** carve score (0–100) of the best day, from the turn analysis in the phone apps */
  /** route times this person measured: pace per piste, ride and queue per lift (medians) */
  pace?: Pace;
  carve?: number;
  /** most kilometres skied in a single day */
  bestDay?: number;
  /** the longest single run, metres */
  longestRun?: number;
  /** most vertical metres in one day */
  bestVertDay?: number;
  today?: {
    date: string;
    skiDistance: number;
    vertical: number;
    maxSpeed: number;
    runs: number;
    firstLift?: number;
    lastRun?: number;
    liftCounts?: Record<string, number>;
    challengeDone?: boolean;
    avgSpeed?: number;
    maxVerified?: boolean;
    longestRun?: number;
    lifts?: number;
    huts?: string[];
    /** today's carve score (0–100), from the turn analysis */
    carve?: number;
    air?: { count: number; best: number };
    /** recent lift queues: lift, boarding time, seconds waited */
    waits?: { l: string; t: number; s: number }[];
  };
  updatedAt: number;
  /** what the app runs on (android-app, iphone-home, …) and its build: for the crew-check */
  dev?: string;
  ver?: string;
}

export interface LiveLocation {
  uid: string;
  name: string;
  color: string;
  lat: number;
  lng: number;
  speed: number;
  activity: Activity;
  t: number;
  /** the queue at your last lift (rides along with the position, so it costs no extra writes) */
  wait?: { l: string; t: number; s: number };
}

export type Rsvp = 'yes' | 'late' | 'no';

export interface Meetup {
  id: string;
  kind: 'meetup' | 'sos';
  by: string;
  byName: string;
  title: string;
  place: string;
  lat: number;
  lng: number;
  at: number;
  note?: string;
  createdAt: number;
  rsvp: Record<string, Rsvp>;
  /** set by the push function once the group was notified */
  notified?: boolean;
}

/** 'clip' picks a clip (its photo id), the rest pick a person */
export type VoteCat = 'crash' | 'style' | 'mvp' | 'clip';

/** One person's evening vote for a day. */
export interface Vote {
  date: string;
  voter: string;
  picks: Partial<Record<VoteCat, string>>;
}

export interface Photo {
  id: string;
  by: string;
  byName: string;
  color: string;
  t: number;
  lat?: number;
  lng?: number;
  caption?: string;
  /** small JPEG as a data URL (~50 kB), so no separate file storage is needed */
  data: string;
  /** a short video: this photo is its poster, the video itself sits in clips/{id}, loaded on tap */
  clip?: { id: string; ms: number };
}

/** The video of a clip (≤ 5 s, ~360p, no sound), inline like the walkie-talkie audio. */
export interface Clip {
  id: string;
  by: string;
  t: number;
  ms: number;
  /** data:video/webm or data:video/mp4 */
  data: string;
}

/** A walkie-talkie message: up to 15 s of 8 kHz WAV, inline. */
export interface VoiceMsg {
  id: string;
  by: string;
  byName: string;
  color: string;
  t: number;
  ms: number;
  /** data:audio/wav;base64,… */
  data: string;
}

/** A day's track shared for the crew replay, downsampled to one point per ~10 s. */
export interface SharedTrack {
  uid: string;
  name: string;
  color: string;
  date: string;
  /** flat [t, lat, lng, speed, …] — Firestore can't store nested arrays */
  flat: number[];
}

export type Unsub = () => void;

export type KickerSize = 'S' | 'M' | 'L';

/** One jump in the fun park, measured by the phone (see lib/park.ts). */
export interface ParkJump {
  id: string;
  by: string;
  byName: string;
  color: string;
  t: number;
  date: string;
  /** time in the air, ms */
  airMs: number;
  /** speed at take-off, m/s (GPS) */
  v: number;
  /** how far the body turned in the air, degrees (gyroscope) */
  deg: number;
  /** the Speeltuin kicker it was on, or '-' for a jump found anywhere on the mountain */
  kicker: KickerSize | '-';
  lat?: number;
  lng?: number;
}

export type LiftState = 'open' | 'closed' | 'stopped';

/** How a piste is today, from someone who just skied it. */
export type SnowState = 'great' | 'icy' | 'slushy' | 'moguls' | 'busy';
export interface SnowReport {
  piste: string;
  date: string;
  state: SnowState;
  by: string;
  byName: string;
  t: number;
}

/** What the crew knows about a lift today: reported by hand or noticed by a phone in it. */
export interface LiftStatus {
  lift: string;
  date: string;
  state: LiftState;
  /** a long (or short again) queue someone just stood in, seconds */
  queue?: { s: number; t: number };
  by: string;
  byName: string;
  /** 'auto' when a phone noticed it (stuck in the chair, long wait) */
  how: 'report' | 'auto';
  t: number;
}

export interface Backend {
  mode: 'demo' | 'firebase';
  onAuth(cb: (m: Member | null) => void): Unsub;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, name: string, code: string, birthYear?: number): Promise<void>;
  /** emails a link to choose a new password (says nothing about whether the address has an account) */
  resetPassword(email: string): Promise<void>;
  signOut(): Promise<void>;
  updateProfile(p: Partial<Pick<Member, 'name' | 'color' | 'birthYear' | 'photo'>>): Promise<void>;

  publishLocation(loc: LiveLocation | null): Promise<void>;
  onLocations(cb: (l: LiveLocation[]) => void): Unsub;

  publishStats(s: MemberStats): Promise<void>;
  onStats(cb: (s: MemberStats[]) => void): Unsub;

  createMeetup(m: Omit<Meetup, 'id' | 'createdAt' | 'rsvp' | 'by' | 'byName'>): Promise<void>;
  rsvp(id: string, r: Rsvp): Promise<void>;
  deleteMeetup(id: string): Promise<void>;
  onMeetups(cb: (m: Meetup[]) => void): Unsub;

  vote(date: string, picks: Vote['picks']): Promise<void>;
  onVotes(cb: (v: Vote[]) => void): Unsub;

  addPhoto(p: Omit<Photo, 'id' | 'by' | 'byName' | 'color'>): Promise<void>;
  /** deletes its clip too, when it has one */
  deletePhoto(id: string): Promise<void>;
  /** posts a clip: the video in clips/, its poster on the photo wall */
  addClip(video: { ms: number; data: string }, poster: Omit<Photo, 'id' | 'by' | 'byName' | 'color' | 'clip'>): Promise<void>;
  /** a clip's video, fetched once when someone taps it */
  getClip(id: string): Promise<string | null>;
  onPhotos(cb: (p: Photo[]) => void): Unsub;

  addVoice(v: Omit<VoiceMsg, 'id' | 'by' | 'byName' | 'color'>): Promise<void>;
  /** messages sent since a moment (the last few hours), newest first */
  onVoice(since: number, cb: (v: VoiceMsg[]) => void): Unsub;
  /** removes your own message for everyone */
  deleteVoice(id: string): Promise<void>;

  setLiftStatus(st: Omit<LiftStatus, 'by' | 'byName'>): Promise<void>;
  onLiftStatus(cb: (s: LiftStatus[]) => void): Unsub;

  /** the latest word on a piste (one per piste, today's counts) */
  setSnow(r: Omit<SnowReport, 'by' | 'byName'>): Promise<void>;
  onSnow(cb: (r: SnowReport[]) => void): Unsub;

  addJump(j: Omit<ParkJump, 'id' | 'by' | 'byName' | 'color'>): Promise<void>;
  onJumps(date: string, cb: (j: ParkJump[]) => void): Unsub;

  publishTrack(tr: SharedTrack): Promise<void>;
  getTracks(date: string): Promise<SharedTrack[]>;
  /** removes your own shared track of a day */
  deleteTrack(date: string): Promise<void>;

  /**
   * Removes everything you put into the group (position, stats, tracks, jumps, photos, votes,
   * your meetups, your profile) and signs you out. Lift reports stay: they are about the lift.
   */
  deleteMyData(): Promise<void>;

  /** Registers this device for background push. Returns false when unsupported. */
  enablePush(): Promise<boolean>;
}

/** The demo group code. The real code is never in the app: it lives in Firestore at config/group and the security rules check it. */
export const GROUP_CODE = 'SNOWHAPPY';

export const AVATAR_COLORS = ['#7CC4FF', '#FF8FA3', '#FFC857', '#7EE0B5', '#B79CFF', '#FF9F68', '#5ED3F3', '#F78FD8', '#A3E635', '#FDA4AF'];
