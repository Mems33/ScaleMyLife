/* ScaleMyLife service worker: cache-first so the hosted app works offline */
var CACHE = 'sml-v100';
var ASSETS = ['./', './index.html', './styles.css', './core.js', './app.js', './fx.js', './art.js', './gradient.js', './cloud.js', './pipworker.js', './manifest.json', './icon-192.png', './icon-512.png', './privacy.html', './terms.html'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ASSETS); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  // PostHog (tester analytics) goes straight to the network: caching it would
  // freeze its library and remote config, so dashboard changes never reach testers.
  if (new URL(e.request.url).pathname.indexOf('/ingest/') === 0) return;
  e.respondWith(
    caches.match(e.request).then(function (hit) {
      return hit || fetch(e.request).then(function (res) {
        if (res.ok && e.request.url.indexOf(self.location.origin) === 0) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
        }
        return res;
      });
    }).catch(function () { return caches.match('./index.html'); })
  );
});
