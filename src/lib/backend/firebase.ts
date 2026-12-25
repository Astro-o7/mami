import { askNotifications, hasNativePower, isNative } from '../power';
import { lang } from '../i18n';
import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  inMemoryPersistence,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  updateProfile as fbUpdateProfile,
  browserLocalPersistence,
  setPersistence,
  type User
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  addDoc,
  setDoc,
  updateDoc,
  getDocs,
  query,
  where
} from 'firebase/firestore';
import { connectDatabaseEmulator, getDatabase, onValue, ref, remove, set as rtSet, update as rtUpdate } from 'firebase/database';
import { WRONG_CODE } from './codes';
import { AVATAR_COLORS, type Backend, type LiveLocation, type Meetup, type LiftStatus, type Member, type SnowReport, type MemberStats, type ParkJump, type Photo, type Clip, type SharedTrack, type VoiceMsg, type Vote } from './types';

// Firestore layout (see firestore.rules):
//   members/{uid}   profile + FCM tokens
//   live/{uid}      latest position (deleted when tracking stops or ghost mode is on)
//   stats/{uid}     lifetime + today stats for leaderboards
//   meetups/{id}    meetup / SOS broadcasts, RSVPs in a map
//   votes/{date_uid}  evening vote (crash / style / MVP of the day)
//   photos/{id}     crew photo wall, small JPEGs inline (a clip's poster too)
//   clips/{id}      a clip's video (≤ 5 s, ~360p), fetched only when tapped
//   voice/{id}      walkie-talkie messages, 8 kHz WAV inline
//   tracks/{date_uid} downsampled day track for the 3D crew replay
//   jumps/{id}      fun park jumps (airtime, speed, rotation)
//   lifts/{liftId}  today's lift status from the crew (closed, stopped, long queue)

export interface FirebaseOptions {
  /** the web app config; from the VITE_FIREBASE_* variables when left out */
  config?: Record<string, string | undefined>;
  /** talk to the local emulators instead of the real project (development and the tests) */
  emulator?: { host: string; firestore: number; auth: number; database?: number };
  /** no browser storage (tests under Node): keep the session and the cache in memory */
  memory?: boolean;
  /** a second, third… app in one process, each with its own signed-in user (the tests) */
  name?: string;
}


export function createFirebaseBackend(opts: FirebaseOptions = {}): Backend {
  const env = import.meta.env ?? {};
  const config = opts.config ?? {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID,
    databaseURL: env.VITE_FIREBASE_DATABASE_URL
  };
  // the Realtime Database's address: from the config, or the default one for the project
  if (!config.databaseURL) config.databaseURL = `https://${config.projectId}-default-rtdb.firebaseio.com`;
  const app = initializeApp(config, opts.name ?? '[DEFAULT]');
  // In the phone apps the page runs from capacitor://localhost: getAuth() also loads the helper
  // for Google/popup sign-in (an iframe from the auth domain), which hangs there. Email and
  // password need none of that, so the apps start Auth with only on-device storage.
  const auth = isNative() && !opts.memory ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
  if (!isNative() || opts.memory) void setPersistence(auth, opts.memory ? inMemoryPersistence : browserLocalPersistence).catch(() => {});
  // offline cache: the mountain has dead spots, writes queue up and sync later
  const db = initializeFirestore(app, { localCache: opts.memory ? memoryLocalCache() : persistentLocalCache(), ignoreUndefinedProperties: true });
  // Live positions and the stats behind the rankings go to the Realtime Database: they change all
  // day and every change goes to the whole crew. Firestore counts each of those deliveries as a
  // read (50 phones: millions a day); the Realtime Database only counts the bytes, which keeps a
  // group of 50 inside the free plan. Everything else stays in Firestore.
  const rtdb = getDatabase(app);
  const emu = opts.emulator ?? (env.VITE_FIREBASE_EMULATOR ? { host: String(env.VITE_FIREBASE_EMULATOR) === '1' ? '127.0.0.1' : String(env.VITE_FIREBASE_EMULATOR), firestore: 8080, auth: 9099, database: 9000 } : null);
  if (emu) {
    connectFirestoreEmulator(db, emu.host, emu.firestore);
    connectAuthEmulator(auth, `http://${emu.host}:${emu.auth}`, { disableWarnings: true });
    connectDatabaseEmulator(rtdb, emu.host, emu.database ?? 9000);
  }
  let me: Member | null = null;
  let authCb: ((m: Member | null) => void) | null = null;
  let signingUp = false;
  const logErr = (what: string) => (e: Error) => console.warn(`Mami: ${what} listener failed`, e);

  /**
   * Asks the website's push function to buzz the rest of the group about a new meetup or SOS
   * (api/notify.js on Vercel). Also from the phone apps, so their meetups reach the web users.
   */
  async function pushToGroup(meetupId: string) {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      if (!idToken) return;
      const site = isNative() ? String(env.VITE_MAMI_SITE || 'https://mami-tracker.vercel.app') : '';
      await fetch(`${site}/api/notify`, { method: 'POST', headers: { authorization: `Bearer ${idToken}`, 'content-type': 'application/json' }, body: JSON.stringify({ meetupId }) });
    } catch {
      /* offline, or a local test without the function: the crew still sees it in the app */
    }
  }
  const requireMe = () => {
    if (!me) throw new Error('Not signed in');
    return me;
  };

  const memberRef = (uid: string) => doc(db, 'members', uid);
  /**
   * The Realtime Database can't look into Firestore, so membership is marked there too: the group
   * code you joined with (its rules compare it with config/code). Written at sign-up, and at sign-in
   * for anyone who joined before the live data moved there. Reading and writing live data waits
   * for it.
   */
  let rtMember: Promise<void> = Promise.resolve();
  const markMember = (uid: string, code: string | undefined) => {
    rtMember = code ? rtSet(ref(rtdb, `members/${uid}`), { code }).catch((e) => console.warn('Mami: could not join the live map', e)) : Promise.resolve();
    return rtMember;
  };
  /** A live listener on the Realtime Database, started once membership is marked. */
  const listen = (path: string, onData: (v: unknown) => void, what: string) => {
    let off: (() => void) | null = null;
    let stopped = false;
    void rtMember.then(() => {
      if (!stopped) off = onValue(ref(rtdb, path), (snap) => onData(snap.val()), logErr(what));
    });
    return () => {
      stopped = true;
      off?.();
    };
  };
  // what was last sent of your stats: later sends only carry what changed, so the crew downloads
  // a few hundred bytes instead of the whole record
  let sentStats: Record<string, string> | null = null;
  const toMember = (u: User, d: Partial<Member> | undefined): Member => ({
    uid: u.uid,
    name: d?.name ?? u.displayName ?? 'Skier',
    color: d?.color ?? AVATAR_COLORS[0],
    birthYear: d?.birthYear,
    admin: d?.admin === true,
    photo: d?.photo ?? undefined
  });
  /** Your own profile, or null when you have an account but never got into the group. */
  const loadMember = async (u: User): Promise<Member | null> => {
    const snap = await getDoc(memberRef(u.uid));
    if (!snap.exists()) return null;
    void markMember(u.uid, (snap.data() as { code?: string }).code);
    return toMember(u, snap.data() as Partial<Member>);
  };

  return {
    mode: 'firebase',
    onAuth(cb) {
      authCb = cb;
      return onAuthStateChanged(auth, async (u) => {
        if (!u) {
          me = null;
          cb(null);
          return;
        }
        // during sign-up the profile doc doesn't exist yet; signUp() emits once it does
        if (signingUp) return;
        try {
          me = await loadMember(u);
        } catch (e) {
          // no reception at start-up: Firestore's cache usually answers; if not, stay signed out
          // on screen rather than half signed in (the next start tries again)
          console.warn('Mami: could not load your profile', e);
          me = null;
        }
        cb(me);
      });
    },
    async signIn(email, password) {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },
    async resetPassword(email) {
      auth.languageCode = lang() === 'nl' ? 'nl' : 'en';
      try {
        await sendPasswordResetEmail(auth, email.trim());
      } catch (e) {
        // the same answer for an address without an account: the screen shouldn't tell who's in the group
        if ((e as { code?: string }).code !== 'auth/user-not-found') throw e;
      }
    },
    /**
     * Makes the account and then the profile. The group code is checked by the server when the
     * profile is written (see firestore.rules), so it isn't in the app. A wrong code leaves an
     * account without a profile; trying again with the right code picks that account up.
     */
    async signUp(email, password, name, code, birthYear) {
      signingUp = true;
      try {
        let user: User;
        try {
          user = (await createUserWithEmailAndPassword(auth, email.trim(), password)).user;
        } catch (e) {
          if ((e as { code?: string }).code !== 'auth/email-already-in-use') throw e;
          // an earlier try got as far as the account (wrong code, or the connection dropped)
          user = (await signInWithEmailAndPassword(auth, email.trim(), password)).user;
          const existing = await loadMember(user).catch(() => null);
          if (existing) {
            me = existing; // already in the group: this is just signing in
            authCb?.(me);
            return;
          }
        }
        const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
        const clean = name.trim().slice(0, 40);
        try {
          await setDoc(memberRef(user.uid), { uid: user.uid, name: clean, color, code: code.trim().toUpperCase(), joinedAt: Date.now(), ...(birthYear ? { birthYear } : {}) });
        } catch (e) {
          await fbSignOut(auth).catch(() => {});
          if ((e as { code?: string }).code === 'permission-denied') throw new Error(WRONG_CODE);
          throw e;
        }
        await fbUpdateProfile(user, { displayName: clean }).catch(() => {});
        await markMember(user.uid, code.trim().toUpperCase());
        me = { uid: user.uid, name: clean, color, birthYear };
      } finally {
        signingUp = false;
      }
      authCb?.(me);
    },
    async signOut() {
      // nobody should stay on the map after signing out
      if (me) await remove(ref(rtdb, `live/${me.uid}`)).catch(() => {});
      sentStats = null;
      await fbSignOut(auth);
    },
    async updateProfile(p) {
      const u = requireMe();
      // a removed photo is stored as null so the field really goes away
      const patch: Record<string, string | number | null> = {};
      if (p.name != null) patch.name = p.name.trim().slice(0, 40) || u.name;
      if (p.color != null) patch.color = p.color;
      if (p.birthYear != null) patch.birthYear = p.birthYear;
      if ('photo' in p) patch.photo = p.photo || null;
      await updateDoc(memberRef(u.uid), patch);
      me = { ...u, ...p, ...(patch.name ? { name: patch.name as string } : {}) };
    },
    async publishLocation(loc) {
      const u = requireMe();
      await rtMember;
      if (loc) await rtSet(ref(rtdb, `live/${u.uid}`), plain(loc));
      else await remove(ref(rtdb, `live/${u.uid}`));
    },
    onLocations(cb) {
      return listen('live', (v) => {
        // hide anyone whose last update is older than 30 min — they've gone home
        const cutoff = Date.now() - 30 * 60_000;
        // who it is comes from the key, never from what's written inside
        const all = Object.entries((v ?? {}) as Record<string, LiveLocation>).map(([uid, l]) => ({ ...l, uid }));
        cb(all.filter((l) => l.t > cutoff));
      }, 'locations');
    },
    async publishStats(s: MemberStats) {
      const uid = requireMe().uid;
      await rtMember;
      const next = plain(s) as unknown as Record<string, unknown>;
      const now: Record<string, string> = {};
      for (const [k, v] of Object.entries(next)) now[k] = JSON.stringify(v);
      if (!sentStats) {
        await rtSet(ref(rtdb, `stats/${uid}`), next);
      } else {
        const patch: Record<string, unknown> = {};
        for (const k of new Set([...Object.keys(now), ...Object.keys(sentStats)])) if (now[k] !== sentStats[k]) patch[k] = k in next ? next[k] : null;
        if (!Object.keys(patch).length) return;
        await rtUpdate(ref(rtdb, `stats/${uid}`), patch);
      }
      sentStats = now;
    },
    onStats(cb) {
      return listen('stats', (v) => cb(Object.entries((v ?? {}) as Record<string, MemberStats>).map(([uid, s]) => fromLive(s, uid))), 'stats');
    },
    async createMeetup(m) {
      const u = requireMe();
      const r = await addDoc(collection(db, 'meetups'), { ...m, by: u.uid, byName: u.name, createdAt: Date.now(), rsvp: { [u.uid]: 'yes' } });
      void pushToGroup(r.id);
    },
    async rsvp(id, r) {
      await updateDoc(doc(db, 'meetups', id), { [`rsvp.${requireMe().uid}`]: r });
    },
    async deleteMeetup(id) {
      await deleteDoc(doc(db, 'meetups', id));
    },
    onMeetups(cb) {
      return onSnapshot(collection(db, 'meetups'), (s) =>
        cb(s.docs.map((d) => ({ ...(d.data() as Omit<Meetup, 'id'>), id: d.id })).sort((a, b) => a.at - b.at)), logErr('meetups')
      );
    },
    async vote(date, picks) {
      const u = requireMe();
      const v: Vote = { date, voter: u.uid, picks };
      await setDoc(doc(db, 'votes', `${date}_${u.uid}`), v);
    },
    onVotes(cb) {
      return onSnapshot(collection(db, 'votes'), (s) => cb(s.docs.map((d) => d.data() as Vote)), logErr('votes'));
    },
    async addPhoto(p) {
      const u = requireMe();
      await addDoc(collection(db, 'photos'), { ...p, by: u.uid, byName: u.name, color: u.color });
    },
    async deletePhoto(id) {
      const p = await getDoc(doc(db, 'photos', id));
      const clip = (p.data() as Photo | undefined)?.clip;
      await deleteDoc(doc(db, 'photos', id));
      if (clip) await deleteDoc(doc(db, 'clips', clip.id)).catch(() => {});
    },
    async addClip(video, poster) {
      const u = requireMe();
      const c = await addDoc(collection(db, 'clips'), { by: u.uid, t: poster.t, ms: video.ms, data: video.data });
      await addDoc(collection(db, 'photos'), { ...poster, clip: { id: c.id, ms: video.ms }, by: u.uid, byName: u.name, color: u.color });
    },
    async getClip(id) {
      const c = await getDoc(doc(db, 'clips', id));
      return (c.data() as Clip | undefined)?.data ?? null;
    },
    onPhotos(cb) {
      return onSnapshot(collection(db, 'photos'), (s) => cb(s.docs.map((d) => ({ ...(d.data() as Omit<Photo, 'id'>), id: d.id })).sort((a, b) => b.t - a.t)), logErr('photos'));
    },
    async addVoice(v) {
      const u = requireMe();
      await addDoc(collection(db, 'voice'), { ...v, by: u.uid, byName: u.name, color: u.color });
    },
    async deleteVoice(id) {
      await deleteDoc(doc(db, 'voice', id));
    },
    onVoice(since, cb) {
      return onSnapshot(query(collection(db, 'voice'), where('t', '>=', since)), (s) => cb(s.docs.map((d) => ({ ...(d.data() as Omit<VoiceMsg, 'id'>), id: d.id })).sort((a, b) => b.t - a.t)), logErr('voice'));
    },
    async setLiftStatus(st) {
      const u = requireMe();
      await setDoc(doc(db, 'lifts', st.lift), { ...st, by: u.uid, byName: u.name });
    },
    onLiftStatus(cb) {
      return onSnapshot(collection(db, 'lifts'), (s) => cb(s.docs.map((d) => d.data() as LiftStatus)), logErr('lifts'));
    },
    async setSnow(r) {
      const u = requireMe();
      await setDoc(doc(db, 'snow', r.piste), { ...r, by: u.uid, byName: u.name });
    },
    onSnow(cb) {
      return onSnapshot(collection(db, 'snow'), (s) => cb(s.docs.map((d) => d.data() as SnowReport)), logErr('snow'));
    },
    async addJump(j) {
      const u = requireMe();
      await addDoc(collection(db, 'jumps'), { ...j, by: u.uid, byName: u.name, color: u.color });
    },
    onJumps(date, cb) {
      return onSnapshot(query(collection(db, 'jumps'), where('date', '==', date)), (s) => cb(s.docs.map((d) => ({ ...(d.data() as Omit<ParkJump, 'id'>), id: d.id })).sort((a, b) => a.t - b.t)), logErr('jumps'));
    },
    async publishTrack(tr) {
      await setDoc(doc(db, 'tracks', `${tr.date}_${requireMe().uid}`), tr);
    },
    async deleteTrack(date) {
      await deleteDoc(doc(db, 'tracks', `${date}_${requireMe().uid}`));
    },
    async getTracks(date) {
      const s = await getDocs(query(collection(db, 'tracks'), where('date', '==', date)));
      return s.docs.map((d) => d.data() as SharedTrack);
    },
    async deleteMyData() {
      const u = requireMe();
      const mine = async (col: string, field: string) => (await getDocs(query(collection(db, col), where(field, '==', u.uid)))).docs.map((d) => d.ref);
      // the live map and the rankings first, the membership mark last (the others need it)
      await remove(ref(rtdb, `live/${u.uid}`)).catch(() => {});
      await remove(ref(rtdb, `stats/${u.uid}`)).catch(() => {});
      await remove(ref(rtdb, `members/${u.uid}`)).catch(() => {});
      sentStats = null;
      const refs = [doc(db, 'live', u.uid), doc(db, 'stats', u.uid), ...(await mine('tracks', 'uid')), ...(await mine('jumps', 'by')), ...(await mine('photos', 'by')), ...(await mine('clips', 'by')), ...(await mine('voice', 'by')), ...(await mine('votes', 'voter')), ...(await mine('meetups', 'by'))];
      for (const r of refs) await deleteDoc(r);
      await deleteDoc(memberRef(u.uid));
      me = null;
      await fbSignOut(auth);
    },
    async enablePush() {
      // in the phone apps a web page has no Notification API: ask the phone itself
      if (hasNativePower()) return askNotifications();
      if (!('Notification' in window) || !('serviceWorker' in navigator)) return false;
      if ((await Notification.requestPermission()) !== 'granted') return false;
      // the project's own key when there is one (Chrome wants it); Safari also takes Firebase's default
      const vapidKey = env.VITE_FIREBASE_VAPID_KEY || undefined;
      try {
        const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
        if (!(await isSupported())) return true; // notifications while Mami is open still work
        const reg = await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/firebase-cloud-messaging-push-scope' });
        const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: reg });
        if (token) await updateDoc(doc(db, 'members', requireMe().uid), { fcmTokens: arrayUnion(token) });
      } catch (e) {
        console.warn('Push registration failed', e);
      }
      return true;
    }
  };
}

/** Without undefined values (the Realtime Database refuses them). */
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** The Realtime Database drops empty maps and lists and may hand lists back as objects. */
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v as Record<string, T>) : []);
function fromLive(s: MemberStats, uid: string): MemberStats {
  return {
    ...s,
    uid,
    pisteCounts: s.pisteCounts ?? {},
    liftCounts: s.liftCounts ?? {},
    bestByPiste: s.bestByPiste ?? {},
    bestTimeByPiste: s.bestTimeByPiste ?? {},
    achievements: list<string>(s.achievements),
    rides: list<{ l: string; s: number }>(s.rides),
    huts: s.huts ?? {},
    ...(s.today ? { today: { ...s.today, liftCounts: s.today.liftCounts ?? {}, huts: list<string>(s.today.huts), waits: list<{ l: string; t: number; s: number }>(s.today.waits) } } : {})
  };
}
