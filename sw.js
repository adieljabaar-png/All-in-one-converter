/* ============================================================================
   All in one-Converter — Service Worker
   ---------------------------------------------------------------------------
   v14 changes:
     • Bumped cache version for high-speed parallel & WebCodecs/Worker converters
   ========================================================================== */

const VERSION        = 'v18';
const STATIC_CACHE   = `all-in-one-converter-${VERSION}-static`;
const RUNTIME_CACHE  = `all-in-one-converter-${VERSION}-runtime`;

const APP_SHELL = [
  './',
  './index.html'
];

const PRECACHE_CDN = [
  /* Core document / conversion libraries */
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js',
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js',
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  'https://cdn.jsdelivr.net/npm/mammoth@1.6.0/mammoth.browser.min.js',
  'https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js',
  'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',

  /* Image / media helpers */
  'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js',
  'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',

  /* Audio MP3 encoder */
  'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js',

  /* QR generator used by the Scan barcode feature */
  'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js'
];

async function precacheOne(cache, url) {
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (res && res.ok) {
      await cache.put(url, res.clone());
      return res;
    }
  } catch (_) {}

  try {
    const res = await fetch(url, { mode: 'no-cors', credentials: 'omit' });
    if (res) {
      await cache.put(url, res.clone());
      return res;
    }
  } catch (err) {
    console.warn('[All in one-Converter SW] Precache failed for', url, err);
  }
  return null;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    for (const url of APP_SHELL) {
      try {
        await cache.add(url);
      } catch (err) {
        console.warn('[All in one-Converter SW] Could not cache app shell entry', url, err);
      }
    }
    await Promise.all(PRECACHE_CDN.map(url => precacheOne(cache, url)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter(key =>
          (key.startsWith('all-in-one-converter-') || key.startsWith('convertly-')) &&
          !key.startsWith(`all-in-one-converter-${VERSION}-`)
        )
        .map(key => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

async function getCached(req) {
  const runtime = await caches.open(RUNTIME_CACHE);
  const hit = await runtime.match(req, { ignoreSearch: true });
  if (hit) return hit;

  const staticCache = await caches.open(STATIC_CACHE);
  return (await staticCache.match(req, { ignoreSearch: true })) || null;
}

async function serveShell() {
  const staticCache = await caches.open(STATIC_CACHE);
  return (await staticCache.match('./index.html')) ||
         (await staticCache.match('./')) ||
         null;
}

async function cacheFirst(req) {
  const cached = await getCached(req);
  if (cached) return cached;

  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === 'opaque')) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  } catch (_) {
    const shell = await serveShell();
    if (shell) return shell;
    return new Response('Offline — this resource is not cached yet.', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  } catch (_) {
    const cached = await getCached(req);
    if (cached) return cached;

    const shell = await serveShell();
    if (shell) return shell;

    return new Response('Offline — the app shell is not cached yet.', {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);

  if (req.method !== 'GET') return;
  if (url.pathname.startsWith('/_vercel/')) return;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (req.mode === 'navigate' || req.destination === 'document') {
    event.respondWith(networkFirst(req));
    return;
  }

  event.respondWith(cacheFirst(req));
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of allClients) {
      if ('focus' in client) return client.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow('./');
  })());
});