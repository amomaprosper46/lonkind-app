// Lonkind PWA Service Worker & Web Push Notification Handler
const CACHE_NAME = 'lonkind-cache-v5';
const PRECACHE_ASSETS = [
  '/manifest.json?v=5',
  '/logo.png?v=5',
  '/icon-192x192.png?v=5',
  '/icon-512x512.png?v=5',
];

// Install Event - Pre-cache core shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

// Activate Event - Cleanup stale caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) {
            return caches.delete(cache);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch Event - Network-First for dynamic content, Cache Fallback for offline mode
self.addEventListener('fetch', (event) => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  // Skip chrome-extension, external origins, live/financial APIs, SW itself, and hashed Next.js bundles
  const url = new URL(event.request.url);
  if (url.origin !== self.origin) return;
  if (
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/_next/')
  ) {
    return;
  }

  // Always fetch fresh manifest & brand icons from network so installed mobile PWAs pick up logo updates
  const isManifestOrIcon =
    url.pathname === '/manifest.json' ||
    url.pathname === '/logo.png' ||
    url.pathname === '/icon-192x192.png' ||
    url.pathname === '/icon-512x512.png' ||
    url.pathname === '/favicon.ico';

  event.respondWith(
    fetch(isManifestOrIcon ? new Request(event.request, { cache: 'no-store' }) : event.request)
      .then((networkResponse) => {
        // Cache successful response for offline usage
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return networkResponse;
      })
      .catch(() => {
        // Return cached version if offline
        return caches.match(event.request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          if (event.request.headers.get('accept')?.includes('text/html')) {
            return caches.match('/');
          }
        });
      })
  );
});

// ---------------- WEBPUSH BACKGROUND NOTIFICATIONS ---------------- //

self.addEventListener('push', (event) => {
  let notificationData = {
    title: 'Lonkind Notification',
    body: 'You have a new update on Lonkind!',
    icon: '/logo.png?v=5',
    badge: '/logo.png?v=5',
    data: { url: '/' },
  };

  if (event.data) {
    try {
      const payload = event.data.json();
      notificationData = {
        title: payload.notification?.title || payload.title || notificationData.title,
        body: payload.notification?.body || payload.body || notificationData.body,
        icon: payload.notification?.icon || payload.icon || notificationData.icon,
        badge: '/logo.png?v=5',
        data: payload.data || { url: '/' },
      };
    } catch (e) {
      notificationData.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(notificationData.title, {
      body: notificationData.body,
      icon: notificationData.icon,
      badge: notificationData.badge,
      data: notificationData.data,
      vibrate: [200, 100, 200],
    })
  );
});

// Handle notification tap
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.origin) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
