/* EV Station Billing: keeps the app on the phone so it opens fast, even with no internet.
   Bills themselves are never cached here; they go straight to the Google Sheet. */
const CACHE = 'ev-billing-v37';
const SHELL = ['./', './index.html', './admin.html', './app.css', './boot.js', './common.js', './staff.js', './admin.js', './admin-sales.js', './admin-expenses.js', './admin-actions.js', './admin-reports.js', './admin-unlock.js', './a11y.js', './dock.js', './manifest.webmanifest', './icon-192-v2.png', './icon-512-v2.png', './apple-touch-icon-v2.png', './logo-v2.png'];
/* some hosts send admin.html on to /admin; a saved copy must not remember that it was redirected, or it will not open offline */
const plain = async (r) => r.redirected ? new Response(await r.blob(), { status: r.status, headers: r.headers }) : r;
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(async (u) => { const r = await fetch(u, { cache: 'reload' }); if (!r.ok) throw new Error(u); await c.put(u, await plain(r)); })))); });   // a half-saved copy never replaces the old one
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('ev-billing-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;   // Google Sheet calls and fonts go to the network as normal
  // the page: newest from the internet when online, saved copy when offline
  if (req.mode === 'navigate') {
    const page = /admin(\.html)?$/.test(url.pathname) ? './admin.html' : './index.html';
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(page, c)); } return res; })
      .catch(() => caches.match(page)));
    return;
  }
  // the code and styles: also newest first, so they always match the page; saved copy when offline
  if (/\.(js|css)$/.test(url.pathname)) {
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then(x => x.put(req, c)); return res; } return caches.match(req).then(hit => hit || res); })
      .catch(() => caches.match(req)));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req)));
});
