/*
 * Push for meetups and SOS on the website (also as an icon on an iPhone's home screen). The
 * group's push function (api/notify.js) sends data only; this worker always shows it, also when
 * Mami is open: iOS stops delivering to a site whose pushes show nothing.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let p = {};
  try {
    p = e.data ? e.data.json() : {};
  } catch (_) {
    p = {};
  }
  const d = p.data || p.notification || {};
  e.waitUntil(
    self.registration.showNotification(d.title || 'Mami', {
      body: d.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: d.meetupId || 'mami',
      requireInteraction: d.kind === 'sos',
      data: d
    })
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((all) => {
      const open = all.find((c) => new URL(c.url).origin === self.location.origin);
      return open ? open.focus() : self.clients.openWindow('/#crew');
    })
  );
});
