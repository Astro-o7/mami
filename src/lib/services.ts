import { del, get, ls, set } from './safeStorage';
import { getBackend } from './backend';
import { haversine } from './geo';
import type { Meetup, MemberStats, Rsvp } from './backend/types';
import { ACHIEVEMENTS, progressFor } from './achievements';
import { bumpFlag, dateKey, store, toast } from './store';
import { analyzeDay, currentActivity } from './tracker/analyze';
import { Recorder } from './tracker/recorder';
import { noisyFix, rng, simulateFixes, skier, type SimState } from './tracker/sim';
import { startFixSource, type FixSource } from './tracker/source';
import type { DaySummary, RawFix, TrackPoint } from './tracker/types';

const TRACKING_KEY = 'mami.tracking';
const ptsKey = (d: string) => `pts:${d}`;

let recorder = new Recorder();
let source: FixSource | null = null;
let wakeLock: { release(): Promise<void> } | null = null;
let lastAnalyze = 0;
let lastPublish = 0;
let lastPersist = 0;
let lastActivity = 0;
let lastShared: { lat: number; lng: number; activity: string } | null = null;

// ---------- boot ----------

export async function boot() {
  const backend = await getBackend();
  store.set({ backend });

  const days = (await get<Record<string, DaySummary>>('days')) ?? {};
  const todayKey = dateKey();
  const todayPoints = (await get<TrackPoint[]>(ptsKey(todayKey))) ?? [];
  store.set({ days, todayKey, todayPoints });

  let subs: (() => void)[] = [];
  backend.onAuth((me) => {
    store.set({ me, authChecked: true });
    subs.forEach((u) => u());
    subs = [];
    if (!me) return;
    subs.push(backend.onLocations((locations) => store.set({ locations })));
    subs.push(backend.onStats((stats) => store.set({ stats })));
    subs.push(backend.onMeetups(onMeetups));
    void publishStats();
    // resume tracking after a reload or the OS killing the tab
    if (ls.get(TRACKING_KEY) === '1' && !store.get().tracking) void startTracking();
  });

  setInterval(checkSchedule, 30_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && store.get().tracking && store.get().settings.keepAwake) void requestWakeLock();
  });
}

// ---------- tracking ----------

export async function startTracking(opts: { demo?: boolean } = {}) {
  const s = store.get();
  if (s.tracking) return;
  rollDay();
  recorder = new Recorder();
  if (!opts.demo) ls.set(TRACKING_KEY, '1');
  store.set({ tracking: true, demo: !!opts.demo, trackingSince: Date.now(), gpsError: undefined });
  source = opts.demo ? demoSource(onPoint) : await startFixSource(onPoint, (msg) => store.set({ gpsError: msg }));
  if (s.settings.keepAwake) void requestWakeLock();
}

export async function stopTracking(reason?: string) {
  source?.stop();
  source = null;
  ls.remove(TRACKING_KEY);
  await wakeLock?.release().catch(() => {});
  wakeLock = null;
  store.set({ tracking: false, demo: false, trackingSince: undefined, live: undefined, activity: 'idle' });
  await finalizeToday();
  await store.get().backend?.publishLocation(null);
  if (reason) toast('moon', 'Tracking stopped', reason);
}

function onPoint(fix: Parameters<Recorder['push']>[0]) {
  rollDay();
  const p = recorder.push(fix);
  if (!p) return;
  const s = store.get();
  const todayPoints = s.todayPoints;
  todayPoints.push(p); // mutated in place; we publish a new state object below
  const now = Date.now();
  const patch: Partial<typeof s> = { live: p, gpsError: undefined, todayPoints };
  if (now - lastActivity > 4000) {
    patch.activity = currentActivity(todayPoints);
    lastActivity = now;
  }
  store.set(patch);

  if (now - lastAnalyze > (s.demo ? 5000 : 15_000)) {
    lastAnalyze = now;
    const day = analyzeDay(s.todayKey, todayPoints);
    if (s.demo || s.days[s.todayKey]?.simulated) day.simulated = true;
    store.set((st) => ({ days: { ...st.days, [st.todayKey]: day } }));
    void checkAchievements();
  }
  if (now - lastPersist > 20_000) {
    lastPersist = now;
    void persist();
  }
  // Share position when it meaningfully changed (≥25 m or new activity, at most every 10 s) or every
  // minute regardless — keeps 50 phones at roughly 80k writes a day instead of 200k+.
  const { me, backend, settings, activity } = store.get();
  const moved = lastShared ? haversine(lastShared.lat, lastShared.lng, p.lat, p.lng) : Infinity;
  if ((now - lastPublish > 10_000 && (moved > 25 || activity !== lastShared?.activity)) || now - lastPublish > 60_000) {
    lastPublish = now;
    if (me && backend && settings.shareLocation) {
      lastShared = { lat: p.lat, lng: p.lng, activity };
      void backend.publishLocation({ uid: me.uid, name: me.name, color: me.color, lat: p.lat, lng: p.lng, speed: p.v, activity, t: now }).catch(() => {});
    }
  }
  if (now - lastStatsPublish > 5 * 60_000) void publishStats();
}

/** Date changed while the app was open: close yesterday out. */
function rollDay() {
  const k = dateKey();
  const s = store.get();
  if (k === s.todayKey) return;
  void finalizeToday();
  store.set({ todayKey: k, todayPoints: [] });
  recorder.reset();
}

async function persist() {
  const s = store.get();
  await set(ptsKey(s.todayKey), s.todayPoints);
  await set('days', s.days);
}

async function finalizeToday() {
  const s = store.get();
  if (s.todayPoints.length) {
    const day = analyzeDay(s.todayKey, s.todayPoints);
    if (s.days[s.todayKey]?.simulated) day.simulated = true;
    store.set((st) => ({ days: { ...st.days, [s.todayKey]: day } }));
  }
  await persist();
  await checkAchievements();
  await publishStats();
}

export async function loadPoints(date: string): Promise<TrackPoint[]> {
  const s = store.get();
  if (date === s.todayKey) return s.todayPoints;
  return (await get<TrackPoint[]>(ptsKey(date))) ?? [];
}

/** Fills a day with a realistic simulated session so every screen can be explored at home. */
export async function simulateDay() {
  const s = store.get();
  // simulated days go before today so they never mix with a real recording
  let d = new Date(Date.now() - 86_400_000);
  while (s.days[dateKey(d.getTime())]?.runs.length) d = new Date(d.getTime() - 86_400_000);
  const key = dateKey(d.getTime());
  const rec = new Recorder();
  const pts: TrackPoint[] = [];
  const seed = Math.floor(Math.random() * 1e6);
  // morning session, lunch at the hut, afternoon session
  for (const [h, m, hours, s] of [[8, 50, 3.2, seed], [13, 5, 2.9, seed + 1]]) {
    d.setHours(h, m, 0, 0);
    for (const f of simulateFixes(s, d.getTime(), hours * 3600, 1.05)) {
      const p = rec.push(f);
      if (p) pts.push(p);
    }
  }
  const day = { ...analyzeDay(key, pts), simulated: true };
  await set(ptsKey(key), pts);
  store.set((st) => ({ days: { ...st.days, [key]: day } }));
  await persist();
  await checkAchievements();
  await publishStats();
  toast('ski', 'Simulated ski day added', `${day.runs.length} runs · ${(day.skiDistance / 1000).toFixed(1)} km`);
  return key;
}

/** Removes simulated days (and the achievements only they earned) before the real trip. */
export async function clearSimulated() {
  const s = store.get();
  const days = Object.fromEntries(Object.entries(s.days).filter(([, d]) => !d.simulated));
  for (const k of Object.keys(s.days)) if (!days[k]) await del(ptsKey(k));
  store.set({ days, unlocked: {} });
  await set('days', days);
  await checkAchievements();
  await publishStats();
  toast('check', 'Simulated days removed');
}

/** A simulated skier in real time — lets you watch the speedometer work without GPS or snow. */
function demoSource(onFix: (f: RawFix) => void): FixSource {
  const g = skier(Math.floor(Math.random() * 1e6), 1.1);
  const r = rng(Date.now() % 100_000);
  const id = setInterval(() => {
    let st = g.next().value as SimState;
    // skip the lift queue so there's always something to watch
    for (let i = 0; st.activity === 'idle' && i < 400; i++) st = g.next().value as SimState;
    onFix(noisyFix(st, Date.now(), r));
  }, 1000);
  return { stop: () => clearInterval(id) };
}

async function requestWakeLock() {
  try {
    const nav = navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    wakeLock = (await nav.wakeLock?.request('screen')) ?? null;
  } catch {
    wakeLock = null;
  }
}

// ---------- stats & achievements ----------

export function lifetime(): MemberStats {
  const s = store.get();
  const days = Object.values(s.days).filter((d) => d.runs.length || d.lifts.length);
  const me = s.me!;
  const out: MemberStats = {
    uid: me?.uid ?? 'me',
    name: me?.name ?? 'Me',
    color: me?.color ?? '#7CC4FF',
    days: days.length,
    skiDistance: 0,
    liftDistance: 0,
    vertical: 0,
    maxSpeed: 0,
    runs: 0,
    skiTime: 0,
    pisteCounts: {},
    liftCounts: {},
    bestByPiste: {},
    achievements: Object.keys(s.unlocked),
    updatedAt: Date.now()
  };
  for (const d of days) {
    out.skiDistance += d.skiDistance;
    out.liftDistance += d.liftDistance;
    out.vertical += d.vertical;
    out.runs += d.runs.length;
    out.skiTime += d.skiTime;
    if (d.maxSpeed > out.maxSpeed) {
      out.maxSpeed = d.maxSpeed;
      out.maxAt = d.maxAt;
    }
    for (const [k, v] of Object.entries(d.pisteCounts)) out.pisteCounts[k] = (out.pisteCounts[k] ?? 0) + v;
    for (const [k, v] of Object.entries(d.liftCounts)) out.liftCounts[k] = (out.liftCounts[k] ?? 0) + v;
    for (const [k, v] of Object.entries(d.bestByPiste)) if (v.speed > (out.bestByPiste[k]?.speed ?? 0)) out.bestByPiste[k] = v;
  }
  const today = s.days[s.todayKey];
  if (today) out.today = { date: today.date, skiDistance: today.skiDistance, vertical: today.vertical, maxSpeed: today.maxSpeed, runs: today.runs.length };
  return out;
}

export function achievementProgress() {
  const s = store.get();
  return progressFor(lifetime(), Object.values(s.days), s.flags);
}

async function checkAchievements() {
  const prog = achievementProgress();
  const s = store.get();
  const fresh = ACHIEVEMENTS.filter((a) => prog[a.id] >= 1 && !s.unlocked[a.id]);
  if (!fresh.length) return;
  const unlocked = { ...s.unlocked };
  for (const a of fresh) unlocked[a.id] = Date.now();
  if (fresh.length <= 2) for (const a of fresh) toast(a.icon, `Achievement unlocked: ${a.title}`, a.desc, 6000, 'gold');
  else toast('trophy', `${fresh.length} achievements unlocked`, fresh.map((a) => a.title).join(' · '), 7000, 'gold');
  store.set({ unlocked });
  navigator.vibrate?.([60, 40, 60]);
}

let lastStatsPublish = 0;
export async function publishStats() {
  const { me, backend } = store.get();
  if (!me || !backend) return;
  lastStatsPublish = Date.now();
  await backend.publishStats(lifetime()).catch(() => {});
}

// ---------- meetups ----------

let seenMeetups: Set<string> | null = null;
const reminded = new Set<string>();

function onMeetups(meetups: Meetup[]) {
  const { me, settings } = store.get();
  store.set({ meetups });
  if (!seenMeetups) {
    seenMeetups = new Set(meetups.map((m) => m.id));
    return;
  }
  for (const m of meetups) {
    if (seenMeetups.has(m.id)) continue;
    seenMeetups.add(m.id);
    if (m.by === me?.uid) continue;
    const when = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const title = m.kind === 'sos' ? `${m.byName} needs help` : `${m.byName}: ${m.title}`;
    const body = m.kind === 'sos' ? `${m.place} — open Mami to see where` : `${m.place} at ${when}`;
    toast(m.kind === 'sos' ? 'alert' : 'pin', title, body, 9000, m.kind === 'sos' ? 'bad' : undefined);
    navigator.vibrate?.(m.kind === 'sos' ? [300, 100, 300, 100, 300] : [120, 60, 120]);
    if (settings.notifications && 'Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      new Notification(title, { body, icon: '/icon-192.png', tag: m.id });
    }
  }
}

export async function createMeetup(m: Parameters<NonNullable<ReturnType<typeof store.get>['backend']>['createMeetup']>[0]) {
  await store.get().backend!.createMeetup(m);
  if (m.kind === 'meetup') bumpFlag('hosted');
  await checkAchievements();
}

export async function rsvp(id: string, r: Rsvp) {
  const s = store.get();
  const prev = s.meetups.find((m) => m.id === id)?.rsvp[s.me?.uid ?? ''];
  await s.backend!.rsvp(id, r);
  if (r === 'yes' && prev !== 'yes') bumpFlag('rsvp');
  await checkAchievements();
}

function checkSchedule() {
  const s = store.get();
  const now = new Date();
  // auto stop in the evening
  if (s.tracking && s.settings.autoStop) {
    const [h, m] = s.settings.autoStop.split(':').map(Number);
    const since = s.trackingSince ? new Date(s.trackingSince) : now;
    const stopAt = new Date(now);
    stopAt.setHours(h, m, 0, 0);
    if (now >= stopAt && since < stopAt) void stopTracking(`Auto-stopped at ${s.settings.autoStop}. Great day on the mountain.`);
  }
  // 10-minute meetup reminders
  for (const m of s.meetups) {
    const mins = (m.at - Date.now()) / 60_000;
    if (m.rsvp[s.me?.uid ?? ''] === 'yes' && mins > 0 && mins <= 10 && !reminded.has(m.id)) {
      reminded.add(m.id);
      toast('clock', `${m.title} in ${Math.ceil(mins)} min`, m.place, 9000);
      navigator.vibrate?.([200, 100, 200]);
    }
  }
}
