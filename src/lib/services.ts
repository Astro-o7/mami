import { del, get, ls, set } from './safeStorage';
import { t } from './i18n';
import { getBackend } from './backend';
import { haversine } from './geo';
import { liftById, resort } from '../data/resort';
import type { Meetup, MemberStats, Rsvp, SharedTrack, Vote } from './backend/types';
import { startAirtime } from './airtime';
import { bingoLines, bingoTicks } from './fun';
import { ACHIEVEMENTS, progressFor } from './achievements';
import { challengeFor } from './challenges';
import { bumpFlag, dateKey, store, toast } from './store';
import { analyzeDay, currentActivity } from './tracker/analyze';
import { Recorder } from './tracker/recorder';
import { noisyFix, rng, simulateFixes, skier, type SimState } from './tracker/sim';
import { startFixSource, type FixSource } from './tracker/source';
import type { DaySummary, RawFix, TrackPoint } from './tracker/types';

const TRACKING_KEY = 'mami.tracking';
const STOPPED_KEY = 'mami.stoppedOn'; // date the user ended their day by hand
const ptsKey = (d: string) => `pts:${d}`;

let recorder = new Recorder();
let source: FixSource | null = null;
let wakeLock: { release(): Promise<void> } | null = null;
let lastAnalyze = 0;
let lastPublish = 0;
let lastPersist = 0;
let lastActivity = 0;
let standbyBuf: TrackPoint[] = [];
let lastStandbyCheck = 0;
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
    subs.push(backend.onVotes((votes) => store.set({ votes })));
    subs.push(backend.onPhotos((photos) => store.set({ photos })));
    void publishStats();
    // resume tracking after a reload or the OS killing the tab
    if (ls.get(TRACKING_KEY) === '1' && !store.get().tracking) void startTracking();
    else maybeAutoStart();
  });

  setInterval(checkSchedule, 30_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (store.get().tracking && store.get().settings.keepAwake) void requestWakeLock();
    maybeAutoStart();
  });
}

// ---------- tracking ----------

/**
 * Auto mode: during ski hours the app listens to GPS in standby and only starts the day's
 * recording once it sees you ride your first lift. Stopping by hand pauses it for the day.
 */
function maybeAutoStart() {
  const s = store.get();
  if (!s.me || s.tracking || !s.settings.autoTrack || ls.get(STOPPED_KEY) === dateKey()) return;
  const now = new Date();
  const [h, m] = (s.settings.autoStop || '16:15').split(':').map(Number);
  const end = new Date(now);
  end.setHours(h, m, 0, 0);
  if (now.getHours() >= 7 && now < end) void startTracking({ standby: true });
}

export async function startTracking(opts: { demo?: boolean; standby?: boolean } = {}) {
  const s = store.get();
  if (s.tracking) return;
  rollDay();
  recorder = new Recorder();
  standbyBuf = [];
  if (!opts.demo) ls.set(TRACKING_KEY, '1');
  store.set({ tracking: true, demo: !!opts.demo, standby: !!opts.standby && !opts.demo, trackingSince: Date.now(), gpsError: undefined });
  source = opts.demo ? demoSource(onPoint) : await startFixSource(onPoint, (msg) => store.set({ gpsError: msg }));
  if (s.settings.keepAwake) void requestWakeLock();
  syncAirtime();
}

// ---------- airtime ----------

let stopAir: (() => void) | null = null;

/** Listens to the motion sensors while recording, if airtime is switched on. */
export function syncAirtime() {
  const s = store.get();
  const want = s.tracking && !s.demo && s.settings.airtime;
  if (want && !stopAir) stopAir = startAirtime(onJump);
  if (!want && stopAir) {
    stopAir();
    stopAir = null;
  }
}

function onJump(ms: number) {
  const s = store.get();
  // only while actually skiing: a phone dropped in the hut doesn't count
  if (!s.settings.airtime || s.standby || s.activity !== 'ski' || !s.live || s.live.v < 3) return;
  const day = s.air[s.todayKey] ?? [];
  const best = Math.max(0, ...day.map((j) => j.ms));
  store.set({ air: { ...s.air, [s.todayKey]: [...day, { t: Date.now(), ms, lat: s.live.lat, lng: s.live.lng }] } });
  if (ms > best) toast('bolt', t(`Airtime ${(ms / 1000).toFixed(2)} s`, `Airtime ${(ms / 1000).toFixed(2).replace('.', ',')} s`), t('New best jump today!', 'Nieuwe beste sprong vandaag!'), 4000, 'gold');
}

export async function stopTracking(reason?: string, opts: { manual?: boolean } = {}) {
  if (opts.manual) ls.set(STOPPED_KEY, dateKey());
  standbyBuf = [];
  source?.stop();
  source = null;
  ls.remove(TRACKING_KEY);
  await wakeLock?.release().catch(() => {});
  wakeLock = null;
  const wasDemo = store.get().demo;
  store.set({ tracking: false, demo: false, standby: false, trackingSince: undefined, live: undefined, activity: 'idle' });
  syncAirtime();
  await finalizeToday();
  if (!wasDemo) void shareTrack(store.get().todayKey);
  const today = store.get().days[store.get().todayKey];
  if (today?.runs.length && !wasDemo) store.set({ overlay: { kind: 'recap', date: today.date } });
  await store.get().backend?.publishLocation(null);
  if (reason) toast('moon', t('Tracking stopped', 'Meten gestopt'), reason);
}

function onPoint(fix: Parameters<Recorder['push']>[0]) {
  rollDay();
  const p = recorder.push(fix);
  if (!p) return;
  const s = store.get();
  const now = Date.now();
  if (s.standby) {
    onStandbyPoint(p, now);
    return;
  }
  const todayPoints = s.todayPoints;
  todayPoints.push(p); // mutated in place; we publish a new state object below
  const patch: Partial<typeof s> = { live: p, gpsError: undefined, todayPoints };
  if (now - lastActivity > 4000) {
    patch.activity = currentActivity(todayPoints);
    lastActivity = now;
    // boarding a lift: analyse right away so the lift screen shows the run you just finished
    if (patch.activity === 'lift' && s.activity !== 'lift') lastAnalyze = 0;
  }
  store.set(patch);

  if (now - lastAnalyze > (s.demo ? 5000 : 15_000)) {
    lastAnalyze = now;
    const day = analyzeDay(s.todayKey, todayPoints);
    if (s.demo || s.days[s.todayKey]?.simulated) day.simulated = true;
    store.set((st) => ({ days: { ...st.days, [st.todayKey]: day } }));
    checkChallenge(day);
    void checkAchievements();
    void checkBingo();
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

function checkChallenge(day: DaySummary) {
  const c = challengeFor(day.date);
  const key = `mami.challenge.${day.date}`;
  if (day.simulated || ls.get(key) || c.progress(day).p < 1) return;
  ls.set(key, '1');
  bumpFlag('challenges');
  toast('trophy', `${t('Challenge done', 'Uitdaging gehaald')}: ${c.title}`, c.desc, 7000, 'gold');
  navigator.vibrate?.([80, 40, 80, 40, 160]);
  void publishStats();
}

/** Standby: keep the last 20 minutes and start the day once a lift ride shows up in them. */
function onStandbyPoint(p: TrackPoint, now: number) {
  standbyBuf.push(p);
  while (standbyBuf.length && p.t - standbyBuf[0].t > 20 * 60_000) standbyBuf.shift();
  store.set({ live: p, gpsError: undefined });
  if (now - lastStandbyCheck < 10_000) return;
  lastStandbyCheck = now;
  const ride = analyzeDay('', standbyBuf).lifts.find((l) => l.liftId !== 'unknown' || l.gain > 80);
  if (!ride) return;
  const s = store.get();
  s.todayPoints.push(...standbyBuf.slice(Math.max(0, ride.i0 - 5)));
  standbyBuf = [];
  store.set({ standby: false, trackingSince: ride.start, todayPoints: s.todayPoints });
  toast('lift', t('Ski day started', 'Skidag gestart'), t(`First lift: ${liftById.get(ride.liftId)?.name ?? 'a lift'}. Have fun!`, `Eerste lift: ${liftById.get(ride.liftId)?.name ?? 'een lift'}. Veel plezier!`));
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
  const r = rng(seed);
  const huts = resort.pois.filter((p) => p.kind === 'hut');
  const hut = huts[Math.floor(r() * huts.length)];
  for (const [h, m, hours, s] of [[8, 50, 3.2, seed], [13, 5, 2.9, seed + 1]]) {
    d.setHours(h, m, 0, 0);
    if (h === 13 && hut) {
      // 50 minutes at the hut, with GPS wandering a little indoors
      for (let k = 0; k < 300; k++) {
        const tt = d.getTime() - 55 * 60_000 + k * 10_000;
        const p = rec.push({ t: tt, lat: hut.pos[0] + (r() - 0.5) * 0.0002, lng: hut.pos[1] + (r() - 0.5) * 0.0003, alt: null, acc: 12, speed: 0.2, heading: null });
        if (p) pts.push(p);
      }
    }
    for (const f of simulateFixes(s, d.getTime(), hours * 3600, 1.05)) {
      const p = rec.push(f);
      if (p) pts.push(p);
    }
  }
  const day = { ...analyzeDay(key, pts), simulated: true };
  await set(ptsKey(key), pts);
  // a couple of jumps and a lunch order, so every card has something to show
  const jumps = Array.from({ length: 1 + Math.floor(r() * 4) }, () => {
    const p = pts[Math.floor(r() * pts.length)];
    return { t: p.t, ms: Math.round(250 + r() * 550), lat: p.lat, lng: p.lng };
  });
  store.set((st) => ({
    days: { ...st.days, [key]: day },
    air: { ...st.air, [key]: jumps },
    tally: { ...st.tally, [key]: { kaiserschmarrn: 1, gluhwein: Math.floor(r() * 3) } }
  }));
  void shareTrack(key);
  await persist();
  await checkAchievements();
  await publishStats();
  toast('ski', t('Simulated ski day added', 'Gesimuleerde skidag toegevoegd'), `${day.runs.length} ${t('runs', 'afdalingen')} · ${(day.skiDistance / 1000).toFixed(1)} km`);
  return key;
}

/** Removes simulated days (and the achievements only they earned) before the real trip. */
export async function clearSimulated() {
  const s = store.get();
  const days = Object.fromEntries(Object.entries(s.days).filter(([, d]) => !d.simulated));
  for (const k of Object.keys(s.days)) if (!days[k]) await del(ptsKey(k));
  const keep = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => days[k] || k === s.todayKey));
  store.set({ days, unlocked: {}, air: keep(s.air), tally: keep(s.tally) });
  await set('days', days);
  await checkAchievements();
  await publishStats();
  toast('check', t('Simulated days removed', 'Gesimuleerde dagen verwijderd'));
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
    // the demo skier catches some air now and then, so the airtime card can be seen working
    if (st.activity === 'ski' && st.speed > 8 && r() < 0.006) onJump(Math.round(280 + r() * 520));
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
    bestTimeByPiste: {},
    achievements: Object.keys(s.unlocked),
    rides: [],
    huts: {},
    treats: {},
    air: { count: 0, best: 0 },
    bestDay: 0,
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
    for (const [k, v] of Object.entries(d.bestTimeByPiste ?? {})) if (v.ms < (out.bestTimeByPiste![k]?.ms ?? Infinity)) out.bestTimeByPiste![k] = v;
    for (const l of d.lifts) if (l.liftId !== 'unknown') out.rides!.push({ l: l.liftId, s: l.start });
    for (const h of d.huts ?? []) out.huts![h.id] = (out.huts![h.id] ?? 0) + 1;
    out.bestDay = Math.max(out.bestDay!, d.skiDistance);
  }
  for (const day of Object.values(s.tally)) for (const [k, v] of Object.entries(day)) out.treats![k] = (out.treats![k] ?? 0) + v;
  for (const jumps of Object.values(s.air)) for (const j of jumps) (out.air!.count++, (out.air!.best = Math.max(out.air!.best, j.ms)));
  out.bingo = bingoTicks({ life: out, days, flags: s.flags, treats: out.treats!, photos: s.photos.filter((p) => p.by === out.uid).length }, s.bingo);
  const today = s.days[s.todayKey];
  if (today)
    out.today = {
      date: today.date,
      skiDistance: today.skiDistance,
      vertical: today.vertical,
      maxSpeed: today.maxSpeed,
      runs: today.runs.length,
      firstLift: today.firstLift,
      lastRun: today.lastRun,
      liftCounts: today.liftCounts,
      challengeDone: challengeFor(today.date).progress(today).p >= 1,
      avgSpeed: today.avgSpeed,
      lifts: today.lifts.length,
      huts: (today.huts ?? []).map((h) => h.id),
      treats: s.tally[today.date] ?? {},
      air: { count: (s.air[today.date] ?? []).length, best: Math.max(0, ...(s.air[today.date] ?? []).map((j) => j.ms)) }
    };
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
  if (fresh.length <= 2) for (const a of fresh) toast(a.icon, `${t('Achievement unlocked', 'Prestatie behaald')}: ${a.title}`, a.desc, 6000, 'gold');
  else toast('trophy', t(`${fresh.length} achievements unlocked`, `${fresh.length} prestaties behaald`), fresh.map((a) => a.title).join(' · '), 7000, 'gold');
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
    const title = m.kind === 'sos' ? t(`${m.byName} needs help`, `${m.byName} heeft hulp nodig`) : `${m.byName}: ${m.title}`;
    const body = m.kind === 'sos' ? t(`${m.place} — open Mami to see where`, `${m.place} — open Mami om te zien waar`) : `${m.place} ${t('at', 'om')} ${when}`;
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
    if (now >= stopAt && since < stopAt) void stopTracking(t(`Auto-stopped at ${s.settings.autoStop}. Great day on the mountain.`, `Automatisch gestopt om ${s.settings.autoStop}. Mooie dag op de berg.`));
  }
  // 10-minute meetup reminders
  for (const m of s.meetups) {
    const mins = (m.at - Date.now()) / 60_000;
    if (m.rsvp[s.me?.uid ?? ''] === 'yes' && mins > 0 && mins <= 10 && !reminded.has(m.id)) {
      reminded.add(m.id);
      toast('clock', t(`${m.title} in ${Math.ceil(mins)} min`, `${m.title} over ${Math.ceil(mins)} min`), m.place, 9000);
      navigator.vibrate?.([200, 100, 200]);
    }
  }
}

// ---------- crew games ----------

export function addTreat(id: string, delta = 1) {
  const s = store.get();
  const day = { ...(s.tally[s.todayKey] ?? {}) };
  day[id] = Math.max(0, (day[id] ?? 0) + delta);
  store.set({ tally: { ...s.tally, [s.todayKey]: day } });
  void checkBingo();
  void publishStats();
}

export function toggleBingo(i: number) {
  const s = store.get();
  store.set({ bingo: s.bingo.includes(i) ? s.bingo.filter((x) => x !== i) : [...s.bingo, i] });
  void checkBingo();
  void publishStats();
}

/** Toasts the first line and the full card, once each. */
async function checkBingo() {
  const ticks = lifetime().bingo ?? [];
  const lines = bingoLines(ticks);
  for (const [key, hit, title] of [
    ['mami.bingo.line', lines > 0, 'BINGO!'],
    ['mami.bingo.full', ticks.length === 16, t('Full card!', 'Volle kaart!')]
  ] as const) {
    if (!hit || ls.get(key)) continue;
    ls.set(key, '1');
    toast('trophy', title, t('Holiday bingo', 'Vakantiebingo'), 7000, 'gold');
    navigator.vibrate?.([80, 40, 80, 40, 200]);
  }
}

export async function castVote(date: string, picks: Vote['picks']) {
  await store.get().backend!.vote(date, picks);
}

/** Shares a downsampled day track (one point per 10 s) for the crew replay. */
export async function shareTrack(date: string) {
  const { me, backend, settings } = store.get();
  if (!me || !backend || !settings.shareLocation) return;
  const pts = await loadPoints(date);
  if (pts.length < 10) return;
  const flat: number[] = [];
  let last = -Infinity;
  for (const p of pts) {
    if (p.t - last < 10_000) continue;
    last = p.t;
    flat.push(p.t, Math.round(p.lat * 1e5) / 1e5, Math.round(p.lng * 1e5) / 1e5, Math.round(p.v * 10) / 10);
  }
  const tr: SharedTrack = { uid: me.uid, name: me.name, color: me.color, date, flat };
  await backend.publishTrack(tr).catch(() => {});
}
