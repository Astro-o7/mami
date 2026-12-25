import { SPRINT_M, sprintFor } from '../segments';
import { askNotifications, hasNativePower } from '../power';
import { resort } from '../../data/resort';
import { rng, skier, type SimState } from '../tracker/sim';
import { ACHIEVEMENTS } from '../achievements';
import { pisteLength } from '../tracker/analyze';
import { dateKey } from '../store';
import { get, set } from '../safeStorage';
import { VOTE_CATS } from '../fun';
import { t } from '../i18n';
import { AVATAR_COLORS, GROUP_CODE, type Backend, type LiveLocation, type Meetup, type LiftStatus, type Member, type SnowReport, type MemberStats, type ParkJump, type Photo, type SharedTrack, type Vote, type VoiceMsg } from './types';

// Local-only backend: your data lives in this browser, and 5 simulated friends ski around
// Zettersfeld so every screen can be tried before Firebase is set up.

// the testers, so the demo crew is people we know
const FRIENDS = ['Suze', 'Taeke', 'Olivier', 'Joris', 'Giel', 'Abel', 'Duco'];

const KEY = 'mami.demo';
interface Saved {
  me: Member | null;
  stats: MemberStats | null;
  meetups: Meetup[];
}
function load(): Saved {
  try {
    return { me: null, stats: null, meetups: [], ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { me: null, stats: null, meetups: [] };
  }
}
function save(s: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked — demo keeps working in memory */
  }
}

const hash = (str: string) => [...str].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/**
 * A friend's simulated day: track (one point per 10 s) and lift rides. Olivier shadows Suze all
 * morning, so the lift-buddy stats have an inseparable duo.
 */
const dayCache = new Map<string, { flat: number[]; rides: { l: string; s: number }[] }>();
function friendDay(i: number, date: string) {
  const key = `${i}|${date}`;
  if (dayCache.has(key)) return dayCache.get(key)!;
  const flat: number[] = [];
  const rides: { l: string; s: number }[] = [];
  const base = new Date(`${date}T00:00:00`).getTime();
  const sessions: [number, number, number, number][] = [
    [8 * 3600 + 50 * 60 + (i === 2 ? 7 : i * 300), 3 * 3600, i === 2 ? hash(date) : hash(date) + i, 0.75 + rng(1000 + (i === 2 ? 0 : i))() * 0.5],
    [13 * 3600 + i * 240, 2.8 * 3600, hash(date) + 100 + i, 0.75 + rng(1000 + i)() * 0.5]
  ];
  for (const [start, secs, seed, skill] of sessions) {
    const g = skier(seed, skill);
    let prev = '';
    for (let k = 0; k < secs; k++) {
      const st = g.next().value as SimState;
      const tt = base + (start + k) * 1000;
      if (st.activity === 'lift' && prev !== 'lift') rides.push({ l: st.where, s: tt });
      prev = st.activity;
      if (k % 10 === 0) flat.push(tt, st.lat, st.lng, Math.round(st.speed * 10) / 10);
    }
  }
  const out = { flat, rides };
  dayCache.set(key, out);
  return out;
}

function fakeStats(i: number, name: string, color: string): MemberStats {
  const r = rng(1000 + i);
  const skill = 0.7 + r() * 0.6;
  const days = 1 + Math.floor(r() * 3);
  const pisteCounts: Record<string, number> = {};
  const bestByPiste: Record<string, { speed: number; t: number }> = {};
  const bestTimeByPiste: Record<string, { ms: number; t: number }> = {};
  let runs = 0;
  for (const p of resort.pistes) {
    if (p.difficulty === 'black' && skill < 0.9) continue;
    if (r() < 0.35) continue;
    const n = 1 + Math.floor(r() * 2.5 * skill);
    pisteCounts[p.id] = n;
    runs += n;
    const base = { green: 7, blue: 10, red: 12.5, black: 14, route: 11 }[p.difficulty];
    bestByPiste[p.id] = { speed: base * skill * (0.9 + r() * 0.35), t: Date.now() - Math.floor(r() * days * 86400_000) };
    bestTimeByPiste[p.id] = { ms: Math.round(((pisteLength(p.id) * 0.76) / (bestByPiste[p.id].speed * 0.5)) * 1000), t: bestByPiste[p.id].t };
    const sp = sprintFor(p.id);
    if (sp) bestTimeByPiste[sp.id] = { ms: Math.round((SPRINT_M / (bestByPiste[p.id].speed * 0.62)) * 1000), t: bestByPiste[p.id].t };
  }
  const liftCounts: Record<string, number> = {};
  for (const l of resort.lifts) liftCounts[l.id] = Math.floor((runs / resort.lifts.length) * (0.5 + r()));
  const maxSpeed = Math.max(...Object.values(bestByPiste).map((b) => b.speed), 0);
  const skiDistance = runs * (1400 + r() * 600);
  const vertical = runs * (230 + r() * 80);
  // about half the crew has the app with turn analysis
  const carve = r() < 0.6 ? Math.round(45 + r() * 45) : 0;
  const s: MemberStats = {
    uid: `demo-${i}`,
    name,
    color,
    days,
    skiDistance,
    liftDistance: runs * (900 + r() * 400),
    vertical,
    maxSpeed,
    runs,
    skiTime: runs * 260_000,
    pisteCounts,
    liftCounts,
    bestByPiste,
    bestTimeByPiste,
    achievements: [],
    ...(carve ? { carve } : {}),
    today: {
      date: dateKey(),
      skiDistance: skiDistance / days,
      vertical: vertical / days,
      maxSpeed: maxSpeed * 0.95,
      runs: Math.round(runs / days),
      firstLift: new Date().setHours(8, 40 + Math.floor(r() * 70), 0, 0),
      lastRun: new Date().setHours(15, 20 + Math.floor(r() * 55), 0, 0),
      liftCounts: Object.fromEntries(Object.entries(liftCounts).map(([k, v]) => [k, Math.round(v / days)])),
      challengeDone: r() < 0.4,
      ...(carve ? { carve: Math.max(30, carve - Math.round(r() * 12)) } : {})
    },
    updatedAt: Date.now()
  };
  s.achievements = ACHIEVEMENTS.filter((a) => a.progress({ stats: s, days: [], flags: {}, air: {}, crew: [] }) >= 1).map((a) => a.id);
  // the crew games
  const today = friendDay(i, dateKey());
  const huts = resort.pois.filter((p) => p.kind === 'hut');
  s.rides = today.rides;
  s.huts = Object.fromEntries(huts.filter(() => r() < 0.5).map((h) => [h.id, 1 + Math.floor(r() * days)]));
  s.air = r() < 0.7 ? { count: 1 + Math.floor(r() * 8), best: Math.round(250 + r() * 700) } : { count: 0, best: 0 };
  s.bestDay = skiDistance / days + r() * 3000;
  s.today!.avgSpeed = (6 + r() * 4) * skill;
  s.today!.lifts = today.rides.length;
  s.today!.huts = Object.keys(s.huts).slice(0, 1);
  s.today!.air = s.air;
  // a queue a while ago at a couple of lifts, so the queue card has something to show
  const ago = (m: number) => Date.now() - m * 60_000;
  s.today!.waits = [
    { l: 'zettersfeldbahn', t: ago(12 + i * 3), s: 240 + i * 70 },
    { l: i % 2 ? 'steinermandl' : 'faschingalm', t: ago(6 + i * 4), s: i % 2 ? 40 + i * 15 : 520 + i * 40 }
  ];
  return s;
}

export function createDemoBackend(): Backend {
  const saved = load();
  const authCbs = new Set<(m: Member | null) => void>();
  const locCbs = new Set<(l: LiveLocation[]) => void>();
  const statCbs = new Set<(s: MemberStats[]) => void>();
  const meetCbs = new Set<(m: Meetup[]) => void>();

  // ?crew=50 simulates a bigger group (to try the map and the rankings with many people)
  const size = Math.min(200, Number(typeof location !== 'undefined' ? new URLSearchParams(location.search).get('crew') : 0) || FRIENDS.length);
  const names = Array.from({ length: size }, (_, i) => FRIENDS[i] ?? `${FRIENDS[i % FRIENDS.length]} ${Math.floor(i / FRIENDS.length) + 1}`);
  const friends = names.map((name, i) => ({ name, color: AVATAR_COLORS[i % AVATAR_COLORS.length], uid: `demo-${i}` }));
  const friendStats = friends.map((f, i) => fakeStats(i, f.name, f.color));
  const sims = friends.map((_, i) => {
    const g = skier(500 + i, 0.75 + rng(1000 + i)() * 0.5);
    // spread them out over the mountain
    const skip = Math.floor(rng(77 + i)() * 1500);
    for (let k = 0; k < skip; k++) g.next();
    return g;
  });
  let myLoc: LiveLocation | null = null;
  let friendLocs: LiveLocation[] = [];
  const hidden = new Set<number>();

  const tick = () => {
    friendLocs = friends.flatMap((f, i) => {
      // advance a few seconds per tick so movement is visible
      let s: SimState = sims[i].next().value as SimState;
      for (let k = 0; k < 2; k++) s = sims[i].next().value as SimState;
      if (hidden.has(i)) return [];
      return [{ uid: f.uid, name: f.name, color: f.color, lat: s.lat, lng: s.lng, speed: s.speed, activity: s.activity, t: Date.now() }];
    });
    const all = myLoc ? [...friendLocs, myLoc] : friendLocs;
    locCbs.forEach((cb) => cb(all));
  };
  tick();
  setInterval(tick, 3000);

  const emitStats = () => {
    const all = saved.stats ? [...friendStats, saved.stats] : friendStats;
    statCbs.forEach((cb) => cb(all));
  };
  const emitMeetups = () => {
    meetCbs.forEach((cb) => cb(saved.meetups.slice().sort((a, b) => a.at - b.at)));
  };

  // seed one friendly meetup so the feature is discoverable
  if (!saved.meetups.length) {
    const hut = resort.pois.find((p) => /pep+o/i.test(p.name)) ?? resort.pois.find((p) => p.kind === 'hut') ?? resort.pois[0] ?? { name: 'Zettersfeld', pos: resort.center };
    const at = new Date();
    at.setHours(12, 30, 0, 0);
    if (at.getTime() < Date.now()) at.setDate(at.getDate() + 1);
    saved.meetups.push({
      id: 'seed',
      kind: 'meetup',
      by: 'demo-0',
      byName: 'Suze',
      title: t('Lunch together', 'Samen lunchen'),
      place: hut.name,
      lat: hut.pos[0],
      lng: hut.pos[1],
      at: at.getTime(),
      note: t('Kaiserschmarrn for everyone who makes it on time.', 'Kaiserschmarrn voor iedereen die op tijd is.'),
      createdAt: Date.now(),
      rsvp: Object.fromEntries(friends.slice(0, 3).map((f, i) => [f.uid, i === 2 ? 'late' : 'yes']))
    });
    save(saved);
  }

  const me = () => saved.me;

  // ---- evening vote: the friends have voted already, and react when you do ----
  let votes: Vote[] = [];
  const voteCbs = new Set<(v: Vote[]) => void>();
  const emitVotes = () => voteCbs.forEach((cb) => cb(votes));
  // ---- photos live in this browser (IndexedDB) ----
  let photos: Photo[] = [];
  const photoCbs = new Set<(p: Photo[]) => void>();
  let voice: VoiceMsg[] = [];
  const voiceCbs = new Set<(v: VoiceMsg[]) => void>();
  const emitPhotos = () => photoCbs.forEach((cb) => cb(photos));
  void get<Photo[]>('demo.photos').then((p) => {
    photos = p ?? [];
    emitPhotos();
  });
  const savePhotos = () => void set('demo.photos', photos);
  // clips' videos, by id, in this browser too
  let clipData: Record<string, string> = {};
  void get<Record<string, string>>('demo.clips').then((c) => (clipData = c ?? {}));
  const saveClips = () => void set('demo.clips', clipData);

  /** a friend's clip vote: one of that day's clips, if there are any */
  const clipPick = (date: string, r: () => number) => {
    const clips = photos.filter((p) => p.clip && dateKey(p.t) === date);
    return clips.length ? clips[Math.floor(r() * clips.length)].id : undefined;
  };
  const friendVotes = (date: string) => {
    const r = rng(hash(date));
    const pool = [...friends.map((f) => f.uid), 'me'];
    for (const f of friends.slice(0, 4)) {
      const picks = Object.fromEntries(VOTE_CATS.map((c) => [c.id, c.id === 'clip' ? clipPick(date, r) : pool.filter((u) => u !== f.uid)[Math.floor(r() * (pool.length - 1))]]).filter(([, v]) => v));
      votes = votes.filter((v) => !(v.date === date && v.voter === f.uid));
      votes.push({ date, voter: f.uid, picks });
    }
  };
  friendVotes(dateKey());


  // ---- lift status: one demo report so the lift card has something to show ----
  let liftStatus: LiftStatus[] = [{ lift: 'schoberkopfl', date: dateKey(), state: 'closed', by: friends[1].uid, byName: friends[1].name, how: 'report', t: Date.now() - 25 * 60_000 }];
  const liftCbs = new Set<(s: LiftStatus[]) => void>();
  let snow: SnowReport[] = [{ piste: resort.pistes.find((p) => p.difficulty === 'red')?.id ?? '', date: dateKey(), state: 'icy', by: friends[2].uid, byName: friends[2].name, t: Date.now() - 40 * 60_000 }];
  const snowCbs = new Set<(s: SnowReport[]) => void>();

  // ---- fun park: a few jumps from the friends so the park screen isn't empty ----
  let jumps: ParkJump[] = [];
  const jumpCbs = new Set<(j: ParkJump[]) => void>();
  const emitJumps = () => jumpCbs.forEach((cb) => cb(jumps));
  {
    const r = rng(7);
    const today = dateKey();
    const t0 = Date.now() - 50 * 60_000;
    friends.slice(0, 4).forEach((f, i) => {
      for (let k = 0; k < 2 + (i % 2); k++)
        jumps.push({ id: `demo-j-${i}-${k}`, by: f.uid, byName: f.name, color: f.color, t: t0 + (i * 3 + k) * 140_000, date: today, airMs: Math.round(420 + r() * 520 + i * 40), v: 6.5 + r() * 4, deg: i === 3 && k === 1 ? 372 : r() < 0.2 ? 190 : Math.round(r() * 40), kicker: 'M' });
    });
  }

  const myTracks = new Map<string, SharedTrack>();
  const jorisOwn = friendStats[3].rides ?? [];

  return {
    mode: 'demo',
    onAuth(cb) {
      authCbs.add(cb);
      cb(saved.me);
      return () => authCbs.delete(cb);
    },
    async signIn(email) {
      const name = email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      saved.me ??= { uid: 'me', name: name || 'Skier', color: '#7CC4FF' };
      save(saved);
      authCbs.forEach((cb) => cb(saved.me));
    },
    async resetPassword() {
      /* demo mode has no passwords */
    },
    async signUp(_email, _password, name, code, birthYear) {
      if (code.trim().toUpperCase() !== GROUP_CODE.toUpperCase()) throw new Error(`That group code isn't right. Ask the organiser (demo code: ${GROUP_CODE}).`);
      saved.me = { uid: 'me', name: name.trim() || 'Skier', color: '#7CC4FF', birthYear };
      save(saved);
      authCbs.forEach((cb) => cb(saved.me));
    },
    async signOut() {
      saved.me = null;
      save(saved);
      authCbs.forEach((cb) => cb(null));
    },
    async updateProfile(p) {
      if (!saved.me) return;
      Object.assign(saved.me, p);
      // the birth year stays private: only name and colour show up for the crew
      if (saved.stats) Object.assign(saved.stats, { name: saved.me.name, color: saved.me.color, photo: saved.me.photo });
      save(saved);
      authCbs.forEach((cb) => cb({ ...saved.me! }));
      emitStats();
    },
    async publishLocation(loc) {
      myLoc = loc;
    },
    onLocations(cb) {
      locCbs.add(cb);
      cb(myLoc ? [...friendLocs, myLoc] : friendLocs);
      return () => locCbs.delete(cb);
    },
    async publishStats(s) {
      saved.stats = s;
      // Joris tends to hop on the chair right after you
      friendStats[3].rides = [...jorisOwn, ...(s.rides ?? []).filter((_, k) => k % 2 === 0).map((x) => ({ l: x.l, s: x.s + 6000 }))];
      save(saved);
      emitStats();
    },
    onStats(cb) {
      statCbs.add(cb);
      cb(saved.stats ? [...friendStats, saved.stats] : friendStats);
      return () => statCbs.delete(cb);
    },
    async createMeetup(m) {
      const u = me();
      if (!u) return;
      const meetup: Meetup = { ...m, id: crypto.randomUUID(), by: u.uid, byName: u.name, createdAt: Date.now(), rsvp: { [u.uid]: 'yes' } };
      saved.meetups.push(meetup);
      save(saved);
      emitMeetups();
      // friends trickle in with RSVPs
      friends.forEach((f, i) => {
        setTimeout(() => {
          const x = saved.meetups.find((q) => q.id === meetup.id);
          if (!x) return;
          x.rsvp[f.uid] = i === 3 ? 'late' : i === 4 ? 'no' : 'yes';
          save(saved);
          emitMeetups();
        }, 1500 + i * 400);
      });
    },
    async rsvp(id, r) {
      const u = me();
      const m = saved.meetups.find((q) => q.id === id);
      if (!u || !m) return;
      m.rsvp[u.uid] = r;
      save(saved);
      emitMeetups();
    },
    async deleteMeetup(id) {
      saved.meetups = saved.meetups.filter((m) => m.id !== id);
      save(saved);
      emitMeetups();
    },
    onMeetups(cb) {
      meetCbs.add(cb);
      cb(saved.meetups.slice().sort((a, b) => a.at - b.at));
      return () => meetCbs.delete(cb);
    },
    async vote(date, picks) {
      votes = [...votes.filter((v) => !(v.date === date && v.voter === 'me')), { date, voter: 'me', picks }];
      if (!votes.some((v) => v.date === date && v.voter !== 'me')) friendVotes(date);
      emitVotes();
      // Giel votes after seeing yours
      setTimeout(() => {
        const r = rng(hash(date) + 5);
        const pool = [...friends.slice(0, 4).map((f) => f.uid), 'me'];
        votes = votes.filter((v) => !(v.date === date && v.voter === friends[4].uid));
        votes.push({ date, voter: friends[4].uid, picks: Object.fromEntries(VOTE_CATS.map((c) => [c.id, c.id === 'clip' ? clipPick(date, r) : pool[Math.floor(r() * pool.length)]]).filter(([, v]) => v)) });
        emitVotes();
      }, 2500);
    },
    onVotes(cb) {
      voteCbs.add(cb);
      cb(votes);
      return () => voteCbs.delete(cb);
    },
    async addPhoto(p) {
      const u = me();
      if (!u) return;
      photos = [{ ...p, id: crypto.randomUUID(), by: u.uid, byName: u.name, color: u.color }, ...photos];
      savePhotos();
      emitPhotos();
    },
    async deletePhoto(id) {
      const clip = photos.find((p) => p.id === id)?.clip;
      photos = photos.filter((p) => p.id !== id);
      if (clip) {
        delete clipData[clip.id];
        saveClips();
      }
      savePhotos();
      emitPhotos();
    },
    async addClip(video, poster) {
      const u = me();
      if (!u) return;
      const id = crypto.randomUUID();
      clipData[id] = video.data;
      saveClips();
      photos = [{ ...poster, clip: { id, ms: video.ms }, id: crypto.randomUUID(), by: u.uid, byName: u.name, color: u.color }, ...photos];
      savePhotos();
      emitPhotos();
    },
    async getClip(id) {
      return clipData[id] ?? null;
    },
    onPhotos(cb) {
      photoCbs.add(cb);
      cb(photos);
      return () => photoCbs.delete(cb);
    },
    async addVoice(v) {
      const u = me();
      if (!u) return;
      voice = [{ ...v, id: crypto.randomUUID(), by: u.uid, byName: u.name, color: u.color }, ...voice];
      voiceCbs.forEach((cb) => cb(voice));
    },
    async deleteVoice(id) {
      voice = voice.filter((v) => v.id !== id);
      voiceCbs.forEach((cb) => cb(voice));
    },
    onVoice(since, cb) {
      const f = (v: VoiceMsg[]) => cb(v.filter((x) => x.t >= since));
      voiceCbs.add(f);
      f(voice);
      return () => voiceCbs.delete(f);
    },
    async setLiftStatus(st) {
      const u = me();
      if (!u) return;
      liftStatus = [...liftStatus.filter((x) => x.lift !== st.lift), { ...st, by: u.uid, byName: u.name }];
      liftCbs.forEach((cb) => cb(liftStatus));
    },
    onLiftStatus(cb) {
      liftCbs.add(cb);
      cb(liftStatus);
      return () => liftCbs.delete(cb);
    },
    async setSnow(r) {
      const u = me();
      if (!u) return;
      snow = [...snow.filter((x) => x.piste !== r.piste), { ...r, by: u.uid, byName: u.name }];
      snowCbs.forEach((cb) => cb(snow));
    },
    onSnow(cb) {
      snowCbs.add(cb);
      cb(snow);
      return () => snowCbs.delete(cb);
    },
    async addJump(j) {
      const u = me();
      if (!u) return;
      jumps = [...jumps, { ...j, id: crypto.randomUUID(), by: u.uid, byName: u.name, color: u.color }];
      emitJumps();
    },
    onJumps(date, cb) {
      const send = (all: ParkJump[]) => cb(all.filter((j) => j.date === date));
      jumpCbs.add(send);
      send(jumps);
      return () => jumpCbs.delete(send);
    },
    async publishTrack(tr) {
      myTracks.set(tr.date, tr);
    },
    async deleteTrack(date) {
      myTracks.delete(date);
    },
    async getTracks(date) {
      const mine = myTracks.get(date);
      return [...friends.map((f, i) => ({ uid: f.uid, name: f.name, color: f.color, date, flat: friendDay(i, date).flat })), ...(mine ? [mine] : [])];
    },
    async deleteMyData() {
      myLoc = null;
      myTracks.clear();
      jumps = jumps.filter((j) => j.by !== 'me');
      for (const p of photos) if (p.by === 'me' && p.clip) delete clipData[p.clip.id];
      saveClips();
      photos = photos.filter((p) => p.by !== 'me');
      votes = votes.filter((v) => v.voter !== 'me');
      saved.meetups = saved.meetups.filter((m) => m.by !== 'me');
      saved.stats = null;
      saved.me = null;
      save(saved);
      savePhotos();
      emitStats();
      emitMeetups();
      emitPhotos();
      emitVotes();
      emitJumps();
      authCbs.forEach((cb) => cb(null));
    },
    async enablePush() {
      // in the phone apps a web page has no Notification API: ask the phone itself
      if (hasNativePower()) return askNotifications();
      if (!('Notification' in window)) return false;
      return (await Notification.requestPermission()) === 'granted';
    }
  };
}
