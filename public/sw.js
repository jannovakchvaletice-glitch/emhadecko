// Service worker: aplikace a mapová data fungují i se slabým signálem; živá data (/api) vždy ze sítě.
const VERZE = 'emhadecko-v21';
const DATA = 'emhadecko-data-2';   // dlaždice mají v adrese verzi dat (?v=…); starší mezipaměť dat se smaže
const SHELL = ['/', '/hra/', '/css/pisma.css', '/css/uvod.css', '/css/app.css', '/js/app.js', '/js/mapa.js', '/js/svet.js', '/js/provoz.js', '/js/geo.js', '/js/styl.js', '/js/hra.js', '/js/venku.js',
  '/js/api.js', '/js/ulozeni.js', '/js/pojmy.js', '/js/ukoly.js', '/js/cesta.js', '/js/jizdenky.js', '/js/sdileni.js', '/js/rodic.js', '/js/kabina.js', '/js/krajina.js', '/js/zvuky.js', '/js/volna.js', '/js/vlaky.js', '/js/pocasi.js', '/js/verze.js', '/js/pojistka.js', '/vyvoj/', '/vyvoj/zmeny.json', '/rodic/', '/js/vendor/qrcode.mjs', '/manifest.json', '/icon-192.png', '/icon-512.png',
  '/fonts/patrick-hand-latin-400-normal.woff2', '/fonts/patrick-hand-latin-ext-400-normal.woff2',
  '/fonts/nunito-latin-400-normal.woff2', '/fonts/nunito-latin-ext-400-normal.woff2', '/fonts/nunito-latin-800-normal.woff2', '/fonts/nunito-latin-ext-800-normal.woff2'];

self.addEventListener('install', e => { e.waitUntil(caches.open(VERZE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== VERZE && x !== DATA).map(x => caches.delete(x)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  // mapová data: z mezipaměti, na pozadí obnovit (data se mění jednou měsíčně)
  if (u.pathname.startsWith('/data/')) {
    e.respondWith(caches.open(DATA).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      // meta, přehled, místa a zastávky určují, které dlaždice existují – ty se berou nejdřív ze sítě,
      // aby se po aktualizaci dat (např. přidání okresu) neukazovala stará mapa; dlaždice z mezipaměti
      if (!u.pathname.includes('/t/')) return net.then(r => r || hit);
      return hit || net;
    }));
    return;
  }
  // aplikace: nejdřív síť (aby se nová verze projevila hned), bez sítě z mezipaměti
  // cache: 'no-cache' – vždy se zeptat serveru (jinak by prohlížeč mohl vrátit starou verzi ze své mezipaměti)
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) caches.open(VERZE).then(c => c.put(e.request, r.clone())); return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match(u.pathname.startsWith('/hra') ? '/hra/' : '/'))));
});

// klepnutí na upozornění (spoj přijíždí, vystupuj) vrátí hráče do otevřené hry
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => new URL(x.url).origin === location.origin);
    return c ? c.focus() : self.clients.openWindow('/hra/');
  }));
});
