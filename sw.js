// sw.js — permite abrir la herramienta sin conexión.
// Estrategia: muestra lo guardado al tiro y, si hay internet, lo actualiza
// en segundo plano (la próxima vez que se abra ya está la versión nueva).
const CACHE = 'maryola-taller-v4';
const ARCHIVOS = [
  './', 'index.html', 'cotizador.html', 'costeo.html', 'datos.html', 'manifest.json', 'favicon.png',
  'css/app.css', 'js/app.js', 'js/store.js', 'js/calc.js',
  'js/vendor/jspdf.umd.min.js', 'js/vendor/jspdf.plugin.autotable.min.js',
  'img/logo.jpg', 'img/icono-192.png', 'img/icono-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const propio = url.origin === location.origin;
  const fuentes = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!propio && !fuentes) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const guardado = await c.match(e.request, { ignoreSearch: propio });
    const red = fetch(e.request).then((r) => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }).catch(() => guardado);
    return guardado || red;
  }));
});
