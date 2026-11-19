// The other crew member for the iOS sync test (ios/selftest/sync.sh): signs up with the app's own
// Firebase backend against the emulator, shows up on the mountain, and waits until the iPhone in
// the simulator is seen live and with its stats. Skipped unless the runner sets IOS_SYNC_OUT.
import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { createFirebaseBackend } from './firebase';
import type { LiveLocation, Member, MemberStats } from './types';

const OUT = process.env.IOS_SYNC_OUT;
const HOST = process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080';
const PROJECT = 'demo-mami';
const run = OUT ? describe : describe.skip;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

run('a second crew member for the iPhone', () => {
  it('sees the iPhone and is seen by it', async () => {
    const seed = await fetch(`http://${HOST}/v1/projects/${PROJECT}/databases/(default)/documents/config/group`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { code: { stringValue: 'SNOWHAPPY' } } })
    });
    expect(seed.ok).toBe(true);
    const rtSeed = await fetch(`http://127.0.0.1:9000/config/code.json?ns=${PROJECT}-default-rtdb`, { method: 'PUT', headers: { Authorization: 'Bearer owner' }, body: JSON.stringify('SNOWHAPPY') });
    expect(rtSeed.ok).toBe(true);
    const b = createFirebaseBackend({ config: { apiKey: 'fake-key', authDomain: `${PROJECT}.firebaseapp.com`, projectId: PROJECT, appId: '1:1:web:1' }, emulator: { host: '127.0.0.1', firestore: 8080, auth: 9099, database: 9000 }, memory: true, name: 'bot' });
    let me: Member | null = null;
    b.onAuth((m) => (me = m));
    await b.signUp(`bot-${Date.now()}@test.mami`, 'secret123', 'Bot Skier', 'SNOWHAPPY', 1999);
    for (let i = 0; i < 100 && !me; i++) await sleep(50);
    const bot = me as Member | null;
    expect(bot).toBeTruthy();
    let live: LiveLocation[] = [];
    let stats: MemberStats[] = [];
    b.onLocations((l) => (live = l));
    b.onStats((s) => (stats = s));
    writeFileSync(OUT!, JSON.stringify({ ready: true }));
    const result = { ready: true, iosLive: null as LiveLocation | null, iosStats: null as MemberStats | null };
    const end = Date.now() + 6 * 60_000;
    while (Date.now() < end) {
      // keep showing up, as a phone on the mountain does
      await b.publishLocation({ uid: bot!.uid, name: bot!.name, color: bot!.color, lat: 46.8705, lng: 12.794, speed: 9, activity: 'ski', t: Date.now() });
      await b.publishStats({ uid: bot!.uid, name: bot!.name, color: bot!.color, days: 1, skiDistance: 12000, liftDistance: 8000, vertical: 2500, maxSpeed: 15, runs: 6, skiTime: 1800000, pisteCounts: {}, liftCounts: {}, bestByPiste: {}, achievements: [], updatedAt: Date.now() });
      result.iosLive = live.find((x) => x.name.startsWith('iPhone')) ?? null;
      result.iosStats = stats.find((x) => x.name.startsWith('iPhone')) ?? null;
      writeFileSync(OUT!, JSON.stringify(result));
      if (result.iosLive && result.iosStats) break;
      await sleep(4000);
    }
    // a little longer, so the iPhone sees this one too
    for (let i = 0; i < 8; i++) {
      await b.publishLocation({ uid: bot!.uid, name: bot!.name, color: bot!.color, lat: 46.8705, lng: 12.794, speed: 9, activity: 'ski', t: Date.now() });
      await sleep(4000);
    }
    expect(result.iosLive).toBeTruthy();
    expect(result.iosStats).toBeTruthy();
  }, 8 * 60_000);
});
