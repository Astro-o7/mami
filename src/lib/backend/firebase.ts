import { askNotifications, hasNativePower, isNative } from '../power';
import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  inMemoryPersistence,
  onAuthStateChanged,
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
import { WRONG_CODE } from './codes';
import { AVATAR_COLORS, type Backend, type LiveLocation, type Meetup, type LiftStatus, type Member, type MemberStats, type ParkJump, type Photo, type SharedTrack, type Vote } from './types';

// Firestore layout (see firestore.rules):
//   members/{uid}   profile + FCM tokens
//   live/{uid}      latest position (deleted when tracking stops or ghost mode is on)
//   stats/{uid}     lifetime + today stats for leaderboards
//   meetups/{id}    meetup / SOS broadcasts, RSVPs in a map
//   votes/{date_uid}  evening vote (crash / style / MVP of the day)
//   photos/{id}     crew photo wall, small JPEGs inline
//   tracks/{date_uid} downsampled day track for the 3D crew replay
//   jumps/{id}      fun park jumps (airtime, speed, rotation)
//   lifts/{liftId}  today's lift status from the crew (closed, stopped, long queue)

export interface FirebaseOptions {
  /** the web app config; from the VITE_FIREBASE_* variables when left out */
  config?: Record<string, string | undefined>;
  /** talk to the local emulators instead of the real project (development and the tests) */
  emulator?: { host: string; firestore: number; auth: number };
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
    appId: env.VITE_FIREBASE_APP_ID
  };
  const app = initializeApp(config, opts.name ?? '[DEFAULT]');
  // In the phone apps the page runs from capacitor://localhost: getAuth() also loads the helper
  // for Google/popup sign-in (an iframe from the auth domain), which hangs there. Email and
  // password need none of that, so the apps start Auth with only on-device storage.
  const auth = isNative() && !opts.memory ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
  if (!isNative() || opts.memory) void setPersistence(auth, opts.memory ? inMemoryPersistence : browserLocalPersistence).catch(() => {});
  // offline cache: the mountain has dead spots, writes queue up and sync later
  const db = initializeFirestore(app, { localCache: opts.memory ? memoryLocalCache() : persistentLocalCache(), ignoreUndefinedProperties: true });
  const emu = opts.emulator ?? (env.VITE_FIREBASE_EMULATOR ? { host: String(env.VITE_FIREBASE_EMULATOR) === '1' ? '127.0.0.1' : String(env.VITE_FIREBASE_EMULATOR), firestore: 8080, auth: 9099 } : null);
  if (emu) {
    connectFirestoreEmulator(db, emu.host, emu.firestore);
    connectAuthEmulator(auth, `http://${emu.host}:${emu.auth}`, { disableWarnings: true });
  }
  let me: Member | null = null;
  let authCb: ((m: Member | null) => void) | null = null;
  let signingUp = false;
  const logErr = (what: string) => (e: Error) => console.warn(`Mami: ${what} listener failed`, e);

  const requireMe = () => {
    if (!me) throw new Error('Not signed in');
    return me;
  };

  const memberRef = (uid: string) => doc(db, 'members', uid);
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
    return snap.exists() ? toMember(u, snap.data() as Partial<Member>) : null;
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
        me = { uid: user.uid, name: clean, color, birthYear };
      } finally {
        signingUp = false;
      }
      authCb?.(me);
    },
    async signOut() {
      // nobody should stay on the map after signing out
      if (me) await deleteDoc(doc(db, 'live', me.uid)).catch(() => {});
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
      if (loc) await setDoc(doc(db, 'live', u.uid), loc);
      else await deleteDoc(doc(db, 'live', u.uid));
    },
    onLocations(cb) {
      return onSnapshot(collection(db, 'live'), (s) => {
        // hide anyone whose last update is older than 30 min — they've gone home
        const cutoff = Date.now() - 30 * 60_000;
        // who it is comes from the document's id, never from what's written inside
        cb(s.docs.map((d) => ({ ...(d.data() as LiveLocation), uid: d.id })).filter((l) => l.t > cutoff));
      }, logErr('locations'));
    },
    async publishStats(s: MemberStats) {
      await setDoc(doc(db, 'stats', requireMe().uid), s);
    },
    onStats(cb) {
      return onSnapshot(collection(db, 'stats'), (s) => cb(s.docs.map((d) => ({ ...(d.data() as MemberStats), uid: d.id }))), logErr('stats'));
    },
    async createMeetup(m) {
      const u = requireMe();
      await addDoc(collection(db, 'meetups'), { ...m, by: u.uid, byName: u.name, createdAt: Date.now(), rsvp: { [u.uid]: 'yes' } });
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
      await deleteDoc(doc(db, 'photos', id));
    },
    onPhotos(cb) {
      return onSnapshot(collection(db, 'photos'), (s) => cb(s.docs.map((d) => ({ ...(d.data() as Omit<Photo, 'id'>), id: d.id })).sort((a, b) => b.t - a.t)), logErr('photos'));
    },
    async setLiftStatus(st) {
      const u = requireMe();
      await setDoc(doc(db, 'lifts', st.lift), { ...st, by: u.uid, byName: u.name });
    },
    onLiftStatus(cb) {
      return onSnapshot(collection(db, 'lifts'), (s) => cb(s.docs.map((d) => d.data() as LiftStatus)), logErr('lifts'));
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
    async getTracks(date) {
      const s = await getDocs(query(collection(db, 'tracks'), where('date', '==', date)));
      return s.docs.map((d) => d.data() as SharedTrack);
    },
    async deleteMyData() {
      const u = requireMe();
      const mine = async (col: string, field: string) => (await getDocs(query(collection(db, col), where(field, '==', u.uid)))).docs.map((d) => d.ref);
      const refs = [doc(db, 'live', u.uid), doc(db, 'stats', u.uid), ...(await mine('tracks', 'uid')), ...(await mine('jumps', 'by')), ...(await mine('photos', 'by')), ...(await mine('votes', 'voter')), ...(await mine('meetups', 'by'))];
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
      const vapidKey = env.VITE_FIREBASE_VAPID_KEY;
      if (!vapidKey) return true; // foreground notifications still work
      try {
        const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
        if (!(await isSupported())) return true;
        const reg = await navigator.serviceWorker.register(`/firebase-messaging-sw.js?config=${encodeURIComponent(JSON.stringify(config))}`, { scope: '/firebase-cloud-messaging-push-scope' });
        const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: reg });
        if (token) await updateDoc(doc(db, 'members', requireMe().uid), { fcmTokens: arrayUnion(token) });
      } catch (e) {
        console.warn('Push registration failed', e);
      }
      return true;
    }
  };
}
