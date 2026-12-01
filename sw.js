/**
 * WordCounter Pro v3.0 — Offline-First Service Worker
 * Registered only on HTTPS / localhost origins.
 */
const CACHE_NAME = 'wordcounter-pro-v3.0.0';
const CORE_ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/stats.js',
  './js/transforms.js',
  './js/speech.js',
  './js/history-diff.js',
  './js/ui-dialogs.js',
  './js/history-store.js',
  './js/app.js',
  './manifest.webmanifest'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then(cached => {
      const networkFetch = fetch(req)
        .then(res => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
