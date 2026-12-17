// The iOS self-test: runs inside the real app on the iOS Simulator in CI (.github/workflows/
// mami-ios.yml), never on a phone. The test runner puts a file 'selftest-request' in the app's
// Documents with the phase to run, moves the simulated GPS, sends the app to the background,
// kills and relaunches it, and reads back the report this writes. Without that file nothing here
// runs (MamiPower.selfTest() answers an empty phase).
import { registerPlugin } from '@capacitor/core';
import { jumpDetector } from './airtime';
import { turnDetector } from './turns';
import { publishStats, simulateDay, startTracking, stopTracking } from './services';
import { store } from './store';

type Phase = 'start' | 'background' | 'restart' | 'tour' | 'sync';

const P = registerPlugin<{
  selfTest(): Promise<{ phase: string }>;
  selfTestReport(o: { text: string; name?: string }): Promise<void>;
  testJumps(o: { samples: number[][] }): Promise<{ jumps: number[] }>;
  testTurns(o: { samples: number[][] }): Promise<{ turns: number[][] }>;
  status(): Promise<Record<string, unknown>>;
  requestLocation(): Promise<{ asked: boolean }>;
  lastLocation(): Promise<{ lat?: number; lng?: number; t?: number }>;
}>('MamiPower');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const KEY = 'mami.selftest';

interface Check {
  name: string;
  ok: boolean;
  detail?: unknown;
}
type Log = Partial<Record<Phase, { done: boolean; ok: boolean; checks: Check[]; at: number }>> & { bgFrom?: number; points?: number; unlocked?: number; days?: number };

function load(): Log {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

async function waitFor<T>(get: () => T | null | undefined | false, ms = 20_000): Promise<T | null> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const v = get();
    if (v) return v;
    await sleep(250);
  }
  return null;
}

const byText = (sel: string, ...texts: string[]) =>
  [...document.querySelectorAll<HTMLElement>(sel)].find((e) => texts.some((x) => e.textContent?.includes(x))) ?? null;

function setInput(el: HTMLInputElement, v: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** The same random take-offs, flights and landings through both detectors (Swift and TypeScript). */
function jumpSequences(n: number) {
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const out: number[][][] = [];
  for (let k = 0; k < n; k++) {
    const s: number[][] = [];
    let t = 5 + r() * 10;
    const step = k % 2 ? 9 : 18; // the apps' 100 Hz and a slower sensor's ~50 Hz
    const piece = (g: number, ms: number, noise: number) => {
      for (const end = t + ms; t < end; t += step + r() * (step / 3)) s.push([Math.max(0, g + (r() - 0.5) * noise), t]);
    };
    for (let j = 0; j < 1 + Math.floor(r() * 3); j++) {
      piece(9.8, 300 + r() * 900, 3);
      piece(14 + r() * 6, 60 + r() * 120, 4);
      piece(r() * 4, 100 + r() * 900, 2.5);
      if (r() < 0.3) piece(8 + r() * 6, 20 + r() * 50, 2); // a knock in the air
      piece(r() * 3.5, r() * 300, 2);
      piece(18 + r() * 20, 40 + r() * 80, 6);
      piece(9.8, 600 + r() * 900, 3);
    }
    out.push(s);
  }
  return out;
}

/** Made-up skiing for the turn detector: linked turns, a tilted phone, noise, uneven timing. */
function turnSequences(n: number) {
  let seed = 11;
  const r = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const out: number[][][] = [];
  for (let k = 0; k < n; k++) {
    const s: number[][] = [];
    const period = 1.6 + r() * 3;
    const peak = (0.4 + r() * 1.6) * (k % 5 === 0 ? 0.2 : 1);
    const v = 5 + r() * 15;
    const hz = k % 2 ? 25 : 15 + r() * 30;
    const tilt = r() * 3;
    const uy = Math.sin(tilt);
    const uz = Math.cos(tilt);
    for (let t = r() * 5; t < 20_000; t += 1000 / hz + (r() - 0.5) * 6) {
      const w = Math.sin((2 * Math.PI * t) / 1000 / period) * peak;
      const nz = () => (r() - 0.5) * 3;
      const ns = () => (r() - 0.5) * 0.6;
      s.push([t, v * w + nz(), 9.81 * uy + nz(), 9.81 * uz + nz(), ns(), w * uy + ns(), w * uz + ns()]);
    }
    out.push(s);
  }
  return out;
}

/** Signs up in the demo the way a person does (when not signed in yet) and clears the welcome. */
async function signIn() {
  const name = await waitFor(() => !store.get().me && document.querySelector<HTMLInputElement>('input[autocomplete=name]'), store.get().me ? 1 : 20_000);
  if (name) {
    setInput(name, 'iPhone Test');
    setInput(document.querySelector<HTMLInputElement>('input[type=email]')!, 'ios@test.mami');
    setInput(document.querySelector<HTMLInputElement>('input[type=password]')!, 'secret123');
    setInput(document.querySelector<HTMLInputElement>('input[autocomplete=bday-year]')!, '2008');
    // with Firebase the group code is empty (the demo fills it in)
    const code = document.querySelector<HTMLInputElement>('input[autocapitalize=characters]');
    if (code && !code.value) setInput(code, 'SNOWHAPPY');
    document.querySelector<HTMLButtonElement>('button.btn.primary')!.click();
  }
  const me = await waitFor(() => store.get().me);
  for (let i = 0; i < 6; i++) {
    (await waitFor(() => byText('.tour button, .modal-bg button', 'Skip', 'Overslaan', 'Later'), 3000))?.click();
    await sleep(600);
  }
  return me;
}

async function phaseStart(): Promise<Check[]> {
  const checks: Check[] = [];
  checks.push({ name: 'sign up (demo)', ok: !!(await signIn()) });

  const st = await P.status();
  const keys = ['exempt', 'saver', 'notifications', 'location', 'always', 'precise', 'charging'];
  checks.push({ name: 'native status answers', ok: keys.every((k) => k in st), detail: st });
  checks.push({ name: 'location allowed always and precise', ok: st.always === true && st.precise === true, detail: { always: st.always, precise: st.precise } });
  // asking again with 'Always' already given: answers at once, nothing left to ask
  const asked = await Promise.race([P.requestLocation().then((r) => r.asked), sleep(5000).then(() => 'timeout' as const)]);
  checks.push({ name: 'location request answers (already allowed: nothing to ask)', ok: asked === false, detail: { asked } });
  // auto mode's 30 km check: a rough position without the GPS (the simulator has one)
  const coarse = await Promise.race([P.lastLocation(), sleep(25_000).then(() => 'timeout' as const)]);
  checks.push({ name: 'last known position answers (auto mode 30 km check)', ok: typeof coarse === 'object' && typeof coarse.lat === 'number', detail: coarse });

  // the jump detector: Swift against TypeScript, reading for reading
  const seqs = jumpSequences(150);
  let same = 0;
  let found = 0;
  const diffs: unknown[] = [];
  for (const s of seqs) {
    const det = jumpDetector();
    const ts = s.map(([g, t]) => det(g, t)).filter((x): x is number => x != null);
    const sw = (await P.testJumps({ samples: s })).jumps;
    found += ts.length;
    if (JSON.stringify(ts) === JSON.stringify(sw)) same++;
    else if (diffs.length < 3) diffs.push({ ts, sw });
  }
  checks.push({ name: 'jump detector: Swift = TypeScript', ok: same === seqs.length && found > 50, detail: { same, of: seqs.length, jumps: found, diffs } });
  // the turn detector: Swift against TypeScript, reading for reading
  let tSame = 0;
  let tFound = 0;
  const tDiffs: unknown[] = [];
  const tSeqs = turnSequences(60);
  for (const sq of tSeqs) {
    const det = turnDetector();
    const ts = sq.map((v) => det(v[0], v[1], v[2], v[3], v[4], v[5], v[6])).filter((x) => x != null).map((x) => [x!.t, x!.dir, x!.ms, x!.deg, x!.lean, x!.peak]);
    const sw = (await P.testTurns({ samples: sq })).turns;
    tFound += ts.length;
    if (JSON.stringify(ts) === JSON.stringify(sw)) tSame++;
    else if (tDiffs.length < 3) tDiffs.push({ ts: ts.slice(0, 3), sw: sw.slice(0, 3) });
  }
  checks.push({ name: 'turn detector: Swift = TypeScript', ok: tSame === tSeqs.length && tFound > 200, detail: { same: tSame, of: tSeqs.length, turns: tFound, diffs: tDiffs } });

  // real GPS through the native location manager: the runner plays a descent at ~45 km/h
  if (store.get().tracking) await stopTracking();
  store.set({ todayPoints: [] });
  await startTracking();
  const got = await waitFor(() => store.get().todayPoints.length > 25, 60_000);
  const pts = store.get().todayPoints;
  const top = Math.max(0, ...pts.map((p) => p.v));
  checks.push({ name: 'GPS fixes arrive and are recorded', ok: !!got, detail: { points: pts.length } });
  checks.push({ name: 'speed from the GPS (route at 12.5 m/s)', ok: top > 8 && top < 20, detail: { topMs: Math.round(top * 10) / 10 } });
  checks.push({ name: 'recording state', ok: store.get().tracking && !store.get().standby });

  // the 3D map renders
  byText('nav button', 'Map', 'Kaart')?.click();
  const canvas = await waitFor(() => document.querySelector<HTMLCanvasElement>('canvas'), 20_000);
  await sleep(4000);
  checks.push({ name: '3D map canvas', ok: !!canvas && canvas.width > 100 && canvas.height > 100, detail: canvas ? { w: canvas.width, h: canvas.height } : null });
  return checks;
}

async function phaseBackground(log: Log): Promise<Check[]> {
  const checks: Check[] = [];
  await sleep(8000); // the catch-up from the journal runs when the app comes back
  const from = log.bgFrom ?? 0;
  const pts = store.get().todayPoints.filter((p) => p.t >= from);
  let gap = 0;
  for (let i = 1; i < pts.length; i++) gap = Math.max(gap, pts[i].t - pts[i - 1].t);
  const span = pts.length ? pts[pts.length - 1].t - pts[0].t : 0;
  checks.push({ name: 'kept recording in the background (points over the minute away)', ok: pts.length > 40 && span > 50_000, detail: { points: pts.length, spanS: Math.round(span / 1000) } });
  checks.push({ name: 'no hole in the track while away', ok: pts.length > 1 && gap < 10_000, detail: { maxGapS: Math.round(gap / 100) / 10 } });
  checks.push({ name: 'still recording after coming back', ok: store.get().tracking });
  // a whole simulated ski day through the analysis, records and achievements on iOS's JavaScript
  // engine, before the restart, so the restart has something to keep
  const before = Object.keys(store.get().days).length;
  const day = await simulateDay();
  const d = store.get().days[day];
  checks.push({ name: 'a ski day analysed (runs, lifts, distance)', ok: !!d && d.runs.length > 10 && d.lifts.length > 5 && d.skiDistance > 20_000, detail: d ? { runs: d.runs.length, lifts: d.lifts.length, km: Math.round(d.skiDistance / 100) / 10 } : null });
  checks.push({ name: 'the day is kept', ok: Object.keys(store.get().days).length > before });
  await waitFor(() => Object.keys(store.get().unlocked).length > 0, 5000);
  checks.push({ name: 'achievements unlock', ok: Object.keys(store.get().unlocked).length > 0, detail: { unlocked: Object.keys(store.get().unlocked).length } });
  return checks;
}

async function phaseRestart(log: Log): Promise<Check[]> {
  const checks: Check[] = [];
  const me = await waitFor(() => store.get().me);
  checks.push({ name: 'still signed in after a restart', ok: !!me });
  const resumed = await waitFor(() => store.get().tracking, 15_000);
  checks.push({ name: 'recording picks up again after a restart', ok: !!resumed, detail: { standby: store.get().standby } });
  // everything recorded before the kill is back: what was saved, and the rest from the journal
  const kept = await waitFor(() => store.get().todayPoints.length >= (log.points ?? 1), 20_000);
  checks.push({ name: "today's track survived the kill, nothing lost", ok: !!kept, detail: { before: log.points, now: store.get().todayPoints.length } });
  checks.push({ name: 'achievements survived the restart', ok: (log.unlocked ?? 0) > 0 && Object.keys(store.get().unlocked).length >= (log.unlocked ?? 0), detail: { before: log.unlocked, now: Object.keys(store.get().unlocked).length } });
  checks.push({ name: 'the simulated day survived the restart', ok: Object.keys(store.get().days).length >= (log.days ?? 1), detail: { before: log.days, now: Object.keys(store.get().days).length } });
  await stopTracking();
  checks.push({ name: 'stops cleanly', ok: !store.get().tracking });
  return checks;
}

/**
 * Every screen for the runner's screenshots: the app opens one, says which in selftest-tour.json,
 * and waits until the runner has taken it (it writes "tour-shot:<screen>" to the request file).
 */
export const TOUR = ['ski', 'map-3d', 'map-2d', 'crew', 'ranks', 'me', 'settings'] as const;
async function phaseTour(): Promise<Check[]> {
  const ok = !!(await signIn());
  // whatever is still open (a celebration, a question, a page) goes first
  for (let i = 0; i < 12; i++) {
    const b =
      document.querySelector<HTMLElement>('.celebrate button') ??
      byText('.modal-bg button', 'Got it', 'Begrepen', 'Not now', 'Nu niet', 'Later') ??
      document.querySelector<HTMLElement>('.page .page-head button');
    if (!b) break;
    b.click();
    await sleep(700);
  }
  const tab = (...names: string[]) => byText('nav button', ...names)?.click();
  const steps: Record<(typeof TOUR)[number], () => void> = {
    ski: () => tab('Ski'),
    'map-3d': () => (tab('Map', 'Kaart'), setTimeout(() => byText('.view-toggle button', '3D')?.click(), 300)),
    'map-2d': () => byText('.view-toggle button', '2D')?.click(),
    crew: () => tab('Crew'),
    ranks: () => byText('button', 'Rankings', 'Ranglijst')?.click(),
    me: () => tab('Me', 'Ik'),
    settings: () => document.querySelector<HTMLElement>('button[aria-label="Settings"], button[aria-label="Instellingen"]')?.click()
  };
  const shown: string[] = [];
  for (const step of TOUR) {
    steps[step]();
    await P.selfTestReport({ text: JSON.stringify({ step }), name: 'selftest-tour.json' }).catch(() => {});
    const end = Date.now() + 60_000;
    while (Date.now() < end && (await P.selfTest()).phase !== `tour-shot:${step}`) await sleep(300);
    shown.push(step);
  }
  return [{ name: 'tour of every screen', ok: ok && shown.length === TOUR.length, detail: { shown } }];
}

/**
 * Multiplayer through Firebase (the emulator on the test runner's Mac): sign up with the group
 * code, and see the other crew member (ios-sync.bot.test.ts) live and with stats, while it waits
 * to see this iPhone the same way.
 */
async function phaseSync(): Promise<Check[]> {
  const checks: Check[] = [];
  const me = await signIn();
  checks.push({ name: 'signed up with the group code (Firebase Auth in the iOS web view)', ok: !!me, detail: { backend: store.get().backend?.mode } });
  if (!me) return checks;
  // in ski hours the app is already waiting for the first lift (standby), which shares nothing:
  // end that and record, as when someone taps 'Start ski day'
  if (store.get().tracking) await stopTracking();
  await startTracking();
  const bot = await waitFor(() => store.get().locations.find((l) => l.name === 'Bot Skier'), 120_000);
  checks.push({ name: 'sees the other crew member live on the mountain', ok: !!bot, detail: bot ? { lat: bot.lat, activity: bot.activity } : { seen: store.get().locations.map((l) => l.name) } });
  await publishStats();
  const stats = await waitFor(() => store.get().stats.find((x) => x.name === 'Bot Skier'), 60_000);
  checks.push({ name: "sees the other crew member's stats", ok: !!stats });
  // keep recording a little, so the other side sees this iPhone move (shared every 20 s)
  await sleep(45_000);
  return checks;
}

/** Runs the phase the test runner asks for, once each, and keeps the report up to date. */
export async function maybeRunSelfTest() {
  let phase = '';
  try {
    phase = (await P.selfTest()).phase;
  } catch {
    return;
  }
  if (!phase) return;
  const log = load();
  const save = async () => {
    localStorage.setItem(KEY, JSON.stringify(log));
    await P.selfTestReport({ text: JSON.stringify(log, null, 1) });
  };
  for (;;) {
    const p = (await P.selfTest()).phase as Phase;
    if ((p === 'start' || p === 'background' || p === 'restart' || p === 'tour' || p === 'sync') && !log[p]?.done) {
      let checks: Check[];
      try {
        checks = p === 'start' ? await phaseStart() : p === 'background' ? await phaseBackground(log) : p === 'restart' ? await phaseRestart(log) : p === 'tour' ? await phaseTour() : await phaseSync();
      } catch (e) {
        checks = [{ name: 'phase ran without an error', ok: false, detail: String((e as Error)?.stack ?? e) }];
      }
      if (p === 'start') log.bgFrom = Date.now();
      if (p === 'background') {
        log.points = store.get().todayPoints.length;
        log.unlocked = Object.keys(store.get().unlocked).length;
        log.days = Object.keys(store.get().days).length;
      }
      log[p] = { done: true, ok: checks.every((c) => c.ok), checks, at: Date.now() };
      await save();
    }
    await sleep(2000);
  }
}
