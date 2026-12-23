// What's Nxt: guarda la app para abrirla sin conexión y avisa de versiones nuevas.
// Las llamadas a TMDB/TVmaze siempre van a la red.
const CACHE = 'whatsnxt-1.71.0';
const SHELL = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png?v=3', './icons/icon-512.png?v=3', './icons/apple-touch-icon.png?v=3', './icons/favicon-32.png?v=3',
  ...['big-shoulders', 'figtree', 'dela-gothic'].flatMap(f => [`./fonts/${f}-latin.woff2`, `./fonts/${f}-latin-ext.woff2`])];
self.addEventListener('install', e => {
  // No se activa sola: la app muestra «Hay una versión nueva» y el usuario decide.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Caché primero para que abra al instante y sin conexión; la versión nueva llega con el aviso de actualización.
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match('./index.html')))
  );
});

// Avisos de estreno (Web Push desde la función «notify» de Supabase)
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "What's Nxt", {
    body: d.body || '', icon: 'icons/icon-192.png?v=3', badge: 'icons/icon-192.png?v=3', tag: d.tag || d.k || undefined, data: { k: d.k || '' }
  }));
});
// Tocar un aviso abre la app en la ficha del título
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const k = (e.notification.data && e.notification.data.k) || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs.find(x => 'focus' in x);
    if (c) { if (k) c.postMessage({ open: k }); return c.focus(); }
    return self.clients.openWindow('./' + (k ? '#f=' + encodeURIComponent(k) : '#inicio'));
  }));
});
