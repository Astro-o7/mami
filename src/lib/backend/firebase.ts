import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  updateProfile as fbUpdateProfile,
  browserLocalPersistence,
  setPersistence
} from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  addDoc,
  setDoc,
  updateDoc,
  getDocs,
  query,
  where
} from 'firebase/firestore';
import { AVATAR_COLORS, GROUP_CODE, type Backend, type LiveLocation, type Meetup, type LiftStatus, type Member, type MemberStats, type ParkJump, type Photo, type SharedTrack, type Vote } from './types';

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

export function createFirebaseBackend(): Backend {
  const env = import.meta.env;
  const config = {
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: env.VITE_FIREBASE_APP_ID
  };
  const app = initializeApp(config);
  const auth = getAuth(app);
  void setPersistence(auth, browserLocalPersistence);
  // offline cache: the mountain has dead spots, writes queue up and sync later
  const db = initializeFirestore(app, { localCache: persistentLocalCache(), ignoreUndefinedProperties: true });
  let me: Member | null = null;
  let authCb: ((m: Member | null) => void) | null = null;
  let signingUp = false;
  const logErr = (what: string) => (e: Error) => console.warn(`Mami: ${what} listener failed`, e);

  const requireMe = () => {
    if (!me) throw new Error('Not signed in');
    return me;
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
        const snap = await getDoc(doc(db, 'members', u.uid));
        if (!snap.exists()) {
          me = null;
          cb(null);
          return;
        }
        const data = snap.data() as Partial<Member> | undefined;
        me = { uid: u.uid, name: data?.name ?? u.displayName ?? 'Skier', color: data?.color ?? AVATAR_COLORS[0], birthYear: data?.birthYear, admin: data?.admin === true, photo: data?.photo };
        cb(me);
      });
    },
    async signIn(email, password) {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    },
    async signUp(email, password, name, code, birthYear) {
      if (code.trim().toUpperCase() !== GROUP_CODE.toUpperCase()) throw new Error("That group code isn't right — ask the organiser.");
      signingUp = true;
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const color = AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
        await fbUpdateProfile(cred.user, { displayName: name.trim() });
        await setDoc(doc(db, 'members', cred.user.uid), { uid: cred.user.uid, name: name.trim(), color, code: code.trim().toUpperCase(), joinedAt: Date.now(), ...(birthYear ? { birthYear } : {}) });
        me = { uid: cred.user.uid, name: name.trim(), color, birthYear };
      } finally {
        signingUp = false;
      }
      authCb?.(me);
    },
    async signOut() {
      await fbSignOut(auth);
    },
    async updateProfile(p) {
      const u = requireMe();
      // a removed photo is stored as null so the field really goes away
      await updateDoc(doc(db, 'members', u.uid), { ...p, ...('photo' in p && !p.photo ? { photo: null } : {}) });
      me = { ...u, ...p };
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
        cb(s.docs.map((d) => d.data() as LiveLocation).filter((l) => l.t > cutoff));
      }, logErr('locations'));
    },
    async publishStats(s: MemberStats) {
      await setDoc(doc(db, 'stats', requireMe().uid), s);
    },
    onStats(cb) {
      return onSnapshot(collection(db, 'stats'), (s) => cb(s.docs.map((d) => d.data() as MemberStats)), logErr('stats'));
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
    async enablePush() {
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
