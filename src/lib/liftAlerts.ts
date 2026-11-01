// Lift news from the crew: closed, stopped, a long queue. There's no live feed from the lift
// company, so the crew is the feed: anyone can report a lift, and a phone notices by itself
// when it hangs still in a chair or stood long at the bottom. Rare writes, always subscribed,
// so the ping arrives with the app in your pocket too.
import { liftById } from '../data/resort';
import type { LiftState, LiftStatus } from './backend/types';
import { t } from './i18n';
import { ls } from './safeStorage';
import { NO_QUEUE } from './queue';
import { pathLength } from './geo';
import { dateKey, store, toast } from './store';
import type { TrackPoint } from './tracker/types';

export const DEFAULT_LIFT_ALERTS = ['faschingalm', 'wartschenbrunn', 'steinermandl', 'schoberkopfl'];
export const LONG_QUEUE_S = 8 * 60;
const SHORT_QUEUE_S = 3 * 60;
const STUCK_MS = 90_000;

export const watchedLifts = () => store.get().settings.liftAlerts ?? DEFAULT_LIFT_ALERTS;
const liftName = (id: string) => liftById.get(id)?.name ?? id;
const first = (name: string) => name.split(' ')[0];

/** Today's status per lift (older reports don't count). */
export function todayStatus(all: LiftStatus[], date = dateKey()) {
  return new Map(all.filter((s) => s.date === date).map((s) => [s.lift, s]));
}

/** What changed between two snapshots that's worth a ping. Pure, for the tests. */
export function liftNews(prev: Map<string, LiftStatus>, next: Map<string, LiftStatus>, me: string, watched: string[]) {
  const out: { lift: string; title: string; body: string; bad: boolean }[] = [];
  for (const [lift, s] of next) {
    const p = prev.get(lift);
    if (!watched.includes(lift) || s.by === me || (p && p.t >= s.t)) continue;
    const name = liftName(lift);
    if (s.state !== (p?.state ?? 'open')) {
      if (s.state === 'closed') out.push({ lift, title: t(`${name} is closed`, `${name} is dicht`), body: t(`Reported by ${first(s.byName)}`, `Gemeld door ${first(s.byName)}`), bad: true });
      else if (s.state === 'stopped')
        out.push({ lift, title: t(`${name} has stopped`, `${name} staat stil`), body: s.how === 'auto' ? t(`${first(s.byName)} is hanging still in it`, `${first(s.byName)} hangt er stil in`) : t(`Reported by ${first(s.byName)}`, `Gemeld door ${first(s.byName)}`), bad: true });
      else out.push({ lift, title: t(`${name} is running again`, `${name} draait weer`), body: t(`Reported by ${first(s.byName)}`, `Gemeld door ${first(s.byName)}`), bad: false });
    }
    const q = s.queue;
    if (q && q.t !== p?.queue?.t) {
      if (q.s >= LONG_QUEUE_S) out.push({ lift, title: t(`Long queue at the ${name}`, `Lange rij bij de ${name}`), body: t(`${first(s.byName)} waited ${Math.round(q.s / 60)} min`, `${first(s.byName)} stond ${Math.round(q.s / 60)} min te wachten`), bad: true });
      else if (p?.queue && p.queue.s >= LONG_QUEUE_S) out.push({ lift, title: t(`Queue at the ${name} is short again`, `Rij bij de ${name} is weer kort`), body: t(`${first(s.byName)} waited ${Math.max(1, Math.round(q.s / 60))} min`, `${first(s.byName)} stond ${Math.max(1, Math.round(q.s / 60))} min`), bad: false });
    }
  }
  return out;
}

let last: Map<string, LiftStatus> | null = null;

export function onLiftStatus(all: LiftStatus[]) {
  const s = store.get();
  store.set({ liftStatus: all });
  const next = todayStatus(all);
  if (!last) {
    last = next; // the first snapshot is old news
    return;
  }
  for (const n of liftNews(last, next, s.me?.uid ?? '', watchedLifts())) {
    toast('lift', n.title, n.body, 9000, n.bad ? 'bad' : undefined);
    navigator.vibrate?.(n.bad ? [200, 80, 200] : 120);
    if (s.settings.notifications && 'Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      new Notification(n.title, { body: n.body, icon: '/icon-192.png', tag: `lift-${n.lift}` });
    }
  }
  last = next;
}

/** Report a lift by hand. */
export async function reportLift(lift: string, state: LiftState) {
  const { backend } = store.get();
  const prev = todayStatus(store.get().liftStatus).get(lift);
  await backend?.setLiftStatus({ lift, date: dateKey(), state, queue: prev?.queue, how: 'report', t: Date.now() });
  toast('check', t('Thanks, the crew knows', 'Dank je, de crew weet het'), `${liftName(lift)}: ${stateLabel(state)}`);
}

export const stateLabel = (s: LiftState) => ({ open: t('open', 'open'), closed: t('closed', 'dicht'), stopped: t('stopped', 'staat stil') })[s];

// ---- what my own phone notices ----

let stuckSince: { lift: string; t: number } | null = null;
let reportedStuck: string | null = null;

/**
 * Call with each new point, and on a timer with the last point: hanging still mid-lift for
 * 90 s means the lift stopped. On the timer, no new fix for that long counts as still too
 * (the GPS only reports after moving a few metres).
 */
export function watchMyLift(p: TrackPoint, onLift: boolean, now = p.t) {
  const { backend } = store.get();
  if (!backend) return;
  const lift = p.lf && liftById.get(p.lf);
  const mid = lift && p.la != null && p.la > 40 && p.la < pathLength(lift.path) - 40;
  const still = p.v < 0.3 || now - p.t > STUCK_MS;
  if (onLift && lift && mid && still) {
    if (stuckSince?.lift !== lift.id) stuckSince = { lift: lift.id, t: p.v < 0.3 ? p.t : now };
    else if (now - stuckSince.t > STUCK_MS && reportedStuck !== lift.id) {
      reportedStuck = lift.id;
      void backend.setLiftStatus({ lift: lift.id, date: dateKey(), state: 'stopped', how: 'auto', t: now }).catch(() => {});
    }
    return;
  }
  if (now !== p.t) return; // the timer only starts a stop; a fresh point ends it
  stuckSince = null;
  if (reportedStuck && p.v > 1) {
    void backend.setLiftStatus({ lift: reportedStuck, date: dateKey(), state: 'open', how: 'auto', t: p.t }).catch(() => {});
    reportedStuck = null;
  }
}

/** After a new ride: tell the crew about a long queue, or that a long one is short again. */
export function reportMyQueue(lift: string, waitMs: number, at: number) {
  const { backend, liftStatus } = store.get();
  if (!backend || !liftById.has(lift) || NO_QUEUE.has(lift)) return;
  const s = Math.round(waitMs / 1000);
  const prev = todayStatus(liftStatus).get(lift);
  const wasLong = prev?.queue && prev.queue.s >= LONG_QUEUE_S && at - prev.queue.t < 60 * 60_000;
  if (s >= LONG_QUEUE_S || (wasLong && s <= SHORT_QUEUE_S))
    void backend.setLiftStatus({ lift, date: dateKey(), state: prev?.state === 'closed' ? 'open' : (prev?.state ?? 'open'), queue: { s, t: at }, how: 'auto', t: at }).catch(() => {});
}

// ---- last rides ----

/** The area runs 09:00–16:00; a lift can be set differently once someone reads the board. */
export const DEFAULT_LAST_RIDE = '16:00';
export const DEFAULT_LAST_RIDE_WARN = 15;

export const lastRideOf = (lift: string) => store.get().settings.lastRides?.[lift] ?? DEFAULT_LAST_RIDE;

export function lastRideAt(hhmm: string, now = new Date()) {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(now).setHours(h, m, 0, 0);
}

/**
 * The lifts whose last ride is within `warn` minutes, grouped by time, that haven't been
 * warned about today. Pure, for the tests.
 */
export function dueLastRides(lifts: string[], timeOf: (id: string) => string, warn: number, now: Date, warned: (key: string) => boolean) {
  const due = new Map<string, string[]>();
  for (const id of lifts) {
    const hhmm = timeOf(id);
    const mins = (lastRideAt(hhmm, now) - now.getTime()) / 60_000;
    if (mins > 0 && mins <= warn && !warned(`${id}@${hhmm}`)) due.set(hhmm, [...(due.get(hhmm) ?? []), id]);
  }
  return due;
}

/** Called every 30 s while the app runs: one ping per time slot, once a day. */
export function checkLastRides(now = new Date()) {
  const s = store.get();
  const warn = s.settings.lastRideWarn ?? DEFAULT_LAST_RIDE_WARN;
  if (!warn || !s.tracking) return;
  const key = (k: string) => `mami.lastride.${dateKey(now.getTime())}.${k}`;
  const due = dueLastRides(watchedLifts(), lastRideOf, warn, now, (k) => !!ls.get(key(k)));
  for (const [hhmm, ids] of due) {
    ids.forEach((id) => ls.set(key(`${id}@${hhmm}`), '1'));
    const mins = Math.ceil((lastRideAt(hhmm, now) - now.getTime()) / 60_000);
    const names = ids.map(liftName);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t('and', 'en')} ${names[names.length - 1]}` : names[0];
    const title = t(`Last ride at ${hhmm}`, `Laatste rit om ${hhmm}`);
    const body = t(`${list}: in ${mins} min`, `${list}: over ${mins} min`);
    toast('clock', title, body, 12000);
    navigator.vibrate?.([200, 100, 200]);
    if (s.settings.notifications && 'Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible')
      new Notification(title, { body, icon: '/icon-192.png', tag: `lastride-${hhmm}` });
  }
}
