// FILMIX service worker: caches the app shell only. Never /api, /media or url.json.
// Bump VERSION on every deploy that changes a shell file.
const VERSION = 'filmix-shell-v2';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/main.js',
  'js/api.js',
  'js/config.js',
  'js/discovery.js',
  'js/dom.js',
  'js/store.js',
  'js/util.js',
  'js/tracks.js',
  'js/components.js',
  'js/views/login.js',
  'js/views/profiles.js',
  'js/views/home.js',
  'js/views/title.js',
  'js/views/search.js',
  'js/views/admin.js',
  'js/views/player.js',
  'vendor/hls.esm.min.js',
  'icons/favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
];
const SCOPE = new URL(self.registration.scope);
const SHELL_URLS = new Set(SHELL.map((p) => new URL(p, SCOPE).href));
const NETWORK_TIMEOUT_MS = 3500;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('filmix-shell-') && key !== VERSION) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

function isShell(url) {
  if (url.origin !== SCOPE.origin) return false;
  const clean = url.origin + url.pathname;
  return SHELL_URLS.has(clean);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Only the app shell. url.json, /api and /media (and every other origin) go straight to the network.
  if (!isShell(url) && req.mode !== 'navigate') return;
  if (req.mode === 'navigate' && url.origin !== SCOPE.origin) return;
  event.respondWith(networkFirst(req, req.mode === 'navigate'));
});

// Network first so a deploy is picked up at once; cache when offline or slow.
async function networkFirst(req, isNav) {
  const cache = await caches.open(VERSION);
  const key = isNav ? new URL('index.html', SCOPE).href : req.url.split('?')[0];
  const fromNet = fetch(req).then((res) => {
    if (res.ok && res.type === 'basic') cache.put(key, res.clone());
    return res;
  });
  fromNet.catch(() => {});
  const timeout = new Promise((resolve) => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
  try {
    const res = await Promise.race([fromNet, timeout]);
    if (res) return res;
  } catch { /* offline */ }
  const cached = await cache.match(key);
  if (cached) return cached;
  return fromNet; // nothing cached: wait for the network after all
}
