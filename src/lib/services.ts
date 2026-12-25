import { del, get, ls, set } from './safeStorage';
import { t, locale, kmh } from './i18n';
import { getBackend } from './backend';
import { fmtKm, fmtRace, haversine } from './geo';
import { askNotifications, batteryNow, hasNativePower, showNotification, drainBattery, drainFixes, drainJumps, drainTurns, speak, startTurns, stopTurns, hideOngoing, onStopTap, showOngoing, startJumps, stopJumps, watchBattery } from './power';
import { addBatterySamples, clearBatteryLog } from './batteryLog';
import { nearPark } from './park';
import { judgeJump, jumpEstimate, type DayJump } from './jumps';
import { COUNTDOWN_MS, judgeFall, type Impact } from './fall';
import { play } from './voice';
import { snapPoint } from './snap';
import { buddyCheck, type BuddyState } from './buddy';
import { runTalk } from './coach';
import { SEG, isSprint, sprintName } from './segments';
import { judgeTurn, turnStats, type DayTurn, type Turn } from './turns';
import { AT_SPOT_M, etaMinutes } from './meetup';
import { checkLastRides, onLiftStatus, reportMyQueue, watchMyLift } from './liftAlerts';
import { liftById, pisteById, pisteLabel, resort } from '../data/resort';
import { duelNews, duelsFor, MAX_DUELS_A_DAY, type Duel } from './duels';
import type { Meetup, MemberStats, Rsvp, SharedTrack, Vote, VoiceMsg } from './backend/types';
import { achievementsFor, progressFor } from './achievements';
import { challengeFor } from './challenges';
import { saverDayEnd, saverDayStart } from './saver';
import { achievementsFrom, airFrom, daysFrom, setAchievementsFrom } from './achieveFrom';
import { bumpFlag, dateKey, extraOn, ownSpeedOn, speedOn, store, toast, undoable } from './store';
import { analyzeDay, currentActivity } from './tracker/analyze';
import { Recorder, setTerrain } from './tracker/recorder';
import { haptic } from './haptics';
import { crewTopNews, speedRecordNews } from './speedRecord';
import { crownNews } from './crowns';
import { crewPace, learnPace } from './pace';
import { setRoutePace } from './route';
import { heightAt, loadDem } from './dem';
import { noisyFix, rng, simulateFixes, skier, type SimState } from './tracker/sim';
import { startFixSource, STILL_DISTANCE, type FixSource, type GpsMode } from './tracker/source';
import type { Activity, DaySummary, RawFix, TrackPoint } from './tracker/types';
import { catchUpLocTest, setLocTestHooks, stopLocTest, thisDevice } from './testmode';
import { FAR_KM, kmFromResort, markFar, nearResort } from './geofence';

const TRACKING_KEY = 'mami.tracking';
const STOPPED_KEY = 'mami.stoppedOn'; // date the user ended their day by hand
const ptsKey = (d: string) => `pts:${d}`; // before chunking: one array per day

// ---- battery budget ----
// The phone spends the day in a pocket, so everything is paced for "hidden" and runs faster
// only while someone looks at the screen. The numbers are checked by battery.test.ts.
const ANALYZE_MS = { visible: 15_000, hidden: 120_000 };
const PERSIST_MS = { visible: 30_000, hidden: 60_000 };
const UI_MS = 10_000; // how often a hidden app pushes the live position into the UI state
const SHARE_MIN_MS = 20_000; // live position: at most this often while moving…
const SHARE_MOVE_M = 40; // …and only after moving this far (or changing activity)
const SHARE_MAX_MS = 120_000; // heartbeat while standing still
const STATS_MS = 15 * 60_000;
const STILL_AFTER_MS = 5 * 60_000; // standing within STILL_RADIUS this long → GPS still mode
const STILL_RADIUS = 30;

/** Nobody is looking: the page is in the background, or the screen is black in pocket mode. */
const isHidden = () => (typeof document !== 'undefined' && document.visibilityState === 'hidden') || !!store.get().pocket || !!store.get().pocketTest;
/** Starts or stops the crew's live data to match what's on screen (set up in boot). */
let rewatch = () => {};
/** Call after pocket mode changes: the crew's live data stops or starts with the screen. */
export const screenChanged = () => rewatch();

let recorder = new Recorder();
// the terrain under the pistes turns GPS speed (over the map) into speed along the snow
if (typeof document !== 'undefined' && typeof Image !== 'undefined')
  void loadDem().then((d) => d && setTerrain((lat, lng) => (lat < d.s || lat > d.n || lng < d.w || lng > d.e ? null : heightAt(d, lat, lng))));
let source: FixSource | null = null;
let wakeLock: { release(): Promise<void> } | null = null;
let lastAnalyze = 0;
let lastPublish = 0;
let lastPersist = 0;
let lastActivity = 0;
let standbyBuf: TrackPoint[] = [];
let lastStandbyCheck = 0;
let lastShared: { lat: number; lng: number; activity: string } | null = null;
let lastUi = 0;
let daysDirty = false;
// Fixes arrive live while the web view runs, and from the native journal when it slept
let lastFixT = 0;
let draining = false;
let held: RawFix[] = [];
let replaying = false;
let catchAgain = false;
let lastOngoing = 0;
// GPS still mode: where we stopped, and recent fixes to decide we've stopped
let gpsMode: GpsMode = 'active';
let anchor: { lat: number; lng: number; t: number } | null = null;
let recent: { t: number; lat: number; lng: number }[] = [];

// ---------- boot ----------

export async function boot() {
  const backend = await getBackend();
  store.set({ backend });

  const days = (await get<Record<string, DaySummary>>('days')) ?? {};
  const todayKey = dateKey();
  const todayPoints = await readPoints(todayKey);
  store.set({ days, todayKey, todayPoints, turns: (await get<Record<string, DayTurn[]>>('turns')) ?? {} });

  let subs: (() => void)[] = [];
  // Everyone's positions, stats, votes and photos stream in all day. Nobody sees them with the
  // phone in a pocket, and every update wakes the radio, so only listen while the app is open.
  // Meetups stay subscribed: they're what pings you.
  let screenSubs: (() => void)[] = [];
  const watchScreen = () => {
    const me = store.get().me;
    const want = !!me && !isHidden();
    if (want && !screenSubs.length) {
      screenSubs = [
        backend.onLocations((locations) => store.set({ locations })),
        backend.onStats(onCrewStats),
        backend.onVotes((votes) => store.set({ votes })),
        backend.onPhotos((photos) => store.set({ photos })),
        backend.onSnow((snow) => store.set({ snow }))
      ];
    } else if (!want && screenSubs.length) {
      screenSubs.forEach((u) => u());
      screenSubs = [];
    }
  };
  rewatch = watchScreen;
  backend.onAuth((me) => {
    store.set({ me, authChecked: true });
    subs.forEach((u) => u());
    subs = [];
    screenSubs.forEach((u) => u());
    screenSubs = [];
    if (!me) return;
    subs.push(backend.onMeetups(onMeetups));
    subs.push(backend.onLiftStatus(onLiftStatus));
    seenVoice = null;
    subs.push(backend.onVoice(Date.now() - VOICE_KEEP, onVoice));
    watchScreen();
    void publishStats();
    // the website's push address can change: hand the current one in again (no question asked)
    if (!hasNativePower() && store.get().settings.notifications && typeof Notification !== 'undefined' && Notification.permission === 'granted') void backend.enablePush().catch(() => {});
    // resume tracking after a reload or the OS killing the app, the way it was
    const resume = resumeMode();
    if (resume && !store.get().tracking) void startTracking({ standby: resume === 'standby', resume: true });
    else {
      // not recording: a dot left behind when the phone died mid-day shouldn't linger on the crew's map
      if (!store.get().tracking) void backend.publishLocation(null).catch(() => {});
      maybeAutoStart();
    }
  });

  setInterval(checkSchedule, 30_000);
  // the native side journals every fix, even when this page was frozen; take them in now and then
  // (and when the notification's Stop is pressed)
  setInterval(() => void catchUp(), 45_000);
  setInterval(() => (checkFalls(), void coachRun(), buddyRun()), 30_000);
  onStopTap(() => void catchUp());
  document.addEventListener('visibilitychange', () => {
    watchScreen();
    if (document.visibilityState !== 'visible') return;
    // the screen lock was let go when the page went away: take it again
    if (store.get().pocket || store.get().pocketTest || (store.get().tracking && store.get().settings.keepAwake)) void requestWakeLock();
    void catchUp();
    void catchUpLocTest();
    // catch the screen up on what happened in the pocket
    const s = store.get();
    if (s.tracking && s.todayPoints.length) {
      lastAnalyze = 0;
      store.set({ live: shown(s.todayPoints[s.todayPoints.length - 1], s.activity), todayPoints: s.todayPoints });
    }
    maybeAutoStart();
  });
}

// ---------- tracking ----------

/**
 * Auto mode: during ski hours the app listens to GPS in standby and only starts the day's
 * recording once it sees you ride your first lift. Stopping by hand pauses it for the day.
 */
setLocTestHooks({ stopStandby: () => stopTracking(), after: () => maybeAutoStart() });

function maybeAutoStart() {
  const s = store.get();
  // not during a location test at home (it would take the GPS); auto mode comes back after it
  if (!s.me || s.tracking || s.locTest || !s.settings.autoTrack || ls.get(STOPPED_KEY) === dateKey()) return;
  const now = new Date();
  const [h, m] = (s.settings.autoStop || '16:15').split(':').map(Number);
  const end = new Date(now);
  end.setHours(h, m, 0, 0);
  if (now.getHours() < 7 || now >= end) return;
  // only near the mountain (30 km): at home or on the way there the GPS stays off
  void nearResort().then((near) => {
    const s2 = store.get();
    if (near === true && !s2.tracking && !s2.locTest) void startTracking({ standby: true });
  });
}

/**
 * What to pick up after the app was closed mid-recording: the same mode, but only on the same
 * day and before the day's stop time. A phone that died at three and is opened at seven, or the
 * next morning, starts fresh instead of recording a night.
 */
export function resumeMode(now = new Date()): 'record' | 'standby' | null {
  const k = ls.get(TRACKING_KEY);
  if (!k) return null;
  // 'mode:day:started'; older versions wrote 'mode:day' or just '1'
  const [mode, day, startedText] = k.includes(':') ? k.split(':') : ['record', dateKey(now.getTime())];
  const started = Number(startedText) || 0;
  const stop = store.get().settings.autoStop;
  const end = new Date(now);
  if (stop) {
    const [h, m] = stop.split(':').map(Number);
    end.setHours(h, m, 0, 0);
  }
  // past the stop time ends a day that began before it; a recording started later by hand (an
  // evening run) goes on after a restart, as the auto-stop itself leaves it alone
  if (day !== dateKey(now.getTime()) || (stop && now >= end && started < end.getTime())) {
    ls.remove(TRACKING_KEY);
    return null;
  }
  return mode === 'standby' ? 'standby' : 'record';
}

let stopBatteryWatch: (() => void) | null = null;
/** The battery level now, kept with the day (state 0 = on battery, 2 = measuring stopped). */
async function sampleBattery(state: 0 | 2) {
  const b = await batteryNow();
  if (b) addBatterySamples([[Date.now(), b.level, state === 2 ? 2 : b.charging ? 1 : 0]]);
}

export async function startTracking(opts: { demo?: boolean; standby?: boolean; resume?: boolean } = {}) {
  if (store.get().locTest) await stopLocTest(); // the test and a ski day can't share the GPS
  const s = store.get();
  if (s.tracking) return;
  rollDay();
  const resuming = !!opts.resume && !!ls.get(TRACKING_KEY); // the app was restarted during a recording
  recorder = new Recorder();
  standbyBuf = [];
  gpsMode = 'active';
  anchor = null;
  recent = [];
  lastFixT = resuming ? (s.todayPoints[s.todayPoints.length - 1]?.t ?? 0) : 0;
  onPark = false;
  leftParkAt = 0;
  if (!opts.demo && !resuming) ls.set(TRACKING_KEY, `${opts.standby ? 'standby' : 'record'}:${dateKey()}:${Date.now()}`);
  store.set({ gpsStill: false, tracking: true, demo: !!opts.demo, standby: !!opts.standby && !opts.demo, trackingSince: Date.now(), gpsError: undefined });
  source = opts.demo ? demoSource(onPoint) : await startFixSource(feed, (msg) => store.set({ gpsError: msg }));
  if (!opts.resume && !opts.standby) haptic('tick');
  if (s.settings.keepAwake) void requestWakeLock();
  void syncJumps();
  if (!opts.demo) void sampleBattery(0);
  if (!opts.demo && !hasNativePower()) stopBatteryWatch = watchBattery((b) => addBatterySamples([[Date.now(), b.level, b.charging ? 1 : 0]]));
  if (!opts.demo && !opts.standby) void saverDayStart(dateKey());
  if (!opts.demo && hasNativePower()) {
    void askNotifications().then(() => refreshOngoing(true));
    setTimeout(() => refreshOngoing(true), 2000); // after the location service has posted its own
    // an old journal: replay what the app missed while it was closed, or throw it away on a fresh start
    if (resuming) void catchUp();
    else void drainFixes();
  }
}

// ---------- fixes from the phone ----------

/** A live fix from the GPS. Held back while the journal is being read, so the order stays right. */
function feed(fix: RawFix) {
  if (draining) return void held.push(fix);
  if (fix.t <= lastFixT) return;
  lastFixT = fix.t;
  onPoint(fix);
}

/**
 * Takes in what the native side journaled while this page slept (screen off, phone in a pocket),
 * in order and with the original times, so a ride has no hole in it. Also where the Stop button
 * of the notification arrives.
 */
export async function catchUp() {
  const s0 = store.get();
  if (!hasNativePower() || !s0.tracking || s0.demo) return;
  if (draining) {
    catchAgain = true; // a Stop press can land while a read is under way: read again when it is done
    return;
  }
  draining = true;
  let n = 0;
  let stopAt = 0;
  let drained = 0;
  try {
    const r = await drainFixes();
    stopAt = r.stopAt;
    drained = r.fixes.length;
    const today = store.get().todayKey;
    const fixes = r.fixes.filter((f) => f.t > lastFixT && dateKey(f.t) === today).sort((a, b) => a.t - b.t);
    replaying = fixes.length > 20; // a long catch-up skips the screen work until it is done
    for (const f of fixes) {
      lastFixT = f.t;
      onPoint(f);
      n++;
    }
  } finally {
    replaying = false;
    draining = false;
  }
  for (const f of held.splice(0)) feed(f);
  if (catchAgain) {
    catchAgain = false;
    void catchUp();
  }
  const s = store.get();
  if (n > 20 && s.tracking && s.todayPoints.length) {
    const day = analyzeDay(s.todayKey, s.todayPoints);
    daysDirty = true;
    store.set((st) => ({ days: { ...st.days, [st.todayKey]: day }, live: s.todayPoints[s.todayPoints.length - 1], todayPoints: s.todayPoints }));
    void checkAchievements();
    void persist(false);
    refreshOngoing(true);
  } else if (drained && s.tracking) {
    // reading the journal empties it: save at once, or a kill before the next save (iOS ends
    // apps in the background) would lose what was read. Saving only adds the newest chunk.
    void persist(false);
  }
  await ingestJumps();
  await ingestTurns();
  addBatterySamples(await drainBattery());
  // Stop pressed in the notification, after this recording began
  if (stopAt && stopAt >= (s.trackingSince ?? 0) - 1000 && s.tracking) {
    await stopTracking(t('Stopped from the notification.', 'Gestopt via de melding.'), { manual: true });
  }
}

// ---------- jumps through the day ----------

let jumpsOn = false;
/** On the Speeltuin right now: switched on at the first fix there, off after 90 s away from it. */
let onPark = false;
let leftParkAt = 0;
const PARK_LEAVE_MS = 90_000;
function watchPark(p: RawFix) {
  // the raw fix: the recorded track runs a few seconds behind and thins out while you stand
  // (waiting at the kicker); a very rough fix says nothing either way
  if (p.acc > 30) return;
  const here = nearPark(p.lat, p.lng);
  if (here) leftParkAt = 0;
  else if (onPark && !leftParkAt) leftParkAt = p.t;
  const next = here || (onPark && p.t - leftParkAt < PARK_LEAVE_MS);
  if (next === onPark) return;
  onPark = next;
  store.set({ onPark: next });
  void syncJumps();
  if (next) remindKicker();
}

/** What to measure on the real kicker, so the 3D arcs use its shape instead of a typical one. */
export const KICKER_TODO = () =>
  t(
    'Lip height above the table (m), lip angle and landing angle (lay the phone on the snow, Measure app → Level), table length and landing length (count steps, about 0.8 m each). Send the numbers to the organiser.',
    'Hoogte van de rand boven de tafel (m), hoek van de rand en van de landing (telefoon plat op de sneeuw, app Meten → Waterpas), lengte van de tafel en van de landing (passen tellen, ongeveer 0,8 m per pas). Stuur de getallen naar de organisator.'
  );

/** Once a day, on arriving at the Speeltuin, for whoever switched the reminder on. */
function remindKicker() {
  const s = store.get();
  const key = 'mami.kickerReminded';
  if (!s.settings.kickerReminder || !speedOn(s) || ls.get(key) === dateKey()) return;
  ls.set(key, dateKey());
  const title = t('At the Speeltuin: measure the kicker', 'In de Speeltuin: meet de schans op');
  toast('park', title, KICKER_TODO(), 20_000);
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') void showNotification({ id: key, title, body: KICKER_TODO() });
}
/**
 * The background jump detector runs on the Speeltuin only (the jumps that count are made there),
 * while a day is recorded, in the phone apps, for people with the sporty bits on who didn't
 * switch it off. The rest of the day the motion sensor is off.
 */
async function syncJumps(want?: boolean) {
  void syncTurns(want === false ? false : undefined);
  const s = store.get();
  // paused while the GPS rests (5 min standing still): a jump then has no GPS speed and wouldn't count anyway
  const on = want ?? (s.tracking && !s.standby && !s.demo && onPark && hasNativePower() && ownSpeedOn() && s.settings.jumps !== false && gpsMode !== 'still');
  if (on === jumpsOn) return;
  jumpsOn = on;
  if (on) store.set({ jumpsLive: await startJumps() });
  else {
    await stopJumps();
    store.set({ jumpsLive: false });
  }
}

/**
 * The turn detector runs all day while you ski (phone apps, recording, not in standby or the
 * demo, not while the GPS rests). Turns on the lift or in the queue are dropped by ingestTurns.
 */
let turnsOn = false;
async function syncTurns(want?: boolean) {
  const s = store.get();
  const on = want ?? (s.tracking && !s.standby && !s.demo && hasNativePower() && s.settings.turns !== false && gpsMode !== 'still');
  if (on === turnsOn) return;
  turnsOn = on;
  if (on) await startTurns();
  else await stopTurns();
}

/** Keeps turns that the GPS backs (skiing speed, not a lift), per day; the last 30 days. */
export async function ingestTurns(found?: Turn[], o?: { flush?: boolean }) {
  const r = found ? { turns: found, impacts: [] } : await drainTurns(o);
  if (r.impacts.length && store.get().settings.fallDetection !== false) knocks.push(...r.impacts);
  checkFalls();
  const list = r.turns;
  if (!list.length) return;
  const s = store.get();
  const add: Record<string, DayTurn[]> = {};
  for (const x of list) {
    const d = judgeTurn(x, s.todayPoints, s.days[s.todayKey]);
    if (d) (add[dateKey(d.t)] ??= []).push(d);
  }
  if (!Object.keys(add).length) return;
  store.set((st) => {
    const all = { ...st.turns };
    for (const [k, v] of Object.entries(add)) {
      const have = all[k] ?? [];
      all[k] = [...have, ...v.filter((x) => !have.some((h) => h.t === x.t))].sort((a, b) => a.t - b.t);
    }
    for (const k of Object.keys(all).sort().slice(0, -30)) delete all[k];
    return { turns: all };
  });
  void set('turns', store.get().turns);
}

// ---- fall detection: a hard knock while skiing, then staying down ----

let knocks: Impact[] = [];
let fallTimer: ReturnType<typeof setTimeout> | undefined;

/** Looks at the knocks still waiting: a fall starts the countdown, the rest are dropped. */
export function checkFalls(now = Date.now()) {
  const s = store.get();
  if (!knocks.length || !s.tracking || s.demo) return void (knocks = []);
  const lifts = s.days[s.todayKey]?.lifts ?? [];
  const keep: Impact[] = [];
  for (const x of knocks) {
    const v = judgeFall(x, s.todayPoints, lifts, now);
    if (v === 'wait') keep.push(x);
    else if (v === 'fall' && !s.fall && now - x.t < 5 * 60_000) startFallAlarm(x, now);
  }
  knocks = keep;
}

function startFallAlarm(x: Impact, now: number) {
  store.set({ fall: { t: x.t, until: now + COUNTDOWN_MS } });
  haptic('alarm');
  void showNotification({ id: 'fall', title: t('Did you fall?', 'Ben je gevallen?'), body: t('Open Mami and tap “I’m OK”, or your crew gets an SOS with your location in 60 s.', 'Open Mami en tik op “Ik ben oké”, anders krijgt je crew over 60 s een SOS met je locatie.') });
  void speak(t('Did you fall? Tap I am OK, or your crew gets an alert in one minute.', 'Ben je gevallen? Tik op ik ben oké, anders waarschuw ik over een minuut je crew.'), store.get().settings.lang ?? 'nl');
  clearTimeout(fallTimer);
  fallTimer = setTimeout(() => void fallSos(), COUNTDOWN_MS);
}

/** "I'm OK": the countdown stops. */
export function cancelFall() {
  clearTimeout(fallTimer);
  store.set({ fall: undefined });
}

/** The countdown ran out (or "Send help now"): the crew gets an SOS where you are. */
export async function fallSos() {
  clearTimeout(fallTimer);
  const s = store.get();
  if (!s.fall) return;
  store.set({ fall: undefined });
  const p = s.live ?? s.todayPoints[s.todayPoints.length - 1];
  if (!p || !s.backend) return;
  await createMeetup({ kind: 'sos', title: t('Maybe fell', 'Mogelijk gevallen'), place: t('Fall detected', 'Val gedetecteerd'), lat: p.lat, lng: p.lng, at: Date.now() });
  toast('alert', t('Crew alerted', 'Crew gewaarschuwd'), t('They see where you are on the map.', 'Ze zien op de kaart waar je bent.'), 9000, 'bad');
}

/** The run the voice coach last talked about (its start), so each run is spoken once. */
let coached = Number(ls.get('mami.coached') ?? 0) || 0;

let buddies = new Map<string, BuddyState>();
/** Someone you keep an eye on got far away or went quiet: say so once. */
export function buddyRun(now = Date.now()) {
  const { live, locations, settings } = store.get();
  const watched = extraOn(store.get(), 'watch') ? (settings.watch ?? []) : [];
  // the crew's positions only stream while Mami is on screen (that saves battery and data), so
  // judging from old positions in the background would cry wolf
  if (!watched.length || (typeof document !== 'undefined' && document.visibilityState !== 'visible')) return;
  const r = buddyCheck(buddies, watched, locations, live ?? null, now);
  buddies = r.next;
  for (const a of r.alerts) {
    const title = a.kind === 'far' ? t(`${a.name} is far away`, `${a.name} is ver weg`) : t(`No news from ${a.name}`, `Niets van ${a.name} gehoord`);
    const body = a.kind === 'far' ? t(`${fmtKm(a.dist ?? 0)} km from you. See where on the map.`, `${fmtKm(a.dist ?? 0)} km van je af. Kijk op de kaart waar.`) : t('Their phone hasn’t sent a position for 15 minutes.', 'Hun telefoon heeft al 15 minuten geen positie gestuurd.');
    haptic('heads');
    toast('users', title, body, 10000, 'bad');
  }
}

/**
 * The voice coach: once a run is over (the next lift ride has been found), a few spoken words
 * about it. Only when switched on, while recording a real day, and not about old runs.
 */
export async function coachRun(now = Date.now()) {
  const s = store.get();
  if (!s.settings.voiceCoach || !s.tracking || s.standby || s.demo) return;
  const day = s.days[s.todayKey];
  if (!day) return;
  const run = [...day.runs].reverse().find((r) => day.lifts.some((l) => l.start >= r.end - 2000));
  if (!run || run.start <= coached) return;
  coached = run.start;
  ls.set('mami.coached', String(coached));
  if (now - run.end > 10 * 60_000) return; // long ago (a restart, a catch-up): not worth saying now
  const fast = speedOn(s);
  const turns = (s.turns[s.todayKey] ?? []).filter((x) => x.t > run.start && x.t <= run.end + 1000);
  const hit = fast ? Object.entries(run.timeByPiste ?? {}).filter(([k]) => isSprint(k)).sort((a, b) => a[1] - b[1])[0] : undefined;
  const others = s.stats.filter((x) => x.uid !== s.me?.uid);
  const piste = hit && pisteById.get(hit[0].slice(SEG.length));
  const sprint = hit && piste
    ? { name: sprintName(piste.nick ?? piste.name), ms: hit[1], rank: others.filter((x) => (x.bestTimeByPiste?.[hit[0]]?.ms ?? Infinity) < hit[1]).length + 1, of: others.filter((x) => x.bestTimeByPiste?.[hit[0]]).length + 1 }
    : undefined;
  await speak(runTalk({ turns, maxSpeed: fast ? run.maxSpeed : undefined, sprint }), s.settings.lang ?? 'nl');
}

/** After the setting changes: start or stop the detector to match. */
export const refreshJumps = () => syncJumps();

/**
 * Takes in what the background detector found: each jump is checked against the GPS track
 * (were you skiing?), kept with your days, and shared with the crew.
 */
export async function ingestJumps(found?: { t: number; airMs: number }[], o?: { flush?: boolean }) {
  const list = found ?? (await drainJumps(o));
  if (!list.length) return;
  const s = store.get();
  for (const j of list) {
    const v = judgeJump(j, s.todayPoints, s.days[s.todayKey]);
    if (v.ok) await recordJump(v.jump);
  }
}

/** Keeps a jump (from the background detector or the Speeltuin tracker) and shares it. */
export async function recordJump(j: DayJump, opts: { share?: boolean } = {}) {
  const s = store.get();
  const date = dateKey(j.t);
  const before = Math.max(0, ...Object.values(s.air).flat().map((x) => x.ms));
  const day = s.air[date] ?? [];
  if (day.some((x) => Math.abs(x.t - j.t) < 500)) return; // already have it
  store.set((st) => ({ air: { ...st.air, [date]: [...(st.air[date] ?? []), j].sort((a, b) => a.t - b.t) } }));
  if (opts.share !== false && j.src === 'auto' && s.me && s.backend)
    void s.backend.addJump({ t: j.t, date, airMs: j.ms, v: j.v ?? 0, deg: 0, kicker: '-', ...(j.lat != null ? { lat: j.lat, lng: j.lng } : {}) }).catch(() => {});
  if (!isHidden() && speedOn()) {
    const est = jumpEstimate(j.ms, j.v);
    const pb = before > 0 && j.ms > before;
    toast(pb ? 'trophy' : 'sparkle', pb ? t('Personal best jump', 'Persoonlijk record sprong') : t('Jump', 'Sprong'), `${(j.ms / 1000).toLocaleString(locale(), { maximumFractionDigits: 2, minimumFractionDigits: 2 })} s ${t('in the air', 'in de lucht')}${est.distance ? ` · ≈ ${Math.round(est.distance)} m` : ''}`, 5000, pb ? 'gold' : undefined);
  }
  if (speedOn()) haptic(!isHidden() && before > 0 && j.ms > before ? 'record' : 'tick');
  await checkAchievements();
}

/** The ongoing notification: what the day looks like so far. Not more than every 30 s. */
let lastOngoingKey = '';
/** The recording notification (exported for the tests). */
export function refreshOngoing(force = false) {
  const s = store.get();
  if (!hasNativePower() || !s.tracking || s.demo) return;
  const now = Date.now();
  if (!force && now - lastOngoing < 30_000) return;
  const day = s.days[s.todayKey];
  const text = s.standby
    ? t('Waiting for your first lift', 'Wacht op je eerste lift')
    : [
        `${day?.runs.length ?? 0} ${t('runs', 'afdalingen')}`,
        `${fmtKm(day?.skiDistance ?? 0)} km`,
        speedOn(s) && day?.maxSpeed ? `${t('top', 'top')} ${Math.round(day.maxSpeed * 3.6)} ${kmh()}` : ''
      ]
        .filter(Boolean)
        .join(' · ');
  const o = {
    title: s.standby ? t('Mami is ready', 'Mami staat klaar') : t('Recording your ski day', 'Je skidag wordt opgenomen'),
    text,
    stop: s.standby ? t('Not today', 'Vandaag niet') : t('End day', 'Stop'),
    since: s.trackingSince ?? now
  };
  // rebuilding an unchanged notification still makes the phone redraw it: only when it changed
  // (forced after the location service has put up its own)
  const key = JSON.stringify(o);
  if (!force && key === lastOngoingKey) return;
  lastOngoing = now;
  lastOngoingKey = key;
  void showOngoing(o);
}

export async function stopTracking(reason?: string, opts: { manual?: boolean } = {}) {
  if (opts.manual) ls.set(STOPPED_KEY, dateKey());
  standbyBuf = [];
  source?.stop();
  source = null;
  ls.remove(TRACKING_KEY);
  void hideOngoing();
  await ingestJumps(undefined, { flush: true }); // the last ones (also those still in the sensor's batch), before it stops
  await ingestTurns(undefined, { flush: true });
  void syncJumps(false);
  await wakeLock?.release().catch(() => {});
  wakeLock = null;
  onPark = false;
  store.set({ onPark: false });
  const wasDemo = store.get().demo;
  if (!wasDemo) void saverDayEnd(!store.get().standby); // only after a day that really recorded
  stopBatteryWatch?.();
  stopBatteryWatch = null;
  if (!wasDemo) {
    addBatterySamples(await drainBattery());
    await sampleBattery(2); // measuring stopped: the time until the next start doesn't count
  }
  store.set({ tracking: false, demo: false, standby: false, trackingSince: undefined, live: undefined, activity: 'idle' });
  await finalizeToday();
  if (!wasDemo) void shareTrack(store.get().todayKey);
  const today = store.get().days[store.get().todayKey];
  if (today?.runs.length && !wasDemo) store.set({ overlay: { kind: 'recap', date: today.date } });
  await store.get().backend?.publishLocation(null);
  if (reason) toast('moon', t('Tracking stopped', 'Meten gestopt'), reason);
}

let parkMode = false;
/** The park tracker needs a fresh speed at every take-off, so no still mode while it runs. */
export function keepGpsActive(on: boolean) {
  parkMode = on;
  if (on && source && gpsMode === 'still') {
    gpsMode = 'active';
    source.setMode('active');
    store.set({ gpsStill: false });
    void syncJumps();
    anchor = null;
    recent = [];
  }
}

/** Standing still for a while (breakfast, lunch, a long chat) puts the GPS in still mode. */
function trackStillness(fix: RawFix) {
  if (!source || store.get().demo || parkMode) return;
  if (gpsMode === 'still') {
    if (anchor && haversine(anchor.lat, anchor.lng, fix.lat, fix.lng) > STILL_DISTANCE) {
      gpsMode = 'active';
      source.setMode('active');
      store.set({ gpsStill: false });
      void syncJumps();
      setTimeout(() => refreshOngoing(true), 2000);
      // close the stop with a point at the spot, so a lunch counts for its whole length
      const back = recorder.push({ t: fix.t - 1000, lat: anchor.lat, lng: anchor.lng, alt: null, acc: 10, speed: 0, heading: null });
      if (back) keepPoint(back);
      anchor = null;
      recent = [];
    }
    return;
  }
  if (fix.acc > 40) return;
  recent.push({ t: fix.t, lat: fix.lat, lng: fix.lng });
  while (recent.length && fix.t - recent[0].t > STILL_AFTER_MS) recent.shift();
  if (recent.length < 30 || fix.t - recent[0].t < STILL_AFTER_MS - 5000) return;
  const lat = recent.reduce((a, q) => a + q.lat, 0) / recent.length;
  const lng = recent.reduce((a, q) => a + q.lng, 0) / recent.length;
  if (recent.every((q) => haversine(lat, lng, q.lat, q.lng) < STILL_RADIUS)) {
    gpsMode = 'still';
    anchor = { lat, lng, t: fix.t };
    source.setMode('still');
    store.set({ gpsStill: true });
    void syncJumps();
    setTimeout(() => refreshOngoing(true), 2000);
  }
}

/** Adds a recorded point to today's track (or to the standby buffer before the first lift). */
function keepPoint(p: TrackPoint): boolean {
  const s = store.get();
  if (s.standby) {
    onStandbyPoint(p, Date.now());
    return false;
  }
  s.todayPoints.push(p); // mutated in place; a new state object is published below
  return true;
}

/** The point as the map shows it (and the crew sees it): on the lift line or pulled onto the piste. */
const shown = (p: TrackPoint, activity: Activity): TrackPoint => ({ ...p, ...snapPoint(p, activity) });

function onPoint(fix: RawFix) {
  rollDay();
  trackStillness(fix);
  watchPark(fix);
  const p = recorder.push(fix);
  if (!p || !keepPoint(p)) return;
  const s = store.get();
  const now = Date.now();
  const hidden = isHidden() || replaying;
  const todayPoints = s.todayPoints;
  const patch: Partial<typeof s> = {};
  if (now - lastActivity > 4000) {
    const activity = currentActivity(todayPoints);
    lastActivity = now;
    // boarding a lift: analyse right away so the lift screen shows the run you just finished
    if (activity === 'lift' && s.activity !== 'lift') lastAnalyze = 0;
    if (activity !== s.activity) patch.activity = activity;
  }
  if (!s.demo) watchMyLift(p, (patch.activity ?? s.activity) === 'lift');
  // in a pocket nobody watches the speedometer: refresh the UI state now and then only
  if (!hidden || now - lastUi > UI_MS || patch.activity) {
    lastUi = now;
    Object.assign(patch, { live: shown(p, patch.activity ?? s.activity), gpsError: undefined, todayPoints });
  }
  if (Object.keys(patch).length) store.set(patch);

  if (now - lastAnalyze > (s.demo ? 5000 : hidden ? ANALYZE_MS.hidden : ANALYZE_MS.visible)) {
    lastAnalyze = now;
    const day = analyzeDay(s.todayKey, todayPoints);
    if (s.demo || s.days[s.todayKey]?.simulated) day.simulated = true;
    daysDirty = true;
    store.set((st) => ({ days: { ...st.days, [st.todayKey]: day } }));
    checkChallenge(day);
    if (s.activity !== 'ski' && !s.demo) checkSpeedRecord(day);
    if (s.activity !== 'ski') updateRoutePace();
    // a ride that just started: a long queue (or a short one after a long one) is news
    const newest = day.lifts[day.lifts.length - 1];
    if (newest && newest.start !== lastRideStart && !s.demo) {
      if (lastRideStart && newest.wait != null) reportMyQueue(newest.liftId, newest.wait, newest.start);
      lastRideStart = newest.start;
    }
    void checkAchievements();
    refreshOngoing();
  }
  if (now - lastPersist > (hidden ? PERSIST_MS.hidden : PERSIST_MS.visible)) {
    lastPersist = now;
    void persist(false);
  }
  // Share position after moving 40 m or changing activity (at most every 20 s), and every two
  // minutes regardless: about 1,500 writes a day per phone instead of 4,000+.
  const { me, backend, settings } = store.get();
  const activity = patch.activity ?? s.activity;
  const moved = lastShared ? haversine(lastShared.lat, lastShared.lng, p.lat, p.lng) : Infinity;
  if (!replaying && ((now - lastPublish > SHARE_MIN_MS && (moved > SHARE_MOVE_M || activity !== lastShared?.activity)) || now - lastPublish > SHARE_MAX_MS)) {
    lastPublish = now;
    if (me && backend && settings.shareLocation) {
      const at = shown(p, activity);
      lastShared = { lat: at.lat, lng: at.lng, activity };
      const ride = [...(s.days[s.todayKey]?.lifts ?? [])].reverse().find((l) => l.wait != null);
      const wait = ride && now - ride.start < 40 * 60_000 ? { l: ride.liftId, t: ride.start, s: Math.round(ride.wait! / 1000) } : undefined;
      void backend.publishLocation({ uid: me.uid, name: me.name, color: me.color, lat: at.lat, lng: at.lng, speed: p.v, activity, t: now, wait }).catch(() => {});
    }
  }
  if (now - lastStatsPublish > STATS_MS) void publishStats();
}

function checkChallenge(day: DaySummary) {
  const c = challengeFor(day.date);
  const key = `mami.challenge.${day.date}`;
  if (day.simulated || ls.get(key) || c.progress(day).p < 1) return;
  ls.set(key, '1');
  bumpFlag('challenges');
  toast('trophy', `${t('Challenge done', 'Uitdaging gehaald')}: ${c.title}`, c.desc, 7000, 'gold');
  haptic('record');
  void publishStats();
}

/** Standby: keep the last 20 minutes and start the day once a lift ride shows up in them. */
function onStandbyPoint(p: TrackPoint, now: number) {
  // a vague fix (a train, a car park under a roof) is good enough for a speed, not to decide you rode a lift
  if (p.acc > 40) return;
  // drove away from the mountain (or auto mode started on an old position): go back to sleep, and
  // the 10-minute check starts it again when you're back within 30 km
  if (kmFromResort(p.lat, p.lng) > FAR_KM) {
    markFar();
    void stopTracking();
    return;
  }
  standbyBuf.push(p);
  while (standbyBuf.length && p.t - standbyBuf[0].t > 20 * 60_000) standbyBuf.shift();
  if (!isHidden() || now - lastUi > UI_MS) {
    lastUi = now;
    store.set({ live: p, gpsError: undefined });
  }
  if (now - lastStandbyCheck < 10_000) return;
  lastStandbyCheck = now;
  const ride = analyzeDay('', standbyBuf).lifts.find((l) => l.liftId !== 'unknown' || l.gain > 80);
  if (!ride) return;
  const s = store.get();
  s.todayPoints.push(...standbyBuf.slice(Math.max(0, ride.i0 - 5)));
  standbyBuf = [];
  ls.set(TRACKING_KEY, `record:${dateKey()}:${Date.now()}`);
  store.set({ standby: false, trackingSince: ride.start, todayPoints: s.todayPoints });
  void syncJumps();
  void saverDayStart(dateKey());
  toast('lift', t('Ski day started', 'Skidag gestart'), t(`First lift: ${liftById.get(ride.liftId)?.name ?? 'a lift'}. Enjoy the day.`, `Eerste lift: ${liftById.get(ride.liftId)?.name ?? 'een lift'}. Fijne dag.`));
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

// Points are stored in chunks of 1,000. Finished chunks never change, so a save only writes
// the last one instead of the whole day (a full day is ~4 MB).
const CHUNK = 1000;
const chunkKey = (d: string, n: number) => `pts:${d}:${n}`;
const countKey = (d: string) => `ptsn:${d}`;
const savedFull = new Map<string, number>(); // date → chunks already saved complete

async function writePoints(date: string, pts: TrackPoint[], all = false) {
  const chunks = Math.ceil(pts.length / CHUNK);
  const from = all ? 0 : Math.min(savedFull.get(date) ?? 0, chunks);
  for (let n = from; n < chunks; n++) await set(chunkKey(date, n), pts.slice(n * CHUNK, (n + 1) * CHUNK));
  savedFull.set(date, Math.floor(pts.length / CHUNK));
  await set(countKey(date), chunks);
}

async function readPoints(date: string): Promise<TrackPoint[]> {
  const n = await get<number>(countKey(date));
  if (n == null) return (await get<TrackPoint[]>(ptsKey(date))) ?? []; // saved before chunking
  const out: TrackPoint[] = [];
  for (let k = 0; k < n; k++) out.push(...((await get<TrackPoint[]>(chunkKey(date, k))) ?? []));
  savedFull.set(date, Math.floor(out.length / CHUNK));
  return out;
}

async function deletePoints(date: string) {
  const n = (await get<number>(countKey(date))) ?? 0;
  for (let k = 0; k < n; k++) await del(chunkKey(date, k));
  await del(countKey(date));
  await del(ptsKey(date));
  savedFull.delete(date);
}

/** Saves today's points; the day summaries only when they changed (or `days` is asked for). */
async function persist(days = true) {
  const s = store.get();
  await writePoints(s.todayKey, s.todayPoints);
  if (days || daysDirty) {
    daysDirty = false;
    await set('days', s.days);
  }
}

/** A new personal top speed: told once, after the run, with the record pulse. */
function checkSpeedRecord(day: DaySummary) {
  const s = store.get();
  if (!speedOn(s)) return;
  const key = `mami.speedPb.${day.date}`;
  const news = speedRecordNews(day, s.days, Number(ls.get(key) ?? 0));
  if (!news) return;
  ls.set(key, String(news.kmh));
  const title = t('New personal record', 'Nieuw persoonlijk record');
  const body = t(`${news.kmh} ${kmh()} · it was ${news.was}`, `${news.kmh} ${kmh()} · het was ${news.was}`);
  toast('bolt', title, body, 7000, 'gold');
  haptic('record');
  // in a pocket nobody sees a toast: a quiet notification keeps it for the lift
  if (isHidden()) void showNotification({ id: `speed-pb-${day.date}`, title, body });
}

/**
 * The route planner's times: the crew's medians (everyone's shared pace plus your own, simulated
 * days left out with the real group), over the rough defaults where nobody measured yet.
 */
export function updateRoutePace() {
  const s = store.get();
  const real = s.backend?.mode !== 'demo';
  const mine = learnPace(Object.values(s.days).filter((d) => !(real && d.simulated)));
  setRoutePace(crewPace([...s.stats.filter((x) => x.uid !== s.me?.uid).map((x) => x.pace), mine]));
}

/** Crew stats from the server; a new crew top speed today is a quiet line, no buzz. */
let lastStats: MemberStats[] | null = null;
function onCrewStats(stats: MemberStats[]) {
  const s = store.get();
  const prev = lastStats;
  lastStats = stats;
  store.set({ stats });
  updateRoutePace();
  if (!speedOn(s)) return;
  checkDuels(stats, s.me?.uid);
  if (s.demo) return;
  checkCrowns(stats, s.me?.uid);
  const key = `mami.crewTop.${s.todayKey}`;
  const news = crewTopNews(prev, stats, s.me?.uid, s.todayKey, Number(ls.get(key) ?? 0));
  if (!news) return;
  ls.set(key, String(news.kmh));
  toast('bolt', t(`${news.name} is fastest today`, `${news.name} is nu de snelste vandaag`), t(`${news.kmh} ${kmh()} · the top was ${news.was}`, `${news.kmh} ${kmh()} · de top was ${news.was}`), 5000);
}

/** Crowns (crew's fastest full run per piste): say when you win one, and when one is taken from you. */
function checkCrowns(stats: MemberStats[], me: string | undefined) {
  const key = 'mami.crowns';
  let held: string[] | null = null;
  try {
    const raw = ls.get(key);
    held = raw ? JSON.parse(raw) : null;
  } catch {
    held = null;
  }
  const news = crownNews(held, stats, me);
  if (!news) return;
  ls.set(key, JSON.stringify(news.now));
  const label = (id: string) => pisteById.get(id)?.label ?? id;
  for (const { piste, by } of news.lost.slice(0, 2)) {
    const title = t(`${by.name.split(' ')[0]} took your crown on ${label(piste)}`, `${by.name.split(' ')[0]} pakte je kroon op ${label(piste)}`);
    const body = t(`${fmtRace(by.ms)} top to bottom. Win it back?`, `${fmtRace(by.ms)} van boven tot beneden. Terugpakken?`);
    toast('crown', title, body, 6000);
    if (isHidden()) void showNotification({ id: `crown-${piste}`, title, body });
  }
  if (news.won.length) {
    const names = news.won.map(label).join(', ');
    toast('crown', t(`Crown on ${names}`, `Kroon op ${names}`), t('Fastest of the crew top to bottom', 'Snelste van de crew van boven tot beneden'), 5000);
  }
}

// ---------- duels ----------

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = ls.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
/** the duels you threw (today's matter; older ones are dropped when you make a new one) */
const myDuels = () => readJson<Duel[]>('mami.duels', []);
export const declinedDuels = () => new Set(readJson<string[]>('mami.duelsNo', []));

/** Today's duels you're in, both sides, with your own just-made ones even before the server echoes them. */
export function todaysDuels(): Duel[] {
  const s = store.get();
  if (!s.me) return [];
  const mine = myDuels().filter((d) => d.date === s.todayKey);
  const all = duelsFor(s.stats.filter((x) => x.uid !== s.me!.uid), s.me.uid, s.todayKey, declinedDuels());
  return [...mine, ...all].sort((a, b) => b.t - a.t);
}

export const duelsLeftToday = () => MAX_DUELS_A_DAY - myDuels().filter((d) => d.date === store.get().todayKey).length;

/** Throws a duel at someone on a piste, for today. */
export function challenge(to: string, piste: string) {
  const s = store.get();
  if (!s.me || duelsLeftToday() <= 0) return;
  const d: Duel = { id: `${s.me.uid.slice(0, 6)}-${Date.now().toString(36)}`, from: s.me.uid, to, piste, date: s.todayKey, t: Date.now() };
  ls.set('mami.duels', JSON.stringify([...myDuels().filter((x) => x.date === s.todayKey), d]));
  store.set((st) => ({ duelTick: (st.duelTick ?? 0) + 1 }));
  haptic('tick');
  const who = s.stats.find((x) => x.uid === to)?.name.split(' ')[0] ?? '';
  toast('bolt', t(`Duel sent to ${who}`, `Duel gestuurd naar ${who}`), t(`Fastest on ${pisteLabel(piste)} today wins`, `Wie vandaag het snelst is op ${pisteLabel(piste)} wint`), 4000);
  void publishStats();
}

/** Turns down a duel thrown at you: it's gone from your list, the other one isn't told. */
export function declineDuel(id: string) {
  ls.set('mami.duelsNo', JSON.stringify([...declinedDuels(), id].slice(-40)));
  store.set((st) => ({ duelTick: (st.duelTick ?? 0) + 1 }));
}

function checkDuels(stats: MemberStats[], me: string | undefined) {
  if (!me) return;
  const s = store.get();
  const key = `mami.duelsSeen.${s.todayKey}`;
  const seen = new Set(readJson<string[]>(key, []));
  const duels = duelsFor(stats, me, s.todayKey, declinedDuels()).concat(myDuels().filter((d) => d.date === s.todayKey));
  const news = duelNews(duels, stats, me, seen);
  const name = (uid: string) => stats.find((x) => x.uid === uid)?.name.split(' ')[0] ?? '?';
  for (const d of news.incoming.slice(0, 2)) {
    seen.add(d.id);
    const title = t(`${name(d.from)} challenges you`, `${name(d.from)} daagt je uit`);
    const body = t(`Duel on ${pisteLabel(d.piste)}: fastest today wins`, `Duel op ${pisteLabel(d.piste)}: wie vandaag het snelst is wint`);
    toast('bolt', title, body, 6000);
    if (isHidden()) void showNotification({ id: `duel-${d.id}`, title, body });
  }
  for (const { duel: d, s: st } of news.overtaken.slice(0, 2)) {
    seen.add(`${d.id}:them:${st.theirs}`);
    const other = d.from === me ? d.to : d.from;
    const title = t(`${name(other)} is ahead in your duel`, `${name(other)} staat voor in jullie duel`);
    const body = `${pisteLabel(d.piste)}: ${fmtRace(st.theirs!)} ${t('vs your', 'tegen jouw')} ${fmtRace(st.mine!)}`;
    toast('bolt', title, body, 6000);
    if (isHidden()) void showNotification({ id: `duel-${d.id}-lead`, title, body });
  }
  for (const d of news.incoming.slice(2)) seen.add(d.id);
  ls.set(key, JSON.stringify([...seen]));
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
  return readPoints(date);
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
  const day = { ...analyzeDay(key, pts), simulated: true, simAt: Date.now() };
  await writePoints(key, pts, true);
  // a couple of jumps, so the airtime cards have something to show
  const jumps = Array.from({ length: 1 + Math.floor(r() * 4) }, () => {
    const p = pts[Math.floor(r() * pts.length)];
    return { t: p.t, ms: Math.round(250 + r() * 550), lat: p.lat, lng: p.lng };
  });
  // linked turns down every run, the left ones a little deeper, so the turn card has something to show
  const turns: DayTurn[] = [];
  for (const run of day.runs) {
    let dir: 1 | -1 = r() < 0.5 ? 1 : -1;
    const n = Math.round(run.distance / 18); // a turn every 18 m or so
    for (let k = 1; k <= n; k++) {
      const ms = Math.round(900 + r() * 700);
      const tt = run.start + ((run.end - run.start) * k) / (n + 1);
      const lean = Math.round((dir === 1 ? 34 : 29) + (r() - 0.5) * 14);
      turns.push({ t: tt, dir, ms, deg: Math.round(50 + r() * 50), lean, peak: Math.round((1 / Math.cos((lean * Math.PI) / 180)) * 100) / 100, v: Math.round((8 + r() * 8) * 10) / 10 });
      dir = dir === 1 ? -1 : 1;
    }
  }
  store.set((st) => ({
    days: { ...st.days, [key]: day },
    air: { ...st.air, [key]: jumps },
    turns: { ...st.turns, [key]: turns }
  }));
  void set('turns', store.get().turns);
  void shareTrack(key);
  await persist();
  await checkAchievements();
  await publishStats();
  toast('ski', t('Simulated ski day added', 'Gesimuleerde skidag toegevoegd'), `${day.runs.length} ${t('runs', 'afdalingen')} · ${(day.skiDistance / 1000).toFixed(1)} km`);
  return key;
}

/**
 * Deletes one day: gone from your days and rankings at once, with a few seconds to take it back.
 * After that its points, turns and jumps leave this phone and its shared track leaves the server.
 * Achievements it already earned stay.
 */
export function deleteDay(date: string) {
  const s0 = store.get();
  const day = s0.days[date];
  if (!day) return;
  if (s0.tracking && date === s0.todayKey) return; // still being measured
  undoable({
    icon: 'calendar',
    title: t('Day deleted', 'Dag verwijderd'),
    body: new Date(date).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'short' }),
    undoLabel: t('Undo', 'Ongedaan maken'),
    failBody: t('No connection. The day is back.', 'Geen verbinding. De dag staat er weer.'),
    apply: () => {
      store.set((st) => {
        const days = { ...st.days };
        delete days[date];
        return { days };
      });
      haptic('tick');
    },
    revert: () => store.set((st) => ({ days: { ...st.days, [date]: day } })),
    commit: async () => {
      const drop = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== date));
      store.set((st) => ({ air: drop(st.air), turns: drop(st.turns), ...(date === st.todayKey ? { todayPoints: [] } : {}) }));
      await deletePoints(date);
      await set('turns', store.get().turns);
      await set('days', store.get().days);
      await persist();
      await store.get().backend?.deleteTrack(date).catch(() => {});
      await publishStats();
    },
  });
}

/** Removes simulated days (and the achievements only they earned) before the real trip. */
export async function clearSimulated() {
  const s = store.get();
  const days = Object.fromEntries(Object.entries(s.days).filter(([, d]) => !d.simulated));
  for (const k of Object.keys(s.days)) if (!days[k]) await deletePoints(k);
  const keep = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => days[k] || k === s.todayKey));
  store.set({ days, unlocked: {}, air: keep(s.air), turns: keep(s.turns) });
  await set('turns', store.get().turns);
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
  }, 1000);
  return { stop: () => clearInterval(id), setMode() {} };
}

/** Keeps the screen on (true) or lets it sleep again (false, unless a setting wants it on). */
export async function keepScreenOn(on: boolean): Promise<'lock' | 'video' | null> {
  if (on) return requestWakeLock();
  if (!store.get().settings.keepAwake && !store.get().pocket) {
    await wakeLock?.release().catch(() => {});
    wakeLock = null;
  }
  if (!store.get().pocket) await keepAwakeVideo(false);
  return null;
}

/** Keeps the screen on: the Screen Wake Lock, or on older iPhones a tiny silent video in a loop. */
async function requestWakeLock(): Promise<'lock' | 'video' | null> {
  try {
    const nav = navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    wakeLock = (await nav.wakeLock?.request('screen')) ?? null;
  } catch {
    wakeLock = null;
  }
  if (wakeLock) return 'lock';
  return (await keepAwakeVideo(true)) ? 'video' : null;
}

let awakeVideo: HTMLVideoElement | null = null;
async function keepAwakeVideo(on: boolean): Promise<boolean> {
  if (!on) {
    awakeVideo?.pause();
    awakeVideo?.remove();
    awakeVideo = null;
    return false;
  }
  if (typeof document === 'undefined') return false;
  if (!awakeVideo) {
    const v = document.createElement('video');
    // MP4 for Safari, WebM for browsers without H.264; each picks the first it can play
    for (const [file, type] of [['keepawake.mp4', 'video/mp4'], ['keepawake.webm', 'video/webm']]) {
      const src = document.createElement('source');
      src.src = `${import.meta.env.BASE_URL}${file}`;
      src.type = type;
      v.append(src);
    }
    v.dataset.keepawake = '1';
    v.muted = true;
    v.loop = true;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('aria-hidden', 'true');
    v.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;bottom:0;left:0';
    document.body.append(v);
    awakeVideo = v;
  }
  try {
    await awakeVideo.play();
    return true;
  } catch {
    return false;
  }
}

/**
 * Pocket mode for the web app (iPhones without the app): the screen goes black and stays on, so the
 * page keeps running and shares your position; the crew's data and screen updates pause, as when
 * the app is in the background. Starts recording if it wasn't.
 */
export async function setPocket(on: boolean): Promise<'lock' | 'video' | null> {
  if (on) {
    const s = store.get();
    if (!s.tracking) await startTracking();
    else if (s.standby) {
      // waiting for the first lift shares nothing: in pocket mode you want to be on the map
      await stopTracking();
      await startTracking();
    }
    if (!store.get().settings.shareLocation) store.set((st) => ({ settings: { ...st.settings, shareLocation: true } }));
    store.set({ pocket: true });
    rewatch();
    return requestWakeLock();
  }
  store.set({ pocket: false });
  rewatch();
  // catch the screen up on the time in the pocket, as when coming back to the app
  const s = store.get();
  if (s.tracking && s.todayPoints.length) {
    lastAnalyze = 0;
    store.set({ live: s.todayPoints[s.todayPoints.length - 1], todayPoints: s.todayPoints });
  }
  if (!store.get().settings.keepAwake) {
    await wakeLock?.release().catch(() => {});
    wakeLock = null;
  }
  await keepAwakeVideo(false);
  return null;
}

// ---------- stats & achievements ----------

/** Your totals over all days, or over the days and jumps given (achievements pass a cut-down view). */
/** a day needs this many measured turns before its carve score counts in the rankings */
const MIN_CARVE_TURNS = 20;

export function lifetime(src?: { days: Record<string, DaySummary>; air: Record<string, DayJump[]> }): MemberStats {
  const s = store.get();
  const allDays = src?.days ?? s.days;
  const allAir = src?.air ?? s.air;
  const days = Object.values(allDays).filter((d) => d.runs.length || d.lifts.length);
  const me = s.me!;
  const out: MemberStats = {
    uid: me?.uid ?? 'me',
    name: me?.name ?? 'Me',
    color: me?.color ?? '#7CC4FF',
    ...(me?.photo ? { photo: me.photo } : {}),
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
      out.maxVerified = !!d.maxVerified;
    }
    for (const [k, v] of Object.entries(d.pisteCounts)) out.pisteCounts[k] = (out.pisteCounts[k] ?? 0) + v;
    for (const [k, v] of Object.entries(d.liftCounts)) out.liftCounts[k] = (out.liftCounts[k] ?? 0) + v;
    for (const [k, v] of Object.entries(d.bestByPiste)) if (v.speed > (out.bestByPiste[k]?.speed ?? 0)) out.bestByPiste[k] = v;
    for (const [k, v] of Object.entries(d.bestTimeByPiste ?? {})) if (v.ms < (out.bestTimeByPiste![k]?.ms ?? Infinity)) out.bestTimeByPiste![k] = v;
    for (const l of d.lifts) if (l.liftId !== 'unknown') out.rides!.push({ l: l.liftId, s: l.start });
    for (const h of d.huts ?? []) out.huts![h.id] = (out.huts![h.id] ?? 0) + 1;
    out.bestDay = Math.max(out.bestDay!, d.skiDistance);
    out.bestVertDay = Math.max(out.bestVertDay ?? 0, d.vertical);
    for (const r of d.runs) out.longestRun = Math.max(out.longestRun ?? 0, r.distance);
  }
  for (const jumps of Object.values(allAir)) for (const j of jumps) (out.air!.count++, (out.air!.best = Math.max(out.air!.best, j.ms)));
  // carve score per day, only from days with enough turns to mean something, and only with turn analysis on
  const carveOf = (date: string) => (s.settings.turns !== false && (s.turns[date]?.length ?? 0) >= MIN_CARVE_TURNS ? turnStats(s.turns[date])?.score ?? 0 : 0);
  for (const d of days) out.carve = Math.max(out.carve ?? 0, carveOf(d.date));
  out.pace = learnPace(days);
  if (!out.carve) delete out.carve;
  const duels = myDuels().filter((d) => d.date === s.todayKey);
  if (duels.length) out.duels = duels;
  const today = allDays[s.todayKey];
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
      maxVerified: !!today.maxVerified,
      longestRun: Math.max(0, ...today.runs.map((r) => r.distance)),
      lifts: today.lifts.length,
      huts: (today.huts ?? []).map((h) => h.id),
      ...(carveOf(today.date) ? { carve: carveOf(today.date) } : {}),
      air: { count: (s.air[today.date] ?? []).length, best: Math.max(0, ...(s.air[today.date] ?? []).map((j) => j.ms)) },
      times: Object.fromEntries(Object.entries(today.bestTimeByPiste ?? {}).filter(([k]) => !isSprint(k)).map(([k, v]) => [k, v.ms])),
      waits: today.lifts.filter((l) => l.wait != null).slice(-4).map((l) => ({ l: l.liftId, t: l.start, s: Math.round(l.wait! / 1000) }))
    };
  return out;
}

export function achievementProgress() {
  const s = store.get();
  // after a reset, achievements only look at what happened since
  const from = achievementsFrom();
  const days = daysFrom(s.days, from);
  const air = airFrom(s.air, from, s.days);
  const mine = from ? lifetime({ days, air }) : lifetime();
  return progressFor({ stats: mine, days: Object.values(days), flags: s.flags, air, crew: [...s.stats.filter((x) => x.uid !== mine.uid), mine] });
}

/**
 * Start achievements over: every badge is gone and counts again from now. Days, records and stats
 * stay as they are. The crew sees your badge count drop to zero.
 */
export async function resetAchievements() {
  setAchievementsFrom(Date.now());
  ls.remove('mami.flags');
  ls.remove('mami.unlocked');
  store.set({ flags: {}, unlocked: {}, celebrate: [] });
  await publishStats();
}

async function checkAchievements() {
  const prog = achievementProgress();
  const s = store.get();
  const fresh = achievementsFor(ownSpeedOn()).filter((a) => prog[a.id] >= 1 && !s.unlocked[a.id]);
  if (!fresh.length) return;
  const unlocked = { ...s.unlocked };
  for (const a of fresh) unlocked[a.id] = Date.now();
  // looking at the screen: a proper moment, one badge at a time; in a pocket: a toast for later
  // earned all the same; only the moment is skipped for speed and jump badges in the parent view
  const shown = new Set(achievementsFor(speedOn()).map((a) => a.id));
  const toShow = fresh.filter((a) => shown.has(a.id));
  if (!isHidden()) store.set((st) => ({ unlocked, celebrate: [...(st.celebrate ?? []), ...toShow.map((a) => a.id)].slice(0, 4) }));
  else {
    if (toShow.length <= 2) for (const a of toShow) toast(a.icon, `${t('Achievement unlocked', 'Prestatie behaald')}: ${a.title}`, a.desc, 6000, 'gold');
    else toast('trophy', t(`${toShow.length} achievements unlocked`, `${toShow.length} prestaties behaald`), toShow.map((a) => a.title).join(' · '), 7000, 'gold');
    store.set({ unlocked });
  }
  if (toShow.length) haptic('record');
}

let lastStatsPublish = 0;
export async function publishStats() {
  const { me, backend } = store.get();
  if (!me || !backend) return;
  lastStatsPublish = Date.now();
  // with the real group, simulated days and demo rides stay on this phone: a test never counts
  const s = store.get();
  const real = backend.mode !== 'demo';
  const sim = new Set(Object.values(s.days).filter((d) => d.simulated).map((d) => d.date));
  const st = real && sim.size ? lifetime({ days: Object.fromEntries(Object.entries(s.days).filter(([k]) => !sim.has(k))), air: Object.fromEntries(Object.entries(s.air).filter(([k]) => !sim.has(k))) }) : lifetime();
  const out = { ...(ownSpeedOn() ? st : withoutSpeed(st)), dev: thisDevice(), ver: __MAMI_BUILD__ || 'dev' };
  await backend.publishStats(out).catch(() => {});
}

// ---------- meetups ----------

let seenMeetups: Set<string> | null = null;
const reminded = new Set<string>();
let lastRideStart = 0;
const lateWarned = new Set<string>();

// ---- walkie-talkie ----

/** how far back the walkie-talkie shows messages */
export const VOICE_KEEP = 6 * 3600_000;
let seenVoice: Set<string> | null = null;

/** your messages deleted here whose undo window is still open */
const unsaying = new Set<string>();

function onVoice(all: VoiceMsg[]) {
  const { me } = store.get();
  const list = unsaying.size ? all.filter((v) => !unsaying.has(v.id)) : all;
  store.set({ voice: list });
  if (!seenVoice) {
    seenVoice = new Set(list.map((v) => v.id));
    return;
  }
  for (const v of [...list].reverse()) {
    if (seenVoice.has(v.id)) continue;
    seenVoice.add(v.id);
    if (v.by === me?.uid) continue;
    const secs = `${Math.max(1, Math.round(v.ms / 1000))} s`;
    if (isHidden()) void showNotification({ id: `voice-${v.id}`, title: `🎙️ ${v.byName}`, body: t(`Voice message (${secs}): open Mami to listen`, `Spraakbericht (${secs}): open Mami om te luisteren`) });
    else {
      toast('megaphone', v.byName, t(`Voice message, ${secs}`, `Spraakbericht, ${secs}`), 5000);
      void play(v.data).catch(() => {}); // like a walkie-talkie: it just plays (when the phone allows it)
    }
  }
}

/** Sends a recorded message to the crew. */
export async function sendVoice(r: { data: string; ms: number }) {
  const b = store.get().backend;
  if (!b) return;
  await b.addVoice({ t: Date.now(), ms: r.ms, data: r.data });
  haptic('tick');
}

/** Deletes your own voice message for the whole crew, with a few seconds to take it back. */
export function deleteVoice(v: VoiceMsg) {
  undoable({
    icon: 'mic',
    title: t('Voice message deleted', 'Spraakbericht verwijderd'),
    body: t('Gone for the whole crew', 'Weg voor de hele crew'),
    undoLabel: t('Undo', 'Ongedaan maken'),
    failBody: t('No connection. It is back in the list.', 'Geen verbinding. Het staat weer in de lijst.'),
    apply: () => {
      unsaying.add(v.id);
      store.set((st) => ({ voice: (st.voice ?? []).filter((x) => x.id !== v.id) }));
      haptic('tick');
    },
    revert: () => {
      unsaying.delete(v.id);
      store.set((st) => ((st.voice ?? []).some((x) => x.id === v.id) ? {} : { voice: [...(st.voice ?? []), v].sort((a, b) => b.t - a.t) }));
    },
    commit: async () => {
      await store.get().backend?.deleteVoice(v.id);
      unsaying.delete(v.id);
    },
  });
}

/** meetups cancelled here whose undo window is still open: kept off screen whatever the server says */
const cancelling = new Set<string>();

/** Cancel at once, with a few seconds to take it back; the server only hears about it after. */
export function cancelMeetup(m: Meetup) {
  const sos = m.kind === 'sos';
  undoable({
    icon: sos ? 'check' : 'pin',
    title: sos ? t('Marked as OK', 'Gemeld dat het weer gaat') : t(`${m.title} cancelled`, `${m.title} geannuleerd`),
    undoLabel: t('Undo', 'Ongedaan maken'),
    failBody: t('No connection. It is back in the list.', 'Geen verbinding. Hij staat weer in de lijst.'),
    apply: () => {
      cancelling.add(m.id);
      store.set((st) => ({ meetups: st.meetups.filter((x) => x.id !== m.id) }));
      haptic('tick');
    },
    revert: () => {
      cancelling.delete(m.id);
      store.set((st) => (st.meetups.some((x) => x.id === m.id) ? {} : { meetups: [...st.meetups, m].sort((a, b) => a.at - b.at) }));
    },
    commit: async () => {
      await store.get().backend?.deleteMeetup(m.id);
      cancelling.delete(m.id);
    },
  });
}

function onMeetups(all: Meetup[]) {
  const { me, settings } = store.get();
  const meetups = cancelling.size ? all.filter((m) => !cancelling.has(m.id)) : all;
  store.set({ meetups });
  if (!seenMeetups) {
    seenMeetups = new Set(meetups.map((m) => m.id));
    return;
  }
  for (const m of meetups) {
    if (seenMeetups.has(m.id)) continue;
    seenMeetups.add(m.id);
    if (m.by === me?.uid) continue;
    const when = new Date(m.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const title = m.kind === 'sos' ? t(`${m.byName} needs help`, `${m.byName} heeft hulp nodig`) : `${m.byName}: ${m.title}`;
    const body = m.kind === 'sos' ? t(`${m.place} — open Mami to see where`, `${m.place} — open Mami om te zien waar`) : `${m.place} ${t('at', 'om')} ${when}`;
    toast(m.kind === 'sos' ? 'alert' : 'pin', title, body, 9000, m.kind === 'sos' ? 'bad' : undefined);
    haptic(m.kind === 'sos' ? 'alarm' : 'heads');
    if (settings.notifications && document.visibilityState !== 'visible') showNotification({ id: m.id, title, body });
  }
}

export async function createMeetup(m: Parameters<NonNullable<ReturnType<typeof store.get>['backend']>['createMeetup']>[0]) {
  await store.get().backend!.createMeetup(m);
  haptic('tick');
  if (m.kind === 'meetup') bumpFlag('hosted');
  await checkAchievements();
}

export async function rsvp(id: string, r: Rsvp) {
  const s = store.get();
  const prev = s.meetups.find((m) => m.id === id)?.rsvp[s.me?.uid ?? ''];
  await s.backend!.rsvp(id, r);
  haptic('tick');
  if (r === 'yes' && prev !== 'yes') bumpFlag('rsvp');
  await checkAchievements();
}

export const EVENING_HOUR = 17;

function checkSchedule() {
  maybeAutoStart(); // asks where we are at most every 10 minutes
  const s = store.get();
  const lastPt = s.todayPoints[s.todayPoints.length - 1];
  if (s.tracking && !s.demo && !s.standby && lastPt) watchMyLift(lastPt, s.activity === 'lift', Date.now());
  checkLastRides(new Date());
  const now = new Date();
  // auto stop in the evening
  if (s.tracking && s.settings.autoStop) {
    const [h, m] = s.settings.autoStop.split(':').map(Number);
    const since = s.trackingSince ? new Date(s.trackingSince) : now;
    const stopAt = new Date(now);
    stopAt.setHours(h, m, 0, 0);
    if (now >= stopAt && since < stopAt) void stopTracking(t(`Auto-stopped at ${s.settings.autoStop}. Great day on the mountain.`, `Automatisch gestopt om ${s.settings.autoStop}. Mooie dag op de berg.`));
  }
  // the evening summary, once a day from 17:00 (only for people who skied with us today)
  const key = `mami.evening.${s.todayKey}`;
  if (now.getHours() >= EVENING_HOUR && !ls.get(key) && s.stats.some((x) => x.today?.date === s.todayKey && x.today.runs > 0)) {
    ls.set(key, '1');
    toast('sunset', t('Evening summary is ready', 'Avondoverzicht staat klaar'), t('Who won the day? Open the Ski tab.', 'Wie won de dag? Kijk op het Ski-scherm.'), 9000);
    if (s.settings.notifications && document.visibilityState !== 'visible') showNotification({ id: key, title: t('Evening summary is ready', 'Avondoverzicht staat klaar'), body: t('Who won the day?', 'Wie won de dag?') });
  }
  // 10-minute meetup reminders
  for (const m of s.meetups) {
    const mins = (m.at - Date.now()) / 60_000;
    const going = m.kind === 'meetup' && m.rsvp[s.me?.uid ?? ''] === 'yes';
    // far away and short on time: say so early enough to make it
    if (going && s.live && mins > 0 && mins <= 25 && !lateWarned.has(m.id)) {
      const d = haversine(s.live.lat, s.live.lng, m.lat, m.lng);
      const eta = etaMinutes(d);
      if (d > AT_SPOT_M && eta >= mins - 2) {
        lateWarned.add(m.id);
        reminded.add(m.id);
        toast('clock', t(`Leave now for ${m.title}`, `Vertrek nu naar ${m.title}`), t(`${fmtKm(d)} km to ${m.place}, about ${eta} min. Starts in ${Math.ceil(mins)} min.`, `${fmtKm(d)} km naar ${m.place}, ongeveer ${eta} min. Begint over ${Math.ceil(mins)} min.`), 12000, 'bad');
        haptic('heads');
        continue;
      }
    }
    if (going && mins > 0 && mins <= 10 && !reminded.has(m.id)) {
      reminded.add(m.id);
      toast('clock', t(`${m.title} in ${Math.ceil(mins)} min`, `${m.title} over ${Math.ceil(mins)} min`), m.place, 9000);
      haptic('heads');
    }
  }
}

// ---------- privacy ----------

/** Removes your data from the group and from this phone, then signs you out. */
export async function deleteMyData() {
  const { backend, tracking } = store.get();
  if (tracking) await stopTracking();
  await backend?.deleteMyData();
  const days = Object.keys(store.get().days);
  for (const d of days) await deletePoints(d);
  await del('days');
  await del('turns');
  for (const k of [TRACKING_KEY, STOPPED_KEY, 'mami.flags', 'mami.unlocked', 'mami.air', 'mami.achFrom']) ls.remove(k);
  clearBatteryLog();
  store.set({ days: {}, todayPoints: [], flags: {}, unlocked: {}, air: {}, turns: {}, live: undefined, overlay: undefined });
}

// ---------- crew games ----------

export async function castVote(date: string, picks: Vote['picks']) {
  await store.get().backend!.vote(date, picks);
  haptic('tick');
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

/** With speed switched off, nothing speed-related leaves the phone, so you're in no speed ranking. */
function withoutSpeed(s: MemberStats): MemberStats {
  return {
    ...s,
    maxSpeed: 0,
    maxAt: undefined,
    maxVerified: undefined,
    skiTime: 0,
    bestByPiste: {},
    bestTimeByPiste: {},
    // lift times stay (they help everyone's routes); how fast you ski a piste doesn't leave the phone
    pace: s.pace && { piste: {}, lift: s.pace.lift },
    today: s.today && { ...s.today, maxSpeed: 0, avgSpeed: undefined, times: undefined },
    duels: undefined
  };
}
