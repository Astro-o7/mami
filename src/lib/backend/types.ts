import type { Activity } from '../tracker/types';

export interface Member {
  uid: string;
  name: string;
  color: string;
}

export interface MemberStats {
  uid: string;
  name: string;
  color: string;
  days: number;
  skiDistance: number;
  liftDistance: number;
  vertical: number;
  maxSpeed: number;
  maxAt?: { t: number; lat: number; lng: number };
  runs: number;
  skiTime: number;
  pisteCounts: Record<string, number>;
  liftCounts: Record<string, number>;
  bestByPiste: Record<string, { speed: number; t: number }>;
  bestTimeByPiste?: Record<string, { ms: number; t: number }>;
  achievements: string[];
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
  };
  updatedAt: number;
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
}

export type Unsub = () => void;

export interface Backend {
  mode: 'demo' | 'firebase';
  onAuth(cb: (m: Member | null) => void): Unsub;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, name: string, code: string): Promise<void>;
  signOut(): Promise<void>;
  updateProfile(p: Partial<Pick<Member, 'name' | 'color'>>): Promise<void>;

  publishLocation(loc: LiveLocation | null): Promise<void>;
  onLocations(cb: (l: LiveLocation[]) => void): Unsub;

  publishStats(s: MemberStats): Promise<void>;
  onStats(cb: (s: MemberStats[]) => void): Unsub;

  createMeetup(m: Omit<Meetup, 'id' | 'createdAt' | 'rsvp' | 'by' | 'byName'>): Promise<void>;
  rsvp(id: string, r: Rsvp): Promise<void>;
  deleteMeetup(id: string): Promise<void>;
  onMeetups(cb: (m: Meetup[]) => void): Unsub;

  /** Registers this device for background push. Returns false when unsupported. */
  enablePush(): Promise<boolean>;
}

export const GROUP_CODE = (import.meta.env.VITE_GROUP_CODE as string | undefined) || 'SNOWHAPPY';

export const AVATAR_COLORS = ['#7CC4FF', '#FF8FA3', '#FFC857', '#7EE0B5', '#B79CFF', '#FF9F68', '#5ED3F3', '#F78FD8', '#A3E635', '#FDA4AF'];
