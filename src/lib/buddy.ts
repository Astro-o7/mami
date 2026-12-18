// "Keep an eye on": parents with kids in the crew (or anyone with a buddy) pick people to watch.
// Mami speaks up when one of them gets far away (more than 800 m, back to normal under 400 m), or
// when their phone has gone quiet for 15 minutes while you're both on the mountain. Once per
// time it happens, not every half minute.
import type { LiveLocation } from './backend/types';
import { haversine } from './geo';

export const FAR_M = 800;
export const NEAR_M = 400;
export const QUIET_MS = 15 * 60_000;

export type BuddyState = 'ok' | 'far' | 'quiet';
export interface BuddyAlert {
  uid: string;
  name: string;
  kind: 'far' | 'quiet';
  dist?: number;
}

export function buddyCheck(prev: Map<string, BuddyState>, watched: string[], locations: LiveLocation[], me: { lat: number; lng: number; t: number } | null, now: number): { next: Map<string, BuddyState>; alerts: BuddyAlert[] } {
  const next = new Map<string, BuddyState>();
  const alerts: BuddyAlert[] = [];
  // only while you yourself are out there with a fresh position
  if (!me || now - me.t > 3 * 60_000) return { next: prev, alerts };
  for (const uid of watched) {
    const l = locations.find((x) => x.uid === uid);
    const was = prev.get(uid) ?? 'ok';
    if (!l) {
      next.set(uid, was);
      continue;
    }
    const dist = haversine(me.lat, me.lng, l.lat, l.lng);
    let state: BuddyState;
    if (now - l.t > QUIET_MS) state = 'quiet';
    else if (dist > FAR_M || (was === 'far' && dist > NEAR_M)) state = 'far';
    else state = 'ok';
    next.set(uid, state);
    if (state !== 'ok' && state !== was) alerts.push({ uid, name: l.name.split(' ')[0], kind: state, dist });
  }
  return { next, alerts };
}
