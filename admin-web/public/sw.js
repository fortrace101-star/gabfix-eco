/* Gabfix Operations service worker (Notifs & State §8.2).
 *
 * - Precaches the built shell and runtime-caches same-origin hashed assets.
 * - Never caches Supabase REST/Auth/Realtime/Edge Function calls (cross-origin
 *   and blocked by path anyway): operational data is always fresh.
 * - Navigation falls back to the cached shell when offline.
 * - Push shows one notification per alert id; click focuses the console and
 *   posts the route to the page.
 * - Updates wait until the page asks to skip waiting ("New version available").
 */

const SHELL_CACHE = 'gabfix-ops-shell-v2';
const SHELL = ['./', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
const NEVER_CACHE = ['/rest/v1', '/auth/v1', '/functions/v1', '/realtime/v1', '/storage/v1'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== SHELL_CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER_CACHE.some((part) => url.pathname.includes(part))) return;

  const scope = new URL('./', self.registration.scope).href;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then((cache) => cache.put(scope, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          const shell = await cache.match(scope);
          return shell || new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
        }),
    );
    return;
  }

  // Hashed build assets and static images: cache-first, then fill the cache.
  if (url.pathname.includes('/assets/') || /\.(png|svg|ico|webmanifest|woff2?)$/.test(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: 'Gabfix Operations', body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'Gabfix Operations';
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  const notificationId = payload.notificationId || data.notificationId || undefined;

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, {
        body: payload.body || '',
        tag: notificationId,
        data: { ...data, route: typeof data.route === 'string' ? data.route : '/', notificationId },
        icon: './icon-192.png',
        badge: './icon-192.png',
      });
      if (typeof payload.badgeCount === 'number' && 'setAppBadge' in self.registration) {
        try {
          await self.registration.setAppBadge(Math.max(0, Math.trunc(payload.badgeCount)));
        } catch {
          // Badging API is optional.
        }
      }
    })(),
  );
});

/** Same page mapping as src/lib/notification-routes.ts, for a cold open. */
function pageForData(data) {
  const route = typeof data.route === 'string' ? data.route : '';
  const type = typeof data.type === 'string' ? data.type : '';
  if (data.costId || type === 'job_cost') return 'costs';
  if (route.startsWith('/cash') || type.startsWith('cash_') || data.disputeId) return 'cash';
  if (route.startsWith('/inspections') || type.startsWith('inspection') || data.inspectionId) return 'quotes';
  if (route.startsWith('/payments') || type.startsWith('payment_')) return 'payments';
  if (type.startsWith('support') || route.startsWith('/support')) return 'support';
  if (type === 'assignment' || type === 'quote' || type === 'booking' || route.startsWith('/jobs')) {
    return 'bookings';
  }
  return 'overview';
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const route = typeof data.route === 'string' ? data.route : '/';
  const notificationId = data.notificationId || undefined;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'NOTIFICATION_CLICK', route, notificationId, data });
          return client.focus();
        }
      }
      // No console window is open: open the console on the page the alert is
      // about instead of dropping the user on the overview.
      const target = new URL('./', self.registration.scope);
      target.hash = `#/${pageForData(data)}`;
      return self.clients.openWindow(target.href);
    }),
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        client.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
      }
    }),
  );
});
