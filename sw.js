// Offline support. The big model files are cached once; app files always try the network first so updates show up.
const CACHE = 'facet-v1';
// Everything the app needs, saved on the first visit. Add new files here.
const APP = ['./', 'style.css', 'app.js', 'engine.js', 'camera.js', 'draw.js', 'mesh-data.js', 'analysis.js', 'haircut.js',
  'manifest.webmanifest', 'icons/favicon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const VENDOR = ['vision_bundle.mjs', 'face_landmarker.task', 'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm']
  .map((f) => 'vendor/mediapipe/' + f);
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  const missing = [];
  for (const f of VENDOR) if (!(await cache.match(f))) missing.push(f);
  await cache.addAll([...APP.map((f) => new Request(f, { cache: 'no-cache' })), ...missing]);
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('facet-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (url.pathname.includes('/vendor/')) {
      const hit = await cache.match(e.request);
      if (hit) return hit;
    }
    try {
      const res = await fetch(e.request);
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch (err) {
      const hit = await cache.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
