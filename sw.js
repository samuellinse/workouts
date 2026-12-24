// Hält die App offline verfügbar. Bei jeder Veröffentlichung VERSION erhöhen,
// dann laden geöffnete Apps die neue Fassung von selbst.
const VERSION = '5';
const CACHE = `workouts-${VERSION}`;
const FILES = ['./', 'style.css', 'app.js', 'ui.js', 'store.js', 'sync.js', 'timer.js', 'videos.js', 'data.js', 'icon-180.png', 'icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('workouts-') && key !== CACHE).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

// Alle Dateien stammen immer aus derselben Version, nie gemischt.
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/mock/')) return;
  event.respondWith(caches.open(CACHE)
    .then(cache => cache.match(event.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(event.request)));
});
