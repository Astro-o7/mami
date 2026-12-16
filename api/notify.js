// Push notifications for the website (also as an icon on an iPhone's home screen, iOS 16.4+):
// when someone makes a meetup or sends an SOS, their phone asks this function to buzz the rest
// of the group. It runs free on Vercel next to the website (Firebase's own functions need the
// paid plan). No packages: Google's REST APIs with the service account, straight from Node.
//
//   POST /api/notify  { meetupId }   Authorization: Bearer <the sender's Firebase ID token>
//   GET  /api/notify                  is push set up? (for the deploy check)
//
// Only the maker of a fresh meetup can trigger it, and only once per meetup.
import crypto from 'node:crypto';

const FRESH_MS = 10 * 60_000;

function serviceAccount() {
  try {
    const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '');
    return sa.client_email && sa.private_key && sa.project_id ? sa : null;
  } catch {
    return null;
  }
}

let cached = null;
/** An access token for Firestore and Cloud Messaging, from the service account (signed JWT). */
async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  })}`;
  const sig = crypto.createSign('RSA-SHA256').update(body).sign(sa.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${sig}` })
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error(`token: ${r.status} ${j.error || ''}`);
  cached = { token: j.access_token, exp: now + (j.expires_in || 3600) };
  return cached.token;
}

/** Who sent this? Firebase checks the ID token for us (the web API key is public). */
async function signedInUid(idToken) {
  const key = process.env.FIREBASE_API_KEY;
  if (!idToken || !key) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ idToken })
  });
  if (!r.ok) return null;
  return (await r.json()).users?.[0]?.localId ?? null;
}

/** Firestore's typed values to plain ones. */
function plain(v) {
  if (!v) return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(plain);
  if ('nullValue' in v) return null;
  return undefined;
}
const fields = (doc) => Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, plain(v)]));

/** The text on the lock screen (the group speaks Dutch). */
function message(m) {
  if (m.kind === 'sos') return { title: `🆘 ${m.byName} heeft hulp nodig`, body: `Bij ${m.place}. Open Mami om te zien waar.` };
  const time = new Date(m.at).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });
  return { title: `📍 ${m.byName}: ${m.title}`, body: `${m.place} om ${time}${m.note ? ` · ${m.note}` : ''}` };
}

async function notify(meetupId, uid, sa) {
  const token = await accessToken(sa);
  const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const docs = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;

  const r = await fetch(`${docs}/meetups/${encodeURIComponent(meetupId)}`, { headers: auth });
  if (r.status === 404) return [404, { error: 'no such meetup' }];
  if (!r.ok) throw new Error(`meetup: ${r.status}`);
  const doc = await r.json();
  const m = fields(doc);
  if (m.by !== uid) return [403, { error: 'not your meetup' }];
  if (m.notified) return [200, { sent: 0, already: true }];
  if (!(Date.now() - m.createdAt < FRESH_MS)) return [409, { error: 'too old' }];

  // claim it, so a second call (a retry, or on purpose) sends nothing
  const claim = await fetch(`${docs}/meetups/${encodeURIComponent(meetupId)}?updateMask.fieldPaths=notified&currentDocument.updateTime=${encodeURIComponent(doc.updateTime)}`, {
    method: 'PATCH',
    headers: auth,
    body: JSON.stringify({ fields: { notified: { booleanValue: true } } })
  });
  if (!claim.ok) return [200, { sent: 0, already: true }];

  // everyone else's devices
  const targets = [];
  let page = '';
  do {
    const lr = await fetch(`${docs}/members?pageSize=300&mask.fieldPaths=fcmTokens${page ? `&pageToken=${page}` : ''}`, { headers: auth });
    if (!lr.ok) throw new Error(`members: ${lr.status}`);
    const lj = await lr.json();
    for (const d of lj.documents || []) {
      const id = d.name.split('/').pop();
      if (id === uid) continue;
      for (const t of fields(d).fcmTokens || []) targets.push({ doc: d.name, token: t });
    }
    page = lj.nextPageToken || '';
  } while (page);

  const { title, body } = message(m);
  const gone = [];
  let sent = 0;
  await Promise.all(
    targets.map(async ({ doc: owner, token: t }) => {
      const s = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({
          message: {
            token: t,
            // data only: the website's service worker shows it itself (also when Mami is open)
            data: { title, body, meetupId, kind: m.kind },
            webpush: { headers: { Urgency: 'high', TTL: String(m.kind === 'sos' ? 3600 : 1800) } }
          }
        })
      });
      if (s.ok) return void sent++;
      const e = await s.json().catch(() => ({}));
      const code = e.error?.details?.find?.((d) => d.errorCode)?.errorCode || e.error?.status;
      if (s.status === 404 || code === 'UNREGISTERED' || code === 'INVALID_ARGUMENT') gone.push({ owner, t });
    })
  );
  // devices that left (signed out, cleared the site): off the list
  if (gone.length) {
    await fetch(`${docs.replace(/\/documents$/, '/documents:commit')}`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({
        writes: gone.map(({ owner, t }) => ({ transform: { document: owner, fieldTransforms: [{ fieldPath: 'fcmTokens', removeAllFromArray: { values: [{ stringValue: t }] } }] } }))
      })
    }).catch(() => {});
  }
  return [200, { sent, removed: gone.length }];
}

/** Is push ready? Signs in with the service account and asks Cloud Messaging to check a message. */
async function health(sa) {
  if (!sa) return { push: 'no service account' };
  if (!process.env.FIREBASE_API_KEY) return { push: 'no api key' };
  try {
    const token = await accessToken(sa);
    const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ validate_only: true, message: { topic: 'mami-check', data: { check: '1' } } })
    });
    return { push: r.ok ? 'ready' : `messaging ${r.status}` };
  } catch (e) {
    return { push: String(e.message || e) };
  }
}

export default async function handler(req, res) {
  // the phone apps call this from their own origin (capacitor://localhost, https://localhost)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  const sa = serviceAccount();
  if (req.method === 'GET') return res.status(200).json(await health(sa));
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!sa) return res.status(503).json({ error: 'push not set up' });
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
  const meetupId = String(body.meetupId || '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(meetupId)) return res.status(400).json({ error: 'meetupId' });
  const uid = await signedInUid(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!uid) return res.status(401).json({ error: 'sign in first' });
  try {
    const [status, out] = await notify(meetupId, uid, sa);
    return res.status(status).json(out);
  } catch (e) {
    console.error('notify', e);
    return res.status(502).json({ error: 'could not send' });
  }
}
export { message, plain };
