// Shows reminders, also while the app is closed, and a page of its own when the app is opened without
// a connection. That page is the only thing kept here: never the app, so it is always the latest
// version, and never anything from the ledger.

const OFFLINE_CACHE = 'offline-1';
const OFFLINE_PAGE = '/offline.html';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    // Without it only that page is missing, so reminders shouldn't stop working over it.
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_PAGE, { cache: 'reload' })))
      .catch(() => {}),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Lets the browser fetch the page while this file is still starting.
      await self.registration.navigationPreload?.enable();
      for (const name of await caches.keys()) {
        if (name !== OFFLINE_CACHE) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  // Only the page itself. Everything else goes to the network as if this file weren't here.
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    (async () => {
      try {
        return (await event.preloadResponse) ?? (await fetch(event.request));
      } catch {
        return (await caches.match(OFFLINE_PAGE)) ?? Response.error();
      }
    })(),
  );
});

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
