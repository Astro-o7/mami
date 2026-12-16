// The website's push function (api/notify.js): only the maker of a fresh meetup can make it
// send, only once, to everyone else's devices, and devices that are gone are dropped.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateKeyPairSync } from 'node:crypto';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { project_id: 'mami-test', client_email: 'push@mami-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString() };
const DOCS = 'https://firestore.googleapis.com/v1/projects/mami-test/databases/(default)/documents';

type Call = { url: string; method: string; body?: unknown };
let calls: Call[] = [];
let meetup: Record<string, unknown>;
let claimOk = true;
const members = [
  { id: 'u1', tokens: ['tok-mine'] },
  { id: 'u2', tokens: ['tok-b', 'tok-gone'] },
  { id: 'u3', tokens: [] as string[] }
];

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const typed = (v: unknown) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : { integerValue: String(v) });

function fakeGoogle(url: string, init: RequestInit = {}): Response {
  const method = init.method ?? 'GET';
  const body = init.body ? (typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : String(init.body)) : undefined;
  calls.push({ url, method, body });
  if (url.startsWith('https://oauth2.googleapis.com/token')) return json(200, { access_token: 'at', expires_in: 3600 });
  if (url.includes('accounts:lookup')) return (body as { idToken: string }).idToken === 'id-u1' ? json(200, { users: [{ localId: 'u1' }] }) : json(400, { error: { message: 'INVALID_ID_TOKEN' } });
  if (url.startsWith(`${DOCS}/meetups/m1`) && method === 'GET') return json(200, { name: `${DOCS}/meetups/m1`, updateTime: 't1', fields: Object.fromEntries(Object.entries(meetup).map(([k, v]) => [k, typed(v)])) });
  if (url.startsWith(`${DOCS}/meetups/m1`) && method === 'PATCH') return claimOk ? json(200, {}) : json(400, { error: { status: 'FAILED_PRECONDITION' } });
  if (url.startsWith(`${DOCS}/members`)) return json(200, { documents: members.map((m) => ({ name: `${DOCS.replace('https://firestore.googleapis.com/v1/', '')}/members/${m.id}`, fields: m.tokens.length ? { fcmTokens: { arrayValue: { values: m.tokens.map((t) => ({ stringValue: t })) } } } : {} })) });
  if (url.includes('messages:send')) {
    const tok = (body as { message: { token?: string } }).message.token;
    return tok === 'tok-gone' ? json(404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }) : json(200, { name: 'msg' });
  }
  if (url.endsWith('documents:commit')) return json(200, {});
  return json(500, { error: `unexpected ${method} ${url}` });
}

function res() {
  const r = { code: 0, out: undefined as unknown, headers: {} as Record<string, string> };
  const api = {
    setHeader: (k: string, v: string) => void (r.headers[k] = v),
    status: (c: number) => ((r.code = c), api),
    json: (o: unknown) => ((r.out = o), api),
    end: () => api
  };
  return { r, api };
}

async function call(method: string, body?: unknown, idToken?: string) {
  const { default: handler } = await import('../../api/notify.js' as string);
  const { r, api } = res();
  await handler({ method, body, headers: idToken ? { authorization: `Bearer ${idToken}` } : {} }, api);
  return r;
}

const sends = () => calls.filter((c) => c.url.includes('messages:send')).map((c) => (c.body as { message: { token: string; data: Record<string, string> } }).message);

beforeEach(() => {
  calls = [];
  claimOk = true;
  meetup = { kind: 'meetup', by: 'u1', byName: 'Mo', title: 'Lunch', place: 'Faschingalm', at: Date.UTC(2027, 0, 5, 11, 30), createdAt: Date.now() - 30_000 };
  vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', JSON.stringify(SA));
  vi.stubEnv('FIREBASE_API_KEY', 'web-key');
  vi.stubGlobal('fetch', vi.fn(async (u: string | URL, i?: RequestInit) => fakeGoogle(String(u), i)));
});

describe('push for meetups and SOS', () => {
  it('sends to everyone else, once, and drops devices that are gone', async () => {
    const r = await call('POST', { meetupId: 'm1' }, 'id-u1');
    expect(r.code).toBe(200);
    expect(r.out).toEqual({ sent: 1, removed: 1 });
    const s = sends();
    expect(s.map((m) => m.token).sort()).toEqual(['tok-b', 'tok-gone']); // not the maker's own phone
    expect(s[0].data).toMatchObject({ title: '📍 Mo: Lunch', body: 'Faschingalm om 12:30', meetupId: 'm1', kind: 'meetup' });
    const commit = calls.find((c) => c.url.endsWith('documents:commit'))!;
    expect(JSON.stringify(commit.body)).toContain('tok-gone');
    expect(JSON.stringify(commit.body)).not.toContain('tok-b');
    // the claim: only when the meetup is still as read
    const claim = calls.find((c) => c.method === 'PATCH')!;
    expect(claim.url).toContain('currentDocument.updateTime=t1');
    expect(r.headers['Access-Control-Allow-Origin']).toBe('*'); // the phone apps call it too
  });

  it('an SOS says who needs help', async () => {
    meetup = { ...meetup, kind: 'sos', title: 'SOS' };
    await call('POST', { meetupId: 'm1' }, 'id-u1');
    expect(sends()[0].data).toMatchObject({ title: '🆘 Mo heeft hulp nodig', kind: 'sos' });
  });

  it('refuses strangers, other people’s meetups, old ones and a second time', async () => {
    expect((await call('POST', { meetupId: 'm1' })).code).toBe(401);
    expect((await call('POST', { meetupId: 'm1' }, 'forged')).code).toBe(401);
    expect((await call('POST', { meetupId: '../members' }, 'id-u1')).code).toBe(400);
    meetup = { ...meetup, by: 'u2' };
    expect((await call('POST', { meetupId: 'm1' }, 'id-u1')).code).toBe(403);
    meetup = { ...meetup, by: 'u1', createdAt: Date.now() - 60 * 60_000 };
    expect((await call('POST', { meetupId: 'm1' }, 'id-u1')).code).toBe(409);
    meetup = { ...meetup, createdAt: Date.now(), notified: true };
    expect((await call('POST', { meetupId: 'm1' }, 'id-u1')).out).toEqual({ sent: 0, already: true });
    meetup = { ...meetup, notified: false };
    claimOk = false; // someone else claimed it in between
    expect((await call('POST', { meetupId: 'm1' }, 'id-u1')).out).toEqual({ sent: 0, already: true });
    expect(sends()).toHaveLength(0);
  });

  it('tells the deploy check whether push is ready', async () => {
    expect((await call('GET')).out).toEqual({ push: 'ready' });
    const check = calls.find((c) => c.url.includes('messages:send'))!;
    expect(check.body).toMatchObject({ validate_only: true });
    vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
    expect((await call('GET')).out).toEqual({ push: 'no service account' });
    expect((await call('POST', { meetupId: 'm1' }, 'id-u1')).code).toBe(503);
  });
});
