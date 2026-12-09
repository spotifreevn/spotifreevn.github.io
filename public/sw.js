// Spotifree service worker: keeps the app shell available offline.
// Audio is not cached here (streams use range requests); local files live in IndexedDB.
// All paths are relative to this file, so the app works at / and in a sub-folder (/spotifree/).
const CACHE = 'spotifree-v2'
const BASE = new URL('./', self.location).href
const INDEX = BASE + 'index.html'
const SHELL = [BASE, INDEX, BASE + 'manifest.webmanifest', BASE + 'favicon.svg', BASE + 'icons/icon-192.png']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('spotifree') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET' || !req.url.startsWith(BASE)) return
  if (req.headers.has('range') || req.destination === 'audio') return
  // Frames (Studio's Deezer bridge) are pages too, but must never be kept as the app shell.
  if (req.destination === 'iframe') return
  // "Is there a newer version?" checks must reach the network, and aren't worth keeping.
  if (req.cache === 'no-store') return

  // Pages: network first so updates show up, fall back to the cached shell offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(INDEX, copy))
          }
          return res
        })
        .catch(() => caches.match(INDEX).then((hit) => hit || Response.error())),
    )
    return
  }

  // Hashed build assets and icons: cache first.
  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone()
            caches.open(CACHE).then((c) => c.put(req, copy))
          }
          return res
        }),
    ),
  )
})
