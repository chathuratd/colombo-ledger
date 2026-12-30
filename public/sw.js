// Shows reminders, also while the app is closed. It only handles notifications: pages and files are
// never kept here, so the app is always the latest version.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data.json();
  } catch {
    // Something has to be shown for every message, so fall back to the plain words below.
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Colombo Ledger', {
      body: data.body || 'You have a reminder.',
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { url: data.url || '#/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { url } = event.notification.data;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (!open) return self.clients.openWindow(`/${url}`);
      // The app decides whether to change pages, because a form may be half filled in.
      open.postMessage({ openPage: url });
      return open.focus();
    })(),
  );
});
