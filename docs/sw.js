const CACHE = 'takt-4';
const SHELL = ['./', 'style.css', 'app.js', 'config.js', 'manifest.webmanifest', 'vendor/supabase-2.121.0.js',
  'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-500-normal.woff2',
  'fonts/barlow-latin-600-normal.woff2', 'fonts/barlow-latin-700-normal.woff2',
  'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const RECEIPT_URL = 'https://pazujguqorxxybjieucy.supabase.co/rest/v1/rpc/push_received';
const KEY = 'sb_publishable_V1sMsocpCufnPywF9ShGyQ_Nl5KCZ9g';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Netz zuerst, aber nach 2,5 Sekunden gewinnt der Speicher. So startet die App auch bei schlechtem Empfang.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key, { ignoreSearch: true });
    if (cached && /\/(vendor|fonts|icons)\//.test(url.pathname)) return cached;
    // no-cache: GitHub Pages erlaubt sonst 10 Minuten alte Dateien.
    const fresh = fetch(e.request.url, { cache: 'no-cache' }).then((res) => {
      if (res.ok) cache.put(key, res.clone());
      return res;
    });
    if (!cached) return fresh;
    fresh.catch(() => {});
    return Promise.race([
      fresh.catch(() => cached),
      new Promise((r) => setTimeout(() => r(cached), 2500)),
    ]);
  })());
});

self.addEventListener('push', (e) => {
  // Neuere iPhones zeigen die Mitteilung selbst an (Declarative Web Push), ältere brauchen diesen Code.
  let n = e.notification;
  if (!n) {
    try { n = e.data.json().notification; } catch { n = { title: 'Pause vorbei' }; }
  }
  const id = n.data && n.data.id;
  const jobs = [];
  if (!e.notification) {
    jobs.push(self.registration.showNotification(n.title, { body: n.body, tag: n.tag, data: n.data, icon: 'icons/icon-192.png' }));
  }
  if (id) {
    jobs.push(fetch(RECEIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY },
      body: JSON.stringify({ p_id: id }),
    }).catch(() => {}));
  }
  e.waitUntil(Promise.all(jobs));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    return open.length ? open[0].focus() : self.clients.openWindow('./');
  })());
});
