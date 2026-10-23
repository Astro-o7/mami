// Sends a push notification to every group member when a meetup or SOS is created,
// so phones buzz even when Mami is closed.
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';

initializeApp();

export const notifyMeetup = onDocumentCreated({ document: 'meetups/{id}', region: 'europe-west1' }, async (event) => {
  const m = event.data?.data();
  if (!m) return;
  const db = getFirestore();
  const members = await db.collection('members').get();
  const tokens = [];
  const owner = new Map();
  for (const doc of members.docs) {
    if (doc.id === m.by) continue;
    for (const t of doc.get('fcmTokens') ?? []) {
      tokens.push(t);
      owner.set(t, doc.id);
    }
  }
  if (!tokens.length) return;

  const time = new Date(m.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Vienna' });
  const notification =
    m.kind === 'sos'
      ? { title: `🆘 ${m.byName} needs help`, body: `Near ${m.place} — open Mami to see where` }
      : { title: `📍 ${m.byName}: ${m.title}`, body: `${m.place} at ${time}${m.note ? ` — ${m.note}` : ''}` };

  for (let i = 0; i < tokens.length; i += 500) {
    const batch = tokens.slice(i, i + 500);
    const res = await getMessaging().sendEachForMulticast({
      tokens: batch,
      notification,
      data: { meetupId: event.params.id, kind: m.kind },
      webpush: { fcmOptions: { link: '/#group' }, notification: { icon: '/icon-192.png', requireInteraction: m.kind === 'sos' } },
      android: { priority: 'high' },
      apns: { payload: { aps: { sound: 'default' } } }
    });
    // clean up tokens of uninstalled apps
    await Promise.all(
      res.responses.map((r, j) =>
        !r.success && /registration-token-not-registered|invalid-argument/.test(r.error?.code ?? '')
          ? db.doc(`members/${owner.get(batch[j])}`).update({ fcmTokens: FieldValue.arrayRemove(batch[j]) })
          : null
      )
    );
  }
});
