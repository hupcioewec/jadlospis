// Service worker: apka działa offline. Wersję podbija skrypt aktualizuj.bat (nowe dane tygodnia).
const WERSJA = 't150-v27';
const SKORUPA = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/store.js', 'js/koszty.js', 'js/paragon.js', 'js/plan.js', 'js/ocr.js', 'js/skarbonka.js', 'js/obrazy.js', 'js/gotowanie.js', 'js/spizarnia.js',
  'manifest.webmanifest', 'dane/tydzien.json', 'firebase-config.json', 'img/ikona-192.png', 'img/ikona-512.png', 'img/logo.svg', 'favicon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(WERSJA).then(c => Promise.all(SKORUPA.map(u => c.add(u).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== WERSJA).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Firebase (baza, logowanie) idzie zawsze przez sieć; SDK sam obsługuje offline
  if (/firebaseio|firebasedatabase|googleapis\.com\/identitytoolkit|securetoken/.test(u.host + u.pathname)) return;
  const siecNajpierw = u.origin === location.origin && /\.(json|html|js|css|webmanifest)$|\/$/.test(u.pathname);
  if (siecNajpierw) {
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const k = r.clone(); caches.open(WERSJA).then(c => c.put(e.request, k)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true })));
    return;
  }
  // obrazki, SDK z gstatic, czcionki, tesseract: najpierw pamięć podręczna
  e.respondWith(caches.match(e.request).then(m => m || fetch(e.request).then(r => {
    if (r.ok || r.type === 'opaque') { const k = r.clone(); caches.open(WERSJA).then(c => c.put(e.request, k)); }
    return r;
  })));
});
