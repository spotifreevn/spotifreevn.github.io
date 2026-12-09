// Spotifree service worker: keeps the app shell available offline.
// Songs and pictures from Supabase Storage are kept on this device after the first time (see media()):
// Supabase's free plan has a monthly bandwidth limit, and every replay used to download the song again.
// Downloaded-for-offline songs live in IndexedDB, not here.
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

// ---------- Songs and pictures (Supabase Storage) ----------

const MEDIA = 'spotifree-media-v1'
const STORAGE = /^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/(audio|images)\//
/** How many files of each kind to keep (oldest go first): about 80 songs is ~300 MB. */
const KEEP = { audio: 80, images: 600 }
/** Files being looked up or downloaded right now: url → the whole file once it's in. */
const fetching = new Map()

const typed = (blob, type) => (blob.type || !type ? blob : new Blob([blob], { type }))

async function trim(cache, kind) {
  const keys = (await cache.keys()).filter((r) => r.url.includes('/public/' + kind + '/'))
  for (const r of keys.slice(0, Math.max(0, keys.length - KEEP[kind]))) await cache.delete(r)
}

/** Keep a file once it has all come in; resolves to the whole file. */
async function keepWhenDone(url, kind, body, type) {
  const blob = typed(await new Response(body).blob(), type)
  const cache = await caches.open(MEDIA)
  await cache.put(url, new Response(blob, { headers: { 'Content-Type': blob.type, 'Content-Length': String(blob.size) } }))
  void trim(cache, kind)
  return blob
}

/** The part asked for ("bytes=100-", "bytes=0-499", "bytes=-500"), as a response. */
function part(blob, range) {
  const size = blob.size
  const headers = { 'Content-Type': blob.type, 'Accept-Ranges': 'bytes' }
  const m = /^bytes=(\d*)-(\d*)$/.exec(range || '')
  if (!m) return new Response(blob, { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
  const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1])
  const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: { ...headers, 'Content-Length': String(end - start + 1), 'Content-Range': 'bytes ' + start + '-' + end + '/' + size },
  })
}

/**
 * A song or picture: from this device when it's been downloaded before. Otherwise it's downloaded once,
 * in full, and plays while it comes in (no waiting for the whole file); it's kept when it's all in.
 */
async function media(req, kind) {
  const url = req.url
  const range = req.headers.get('range')
  const pending = fetching.get(url)
  // Already being looked up or coming in (a second request, a jump ahead in the song): answer from the whole file.
  if (pending) return part(await pending, range)
  const from = /^bytes=(\d*)-/.exec(range || '')
  if (from && from[1] !== '0') {
    // A jump into a song nobody is fetching: from this device if it's here, else just that part, as before.
    const hit = await (await caches.open(MEDIA)).match(url)
    return hit ? part(await hit.blob(), range) : fetch(req)
  }
  // The first to ask for it: claim it before anything else can ask, so it's never downloaded twice.
  let settle
  const whole = new Promise((ok, fail) => (settle = { ok, fail }))
  whole.then(
    () => fetching.delete(url),
    () => fetching.delete(url),
  )
  fetching.set(url, whole)
  try {
    const hit = await (await caches.open(MEDIA)).match(url)
    if (hit) {
      const blob = await hit.blob()
      settle.ok(blob)
      return part(blob, range)
    }
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' })
    if (!res.ok || !res.body) {
      settle.fail(new Error(String(res.status)))
      return res
    }
    const type = res.headers.get('Content-Type') || ''
    const size = res.headers.get('Content-Length')
    const [play, keep] = res.body.tee()
    keepWhenDone(url, kind, keep, type).then(settle.ok, settle.fail)
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' }
    if (size) headers['Content-Length'] = size
    if (range && size) {
      headers['Content-Range'] = 'bytes 0-' + (Number(size) - 1) + '/' + size
      return new Response(play, { status: 206, headers })
    }
    return new Response(play, { status: 200, headers })
  } catch (err) {
    settle.fail(err)
    throw err
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  const kept = req.method === 'GET' && req.cache !== 'no-store' && STORAGE.exec(req.url)
  if (kept) {
    // Anything that goes wrong here: just ask the network as before.
    event.respondWith(media(req, kept[1]).catch(() => fetch(req)))
    return
  }
  if (req.method !== 'GET' || !req.url.startsWith(BASE)) return
  if (req.headers.has('range') || req.destination === 'audio') return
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
