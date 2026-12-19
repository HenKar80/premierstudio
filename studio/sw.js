/* Premier Studio FL — keeps the studio page on this device so it opens with no signal.
   Page files: try the network first (so updates arrive), fall back to the saved copy.
   Booking data is never stored here; the page keeps its own saved copy of bookings. */
const CACHE = 'psfl-studio-v2';
const FILES = [
  './', './index.html', './studio.css', './studio.js', './manifest.webmanifest',
  '../js/booking-config.js', '../js/booking-store.js', '../js/place-suggest.js', '../js/vendor/supabase-2.120.1.js',
  '../images/logo/premierstudio-logo.svg', '../images/logo/apple-touch-icon.png', '../images/logo/favicon-192.png', '../favicon.ico'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('psfl-studio-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  const own = url.origin === location.origin;
  const fonts = /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!own && !fonts) return; // bookings, sign-in and photos always go straight to the server
  if (own && !/\/(studio|js|images)\/|\/favicon\.ico$/.test(url.pathname)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      // no-cache: always ask the server whether the file changed, so a phone never mixes a new page with an old stylesheet
      const res = await fetch(req, { cache: 'no-cache' });
      if (res.ok || res.type === 'opaque') cache.put(req.mode === 'navigate' ? './index.html' : req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req.mode === 'navigate' ? './index.html' : req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
