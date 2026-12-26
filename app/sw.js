// Lets the app open on a weak or missing connection, using the last copy it saw.
// Notifications are handled separately by push/onesignal/OneSignalSDKWorker.js.
const CACHE = 'devotions-v1';
const SHELL = ['./', 'styles.css', 'config.js', 'app.js', 'notifications.js', 'manifest.webmanifest', 'icons/icon-192.png'];
const SLOW = 4000; // ms to wait for the network before showing the saved copy

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('devotions-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/push/')) return;
  const saved = caches.open(CACHE);
  const network = fetch(e.request).then(async r => {
    if (r.ok) await (await saved).put(url.pathname, r.clone());
    return r;
  });
  e.waitUntil(network.catch(() => {}));
  e.respondWith((async () => {
    const copy = await (await saved).match(url.pathname);
    if (!copy) return network;
    return Promise.race([network.catch(() => copy), new Promise(done => setTimeout(done, SLOW, copy))]);
  })());
});
