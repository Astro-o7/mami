import { resort } from '../../data/resort';
import { rng, skier, type SimState } from '../tracker/sim';
import { ACHIEVEMENTS } from '../achievements';
import { pisteLength } from '../tracker/analyze';
import { dateKey } from '../store';
import { t } from '../i18n';
import { AVATAR_COLORS, GROUP_CODE, type Backend, type LiveLocation, type Meetup, type Member, type MemberStats } from './types';

// Local-only backend: your data lives in this browser, and 5 simulated friends ski around
// Zettersfeld so every screen can be tried before Firebase is set up.

const FRIENDS = ['Sanne', 'Jeroen', 'Lotte', 'Bram', 'Femke'];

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
    const base = { blue: 10, red: 12.5, black: 14, route: 11 }[p.difficulty];
    bestByPiste[p.id] = { speed: base * skill * (0.9 + r() * 0.35), t: Date.now() - Math.floor(r() * days * 86400_000) };
    bestTimeByPiste[p.id] = { ms: Math.round(((pisteLength(p.id) * 0.76) / (bestByPiste[p.id].speed * 0.5)) * 1000), t: bestByPiste[p.id].t };
  }
  const liftCounts: Record<string, number> = {};
  for (const l of resort.lifts) liftCounts[l.id] = Math.floor((runs / resort.lifts.length) * (0.5 + r()));
  const maxSpeed = Math.max(...Object.values(bestByPiste).map((b) => b.speed), 0);
  const skiDistance = runs * (1400 + r() * 600);
  const vertical = runs * (230 + r() * 80);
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
    today: {
      date: dateKey(),
      skiDistance: skiDistance / days,
      vertical: vertical / days,
      maxSpeed: maxSpeed * 0.95,
      runs: Math.round(runs / days),
      firstLift: new Date().setHours(8, 40 + Math.floor(r() * 70), 0, 0),
      lastRun: new Date().setHours(15, 20 + Math.floor(r() * 55), 0, 0),
      liftCounts: Object.fromEntries(Object.entries(liftCounts).map(([k, v]) => [k, Math.round(v / days)])),
      challengeDone: r() < 0.4
    },
    updatedAt: Date.now()
  };
  s.achievements = ACHIEVEMENTS.filter((a) => a.lifetime && a.lifetime(s) >= 1).map((a) => a.id);
  return s;
}

export function createDemoBackend(): Backend {
  const saved = load();
  const authCbs = new Set<(m: Member | null) => void>();
  const locCbs = new Set<(l: LiveLocation[]) => void>();
  const statCbs = new Set<(s: MemberStats[]) => void>();
  const meetCbs = new Set<(m: Meetup[]) => void>();

  const friends = FRIENDS.map((name, i) => ({ name, color: AVATAR_COLORS[i % AVATAR_COLORS.length], uid: `demo-${i}` }));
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
    const hut = resort.pois.find((p) => /pepo/i.test(p.name)) ?? resort.pois.find((p) => p.kind === 'hut') ?? resort.pois[0] ?? { name: 'Zettersfeld', pos: resort.center };
    const at = new Date();
    at.setHours(12, 30, 0, 0);
    if (at.getTime() < Date.now()) at.setDate(at.getDate() + 1);
    saved.meetups.push({
      id: 'seed',
      kind: 'meetup',
      by: 'demo-0',
      byName: 'Sanne',
      title: t('Lunch together', 'Samen lunchen'),
      place: hut.name,
      lat: hut.pos[0],
      lng: hut.pos[1],
      at: at.getTime(),
      note: t('Kaiserschmarrn for everyone who makes it on time!', 'Kaiserschmarrn voor iedereen die op tijd is!'),
      createdAt: Date.now(),
      rsvp: Object.fromEntries(friends.slice(0, 3).map((f, i) => [f.uid, i === 2 ? 'late' : 'yes']))
    });
    save(saved);
  }

  const me = () => saved.me;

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
    async signUp(_email, _password, name, code) {
      if (code.trim().toUpperCase() !== GROUP_CODE.toUpperCase()) throw new Error(`That group code isn't right. Ask the organiser (demo code: ${GROUP_CODE}).`);
      saved.me = { uid: 'me', name: name.trim() || 'Skier', color: '#7CC4FF' };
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
      if (saved.stats) Object.assign(saved.stats, p);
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
    async enablePush() {
      if (!('Notification' in window)) return false;
      return (await Notification.requestPermission()) === 'granted';
    }
  };
}
