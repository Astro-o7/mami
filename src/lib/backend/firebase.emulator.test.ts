// The real Firebase backend against the local Firestore and Auth emulators, with the real
// security rules. Runs only when the emulators are up (see `npm run test:firebase`); skipped
// otherwise, so the normal test run needs no Java or network.
import { describe, expect, it, beforeAll } from 'vitest';
import { getApp } from 'firebase/app';
import { deleteDoc, doc, getDoc, getFirestore, setDoc, updateDoc } from 'firebase/firestore';
import { get, getDatabase, ref, remove, set } from 'firebase/database';
import { createFirebaseBackend } from './firebase';
import { WRONG_CODE } from './codes';
import type { Backend, LiveLocation, Member, MemberStats } from './types';

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT = process.env.GCLOUD_PROJECT || 'demo-mami';
const CODE = 'SNOWHAPPY';
const run = HOST ? describe : describe.skip;

const config = { apiKey: 'fake-key', authDomain: `${PROJECT}.firebaseapp.com`, projectId: PROJECT, appId: '1:1:web:1' };
let n = 0;
/** A person with their own app instance and signed-in session. */
async function person(name: string, code = CODE): Promise<{ b: Backend; me: Member; app: string }> {
  const app = `p${++n}-${Date.now()}`;
  const b = createFirebaseBackend({ config, emulator: { host: '127.0.0.1', firestore: 8080, auth: 9099, database: 9000 }, memory: true, name: app });
  let me: Member | null = null;
  b.onAuth((m) => (me = m));
  await b.signUp(`${app}@test.mami`, 'secret123', name, code, 2004);
  await until(() => !!me);
  return { b, me: me!, app };
}
const db = (app: string) => getFirestore(getApp(app));
// live positions and stats are in the Realtime Database (see database.rules.json)
const rtdb = (app: string) => getDatabase(getApp(app));
const rset = (app: string, path: string, v: unknown) => set(ref(rtdb(app), path), v);
const rhas = async (app: string, path: string) => (await get(ref(rtdb(app), path))).exists();
async function until(ok: () => boolean, ms = 5000) {
  const t0 = Date.now();
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 25));
  }
}
const denied = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    // Firestore says 'permission-denied', the Realtime Database 'PERMISSION_DENIED'
    return /^permission[-_ ]denied$/i.test(String((e as { code?: string }).code ?? (e as Error).message?.split(':')[0]));
  }
  return false;
};

const stats = (me: Member, over: Partial<MemberStats> = {}): MemberStats => ({
  uid: me.uid, name: me.name, color: me.color, days: 1, skiDistance: 30000, liftDistance: 20000, vertical: 5000, maxSpeed: 20, runs: 20, skiTime: 3600000,
  pisteCounts: {}, liftCounts: {}, bestByPiste: {}, achievements: [], updatedAt: Date.now(), ...over
});
const loc = (me: Member, over: Partial<LiveLocation> = {}): LiveLocation => ({ uid: me.uid, name: me.name, color: me.color, lat: 46.87, lng: 12.79, speed: 10, activity: 'ski', t: Date.now(), ...over });

run('Firebase backend with the real security rules', () => {
  beforeAll(async () => {
    // the organiser sets the group code (the emulator lets the "owner" token past the rules)
    const r = await fetch(`http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents/config/group`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { code: { stringValue: CODE } } })
    });
    expect(r.ok).toBe(true);
    // the Realtime Database's own copy of the code (its rules can't look into Firestore)
    const rt = await fetch(`http://127.0.0.1:9000/config/code.json?ns=${PROJECT}-default-rtdb`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify(CODE) });
    expect(rt.ok).toBe(true);
  });

  it('joins with the right code, refuses a wrong one, and a retry with the right code works', async () => {
    const app = `wrong-${Date.now()}`;
    const b = createFirebaseBackend({ config, emulator: { host: '127.0.0.1', firestore: 8080, auth: 9099, database: 9000 }, memory: true, name: app });
    let me: Member | null = null;
    b.onAuth((m) => (me = m));
    await expect(b.signUp(`${app}@test.mami`, 'secret123', 'Mallory', 'GUESS', 2000)).rejects.toThrow(WRONG_CODE);
    expect(me).toBeNull();
    await b.signUp(`${app}@test.mami`, 'secret123', 'Mallory', CODE.toLowerCase(), 2000); // same account, now the right code
    await until(() => !!me);
    expect(me!.name).toBe('Mallory');
  });

  it('keeps profiles private: nobody reads your birth year, and you cannot make yourself admin', async () => {
    const a = await person('Anna');
    const bo = await person('Bo');
    expect((await getDoc(doc(db(a.app), 'members', a.me.uid))).data()?.birthYear).toBe(2004);
    expect(await denied(getDoc(doc(db(bo.app), 'members', a.me.uid)))).toBe(true);
    expect(await denied(updateDoc(doc(db(a.app), 'members', a.me.uid), { admin: true }))).toBe(true);
    await a.b.updateProfile({ name: '  Anna B  ', color: '#FF8FA3' });
    expect((await getDoc(doc(db(a.app), 'members', a.me.uid))).data()?.name).toBe('Anna B');
  });

  it('only lets you post your own position, and shows it to the crew with the right identity', async () => {
    const a = await person('Cas');
    const bo = await person('Dewi');
    await a.b.publishLocation(loc(a.me));
    // Dewi tries to post a position as Cas, and to move Cas's dot
    expect(await denied(rset(bo.app, `live/${a.me.uid}`, loc(a.me, { lat: 46.0 })))).toBe(true);
    // and to put his own position under Cas's name and uid inside his entry
    expect(await denied(rset(bo.app, `live/${bo.me.uid}`, loc(a.me)))).toBe(true);
    // and to slip something else in
    expect(await denied(rset(bo.app, `live/${bo.me.uid}`, { ...loc(bo.me), html: '<img onerror=x>' }))).toBe(true);
    // nonsense is refused: a speed nobody skis, a time far in the future
    expect(await denied(bo.b.publishLocation(loc(bo.me, { speed: 120 })))).toBe(true);
    expect(await denied(bo.b.publishLocation(loc(bo.me, { t: Date.now() + 3600_000 })))).toBe(true);
    await bo.b.publishLocation(loc(bo.me));
    let seen: LiveLocation[] = [];
    const off = bo.b.onLocations((l) => (seen = l));
    await until(() => seen.some((x) => x.uid === a.me.uid) && seen.some((x) => x.uid === bo.me.uid));
    off();
    // switching sharing off takes the dot away
    await a.b.publishLocation(null);
    expect(await rhas(bo.app, `live/${a.me.uid}`)).toBe(false);
  });

  it('keeps the rankings honest: no records for someone else, no impossible speeds', async () => {
    const a = await person('Eef');
    const bo = await person('Fenna');
    await a.b.publishStats(stats(a.me));
    expect(await denied(bo.b.publishStats(stats(a.me)))).toBe(true); // writing Eef's stats
    expect(await denied(rset(bo.app, `stats/${bo.me.uid}`, stats(a.me)))).toBe(true); // Eef's uid in Fenna's entry
    expect(await denied(bo.b.publishStats(stats(bo.me, { maxSpeed: 55 })))).toBe(true); // 198 km/h
    await bo.b.publishStats(stats(bo.me, { maxSpeed: 44 })); // a slope-corrected 158 km/h is still let through by the rules
    expect(await denied(bo.b.publishStats(stats(bo.me, { today: { date: '2027-01-12', skiDistance: 900_000, vertical: 1000, maxSpeed: 20, runs: 10 } })))).toBe(true);
    await bo.b.publishStats(stats(bo.me, { maxSpeed: 26 }));
    let all: MemberStats[] = [];
    const off = a.b.onStats((s) => (all = s));
    await until(() => all.find((s) => s.uid === bo.me.uid)?.maxSpeed === 26);
    // later sends carry only what changed; the crew sees the whole record, empty lists included
    await bo.b.publishStats(stats(bo.me, { maxSpeed: 26, runs: 21, pisteCounts: { blue1: 3 } }));
    await until(() => all.find((s) => s.uid === bo.me.uid)?.runs === 21);
    off();
    const fenna = all.find((s) => s.uid === bo.me.uid)!;
    expect(fenna.maxSpeed).toBe(26);
    expect(fenna.pisteCounts).toEqual({ blue1: 3 });
    expect(fenna.achievements).toEqual([]);
    expect(fenna.liftCounts).toEqual({});
    // a change that breaks the rules is refused as a change too
    expect(await denied(bo.b.publishStats(stats(bo.me, { maxSpeed: 99, runs: 21, pisteCounts: { blue1: 3 } })))).toBe(true);
  });

  it('meetups: made in your own name, and you can only answer for yourself', async () => {
    const a = await person('Gijs');
    const bo = await person('Hanna');
    await a.b.createMeetup({ kind: 'meetup', title: 'Lunch', place: 'Alm', lat: 46.86, lng: 12.79, at: Date.now() + 3600_000 });
    let id = '';
    const off = bo.b.onMeetups((m) => (id = m.find((x) => x.byName === 'Gijs')?.id ?? id));
    await until(() => !!id);
    off();
    await bo.b.rsvp(id, 'yes');
    // Hanna answers for Gijs, renames the meetup, deletes it: all refused
    expect(await denied(updateDoc(doc(db(bo.app), 'meetups', id), { [`rsvp.${a.me.uid}`]: 'no' }))).toBe(true);
    expect(await denied(updateDoc(doc(db(bo.app), 'meetups', id), { title: 'Cancelled!' }))).toBe(true);
    expect(await denied(deleteDoc(doc(db(bo.app), 'meetups', id)))).toBe(true);
    // the maker may edit it, but can't make it new again to have the group buzzed twice (push)
    await updateDoc(doc(db(a.app), 'meetups', id), { title: 'Late lunch' });
    expect(await denied(updateDoc(doc(db(a.app), 'meetups', id), { createdAt: Date.now() + 1 }))).toBe(true);
    expect(await denied(updateDoc(doc(db(a.app), 'meetups', id), { notified: true }))).toBe(true);
    // a meetup in someone else's name
    expect(await denied(setDoc(doc(db(bo.app), 'meetups', 'fake'), { kind: 'sos', by: a.me.uid, byName: 'Gijs', title: 'Help', place: 'x', lat: 46, lng: 12, at: Date.now(), createdAt: Date.now(), rsvp: {} }))).toBe(true);
    await a.b.deleteMeetup(id);
  });

  it('photos must be images, jumps must be possible', async () => {
    const a = await person('Ids');
    expect(await denied(a.b.addPhoto({ t: Date.now(), data: 'javascript:alert(1)' }))).toBe(true);
    // a full-size photo from the app (720 px JPEG, ~250 kB as text) goes through
    await a.b.addPhoto({ t: Date.now(), data: `data:image/jpeg;base64,${'A'.repeat(250_000)}`, caption: 'Top!', lat: 46.87, lng: 12.79 });
    expect(await denied(a.b.addPhoto({ t: Date.now(), data: `data:image/jpeg;base64,${'A'.repeat(420_000)}` }))).toBe(true);
    expect(await denied(a.b.addJump({ t: Date.now(), date: '2027-01-12', airMs: 9000, v: 10, deg: 0, kicker: 'M' }))).toBe(true);
    await a.b.addJump({ t: Date.now(), date: '2027-01-12', airMs: 640, v: 10, deg: 180, kicker: 'M' });
  });

  it('walkie-talkie: short speech clips only (AAC, Opus or WAV), from yourself, heard by the crew', async () => {
    const a = await person('Wim');
    const b = await person('Bea');
    const wavData = `data:audio/wav;base64,UklGR${'A'.repeat(160_000)}`;
    const heard = new Promise<number>((ok) => {
      const off = b.b.onVoice(Date.now() - 60_000, (v) => {
        if (v.some((x) => x.by === a.me.uid)) (off(), ok(v.find((x) => x.by === a.me.uid)!.ms));
      });
    });
    await a.b.addVoice({ t: Date.now(), ms: 14_800, data: wavData });
    expect(await heard).toBe(14_800);
    expect(await denied(a.b.addVoice({ t: Date.now(), ms: 3000, data: 'data:text/html;base64,AAAA' }))).toBe(true);
    expect(await denied(a.b.addVoice({ t: Date.now(), ms: 3000, data: 'data:audio/webm;codecs=opus;base64,AAAA' }))).toBe(true);
    await a.b.addVoice({ t: Date.now(), ms: 3000, data: `data:audio/webm;base64,GkXf${'A'.repeat(400_000)}` });
    await a.b.addVoice({ t: Date.now(), ms: 3000, data: 'data:audio/mp4;base64,AAAAHGZ0eXA=' });
    expect(await denied(a.b.addVoice({ t: Date.now(), ms: 3000, data: `data:audio/wav;base64,${'A'.repeat(520_000)}` }))).toBe(true);
    expect(await denied(a.b.addVoice({ t: Date.now(), ms: 60_000, data: wavData }))).toBe(true);
    const { addDoc, collection } = await import('firebase/firestore');
    expect(await denied(addDoc(collection(db(a.app), 'voice'), { by: b.me.uid, byName: 'Bea', color: '#7CC4FF', t: Date.now(), ms: 2000, data: 'data:audio/wav;base64,AA' }))).toBe(true);
  }, 20_000); // about a megabyte of audio through the emulator: 5 s is tight on a CI runner

  it('clips: a short silent video, its poster on the wall, deleted together', async () => {
    const a = await person('Joep');
    const b = await person('Fem');
    const webm = `data:video/webm;base64,GkXf${'A'.repeat(300_000)}`;
    await a.b.addClip({ ms: 4200, data: webm }, { t: Date.now(), data: 'data:image/jpeg;base64,AAAA' });
    const poster = await new Promise<import('./types').Photo>((ok) => {
      const off = b.b.onPhotos((ps) => {
        const p = ps.find((x) => x.by === a.me.uid && x.clip);
        if (p) (off(), ok(p));
      });
    });
    expect(poster.clip!.ms).toBe(4200);
    expect(await b.b.getClip(poster.clip!.id)).toBe(webm); // the crew can play it
    await a.b.addClip({ ms: 3000, data: 'data:video/mp4;base64,AAAAHGZ0eXA=' }, { t: Date.now(), data: 'data:image/jpeg;base64,AAAA' });
    expect(await denied(a.b.addClip({ ms: 3000, data: 'data:text/html;base64,AAAA' }, { t: Date.now(), data: 'data:image/jpeg;base64,AAAA' }))).toBe(true);
    expect(await denied(a.b.addClip({ ms: 3000, data: `data:video/webm;base64,${'A'.repeat(620_000)}` }, { t: Date.now(), data: 'data:image/jpeg;base64,AAAA' }))).toBe(true);
    expect(await denied(a.b.addClip({ ms: 30_000, data: webm }, { t: Date.now(), data: 'data:image/jpeg;base64,AAAA' }))).toBe(true);
    const { addDoc, collection } = await import('firebase/firestore');
    expect(await denied(addDoc(collection(db(a.app), 'clips'), { by: b.me.uid, t: Date.now(), ms: 2000, data: 'data:video/mp4;base64,AA' }))).toBe(true);
    // only the owner deletes, and the video goes with the poster
    expect(await denied(b.b.deletePhoto(poster.id))).toBe(true);
    await a.b.deletePhoto(poster.id);
    expect(await b.b.getClip(poster.clip!.id)).toBe(null);
  }, 20_000);

  it('piste reports: in your own name, known states only, heard by the crew', async () => {
    const a = await person('Pim');
    const b = await person('Lot');
    const date = new Date().toISOString().slice(0, 10);
    const heard = new Promise<string>((ok) => {
      const off = b.b.onSnow((r) => {
        const x = r.find((y) => y.piste === 'p4a' && y.by === a.me.uid);
        if (x) (off(), ok(x.state));
      });
    });
    await a.b.setSnow({ piste: 'p4a', date, state: 'icy', t: Date.now() });
    expect(await heard).toBe('icy');
    expect(await denied(a.b.setSnow({ piste: 'p4a', date, state: 'lava' as never, t: Date.now() }))).toBe(true);
    const { doc, setDoc } = await import('firebase/firestore');
    expect(await denied(setDoc(doc(db(a.app), 'snow', 'p4a'), { piste: 'p4a', date, state: 'great', t: Date.now(), by: b.me.uid, byName: 'Lot' }))).toBe(true);
    expect(await denied(setDoc(doc(db(a.app), 'snow', 'p1'), { piste: 'p4a', date, state: 'great', t: Date.now(), by: a.me.uid, byName: 'Pim' }))).toBe(true);
  });

  it('an account that never joined the group sees nothing', async () => {
    const app = `outsider-${Date.now()}`;
    const b = createFirebaseBackend({ config, emulator: { host: '127.0.0.1', firestore: 8080, auth: 9099, database: 9000 }, memory: true, name: app });
    await expect(b.signUp(`${app}@test.mami`, 'secret123', 'Outsider', 'NOPE')).rejects.toThrow(WRONG_CODE);
    // sign in to the account the failed sign-up left behind, without a profile
    const { getAuth, signInWithEmailAndPassword } = await import('firebase/auth');
    await signInWithEmailAndPassword(getAuth(getApp(app)), `${app}@test.mami`, 'secret123');
    expect(await denied(get(ref(rtdb(app), 'live')))).toBe(true);
    expect(await denied(get(ref(rtdb(app), 'stats')))).toBe(true);
    // and can't mark itself a member of the live map with a guessed code
    const { getAuth: ga } = await import('firebase/auth');
    expect(await denied(rset(app, `members/${ga(getApp(app)).currentUser!.uid}`, { code: 'GUESS' }))).toBe(true);
    expect(await denied(get(ref(rtdb(app), 'config/code')))).toBe(true);
    expect(await denied(getDoc(doc(db(app), 'config', 'group')))).toBe(true);
  });

  it('forgot password: a reset email goes out, and only for that address', async () => {
    const { b, app } = await person('Forgetful');
    await b.signOut();
    await b.resetPassword(`  ${app}@test.mami `);
    const auth = HOST!.replace(/:\d+$/, ':9099');
    const codes = (await (await fetch(`http://${auth}/emulator/v1/projects/${PROJECT}/oobCodes`)).json()).oobCodes as { email: string; requestType: string }[];
    expect(codes.filter((c) => c.email === `${app}@test.mami` && c.requestType === 'PASSWORD_RESET')).toHaveLength(1);
    // an address without an account: no error that would tell who's a member
    await expect(b.resetPassword(`nobody-${app}@test.mami`)).resolves.toBeUndefined();
  });

  it('signing out takes you off the map', async () => {
    const a = await person('Jet');
    const bo = await person('Kees');
    await a.b.publishLocation(loc(a.me));
    await a.b.signOut();
    expect(await rhas(bo.app, `live/${a.me.uid}`)).toBe(false);
  });

  it('someone who joined before the live map moved is put on it when signing in', async () => {
    const a = await person('Nina');
    const email = `${a.app}@test.mami`;
    await remove(ref(rtdb(a.app), `members/${a.me.uid}`)); // as before the move
    await a.b.signOut();
    const again = createFirebaseBackend({ config, emulator: { host: '127.0.0.1', firestore: 8080, auth: 9099, database: 9000 }, memory: true, name: `${a.app}-again` });
    let me: Member | null = null;
    again.onAuth((m) => (me = m));
    await again.signIn(email, 'secret123');
    await until(() => !!me);
    await again.publishLocation(loc(me!));
    const bo = await person('Olaf');
    expect(await rhas(bo.app, `live/${me!.uid}`)).toBe(true);
  });

  it('deletes everything you put in when you ask, and only yours', async () => {
    const a = await person('Lot');
    const bo = await person('Mees');
    await a.b.publishLocation(loc(a.me));
    await a.b.publishStats(stats(a.me));
    await a.b.addPhoto({ t: Date.now(), data: 'data:image/jpeg;base64,AAAA' });
    await a.b.addClip({ ms: 1000, data: 'data:video/mp4;base64,AAAA' }, { t: Date.now(), data: 'data:image/jpeg;base64,AAAA' });
    await a.b.addJump({ t: Date.now(), date: '2027-01-12', airMs: 500, v: 9, deg: 0, kicker: 'M' });
    await a.b.vote('2027-01-12', { mvp: bo.me.uid, clip: 'some-clip' });
    await a.b.addVoice({ t: Date.now(), ms: 1000, data: 'data:audio/wav;base64,UklGRg==' });
    await a.b.publishTrack({ uid: a.me.uid, name: a.me.name, color: a.me.color, date: '2027-01-12', flat: [1, 46.87, 12.79, 3] });
    await a.b.createMeetup({ kind: 'meetup', title: 'Koffie', place: 'Alm', lat: 46.86, lng: 12.79, at: Date.now() + 600_000 });
    await bo.b.publishStats(stats(bo.me));
    const uid = a.me.uid;
    await a.b.deleteMyData();
    const { getDocs, query, collection, where } = await import('firebase/firestore');
    const left = async (col: string, field: string) => (await getDocs(query(collection(db(bo.app), col), where(field, '==', uid)))).size;
    expect(await rhas(bo.app, `live/${uid}`)).toBe(false);
    expect(await rhas(bo.app, `stats/${uid}`)).toBe(false);
    expect(await left('photos', 'by')).toBe(0);
    expect(await left('voice', 'by')).toBe(0);
    expect(await left('clips', 'by')).toBe(0);
    expect(await left('jumps', 'by')).toBe(0);
    expect(await left('votes', 'voter')).toBe(0);
    expect(await left('tracks', 'uid')).toBe(0);
    expect(await left('meetups', 'by')).toBe(0);
    expect(await rhas(bo.app, `stats/${bo.me.uid}`)).toBe(true); // Mees keeps his
  });
});
