// Builds src/data/catalog-vn.json: Vietnamese songs from the Apple Music
// catalog (iTunes Search API): titles, albums, artwork, lengths and the
// official 30-second previews. Artist photos come from Deezer.
// No audio is downloaded or stored; full songs play through Spotify when the
// listener connects their Spotify Premium account (see src/lib/spotify.ts).
//
//   node scripts/fetch-vn.mjs
//
// Artists are listed in scripts/vn-sources.mjs. Responses are cached in the
// system temp folder, so running it again is fast.
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { artists, genres } from './vn-sources.mjs'

const OUT = new URL('../src/data/catalog-vn.json', import.meta.url)
const CACHE = path.join(os.tmpdir(), 'spotifree-vn-cache')
const MAX_PER_ARTIST = 15

/** Other names an artist goes by in the Apple Music / Deezer catalogs. */
const ALIASES = {
  mck: ['MCK', 'RPT MCK'],
  den: ['Đen Vâu', 'Đen'],
  'k-icm': ['K-ICM', 'Kicm', 'ICM'],
  'son-tung-m-tp': ['Sơn Tùng M-TP', 'Sơn Tùng MTP', 'SON TUNG M-TP'],
  'hoa-minzy': ['Hòa Minzy', 'Hoà Minzy'],
  'grey-d': ['GREY D', 'Grey D'],
  vu: ['Vũ.', 'Vũ'],
  'bui-truong-linh': ['buitruonglinh', 'Bùi Trường Linh'],
}

// ---------- helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const norm = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

await fs.mkdir(CACHE, { recursive: true })

/** GET with a disk cache. Returns { status, body }. */
async function get(url) {
  const file = path.join(CACHE, createHash('sha1').update(url).digest('hex'))
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch {}
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
      const out = { status: res.status, body: await res.text() }
      if ((res.status === 429 || res.status === 403 || res.status >= 500) && attempt < 3) {
        console.warn(`  ${res.status} ${url.slice(0, 80)}… retrying`)
        await sleep(20_000 * (attempt + 1))
        continue
      }
      await fs.writeFile(file, JSON.stringify(out))
      return out
    } catch (e) {
      if (attempt >= 3) return { status: 0, body: String(e) }
      await sleep(3000)
    }
  }
}

let lastItunes = 0
async function itunes(term) {
  const url = `https://itunes.apple.com/search?${new URLSearchParams({ term, country: 'vn', entity: 'song', limit: '200' })}`
  const file = path.join(CACHE, createHash('sha1').update(url).digest('hex'))
  const cached = await fs.stat(file).then(() => true, () => false)
  if (!cached) {
    // The iTunes Search API allows about 20 requests a minute.
    const wait = lastItunes + 3500 - Date.now()
    if (wait > 0) await sleep(wait)
    lastItunes = Date.now()
  }
  try {
    return JSON.parse((await get(url)).body).results ?? []
  } catch {
    return []
  }
}

/** Title without "(feat. …)", "- Remix" etc., to spot the same song twice. */
const core = (name) => norm(name.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, ''))
const BAD_VERSION =
  /remix|beat|instrumental|karaoke|live|lofi|lo-fi|sped|speed up|slowed|piano ver|version|ver\.|edit\b|mashup|cover|acoustic|reverb|nightcore|tiktok/i
const artUrl = (u, size = 600) => u?.replace(/\/\d+x\d+bb\.(jpg|png)$/, `/${size}x${size}bb.jpg`)
const albumKind = (name) => (/\s-\sSingle$/i.test(name) ? 'Đĩa đơn' : /\s-\sEP$/i.test(name) ? 'EP' : 'Album')

// ---------- build ----------
const outArtists = []
const outAlbums = new Map()
const outTracks = []
const seenTrack = new Set()

for (const [n, artist] of artists.entries()) {
  const names = [...new Set([artist.name, ...(ALIASES[artist.id] ?? [])].map(norm))]
  const credits = (credit) =>
    credit
      .split(/,|&| x | X | ft\.? | feat\.? | và /)
      .map(norm)
      .filter(Boolean)

  const results = []
  for (const term of new Set([artist.name, ...(ALIASES[artist.id] ?? []).slice(0, 1)])) results.push(...(await itunes(term)))

  // The artist's own songs first (named first in the credit), then songs they're featured on.
  const own = []
  const featured = []
  const seenCore = new Set()
  for (const s of results) {
    if (s.kind !== 'song' || !s.previewUrl || seenTrack.has(s.trackId)) continue
    const c = credits(s.artistName)
    if (!c.some((p) => names.includes(p))) continue
    if (BAD_VERSION.test(s.trackName) || BAD_VERSION.test(s.collectionName ?? '')) continue
    const key = core(s.trackName)
    if (!key || seenCore.has(key)) continue
    seenCore.add(key)
    ;(names.includes(c[0]) ? own : featured).push(s)
  }
  const picked = [...own, ...featured].slice(0, MAX_PER_ARTIST)
  if (!picked.length) {
    console.log(`✗ ${artist.name}: không có bài nào`)
    continue
  }

  for (const s of picked) {
    seenTrack.add(s.trackId)
    const albumId = `vn-al-${s.collectionId}`
    const image = artUrl(s.artworkUrl100)
    if (!outAlbums.has(albumId)) {
      outAlbums.set(albumId, {
        id: albumId,
        title: s.collectionName.replace(/\s+-\s+(Single|EP)$/i, ''),
        kind: albumKind(s.collectionName),
        artistId: artist.id,
        genre: artist.genre,
        image,
        year: s.releaseDate ? Number(s.releaseDate.slice(0, 4)) : undefined,
        sourceUrl: s.collectionViewUrl?.replace(/\?.*$/, ''),
        trackIds: [],
      })
    }
    const id = `a${s.trackId}`
    outAlbums.get(albumId).trackIds.push(id)
    outTracks.push({
      id,
      title: s.trackName,
      artistId: artist.id,
      artistName: s.artistName,
      albumId,
      albumTitle: outAlbums.get(albumId).title,
      preview: s.previewUrl,
      image,
      duration: Math.round(s.trackTimeMillis / 1000),
      appleUrl: s.trackViewUrl?.replace(/\?.*$/, ''),
      trackNumber: s.trackNumber,
    })
  }

  // Artist photo from Deezer (500×500).
  let image
  const dz = await get(`https://api.deezer.com/search/artist?${new URLSearchParams({ q: artist.name, limit: '10' })}`)
  try {
    const hit = JSON.parse(dz.body).data?.find((d) => names.includes(norm(d.name)) && !/images\/artist\/\//.test(d.picture_big))
    image = hit?.picture_big
  } catch {}
  image ??= artUrl(picked[0].artworkUrl100)

  const appleArtist = picked.find((s) => names.includes(credits(s.artistName)[0]))?.artistViewUrl?.replace(/\?.*$/, '')
  outArtists.push({ id: artist.id, name: artist.name, genre: artist.genre, genz: !!artist.genz, image, sourceUrl: appleArtist })
  console.log(`[${n + 1}/${artists.length}] ✓ ${artist.name}: ${picked.length} bài (${own.length} bài riêng)`)
}

// Album track lists in album order.
for (const a of outAlbums.values()) {
  a.trackIds.sort((x, y) => (outTracks.find((t) => t.id === x).trackNumber ?? 0) - (outTracks.find((t) => t.id === y).trackNumber ?? 0))
}

// Gen Z Việt: the first songs of each Gen Z artist, interleaved so the mix alternates artists.
const genzLists = artists
  .filter((a) => a.genz)
  .map((a) => outTracks.filter((t) => t.artistId === a.id).slice(0, 5).map((t) => t.id))
const genz = []
for (let i = 0; i < 5; i++) for (const list of genzLists) if (list[i]) genz.push(list[i])

const genreTracks = {
  genz,
  // Nhạc Tết: songs about Tết / spring from every genre.
  tet: outTracks
    .filter((t) => /\b(tet|xuan|nam moi)\b/.test(norm(t.title)) && !/thanh xuan/.test(norm(t.title)))
    .map((t) => t.id),
}

const out = {
  source: {
    name: 'Apple Music',
    note: 'Thông tin bài hát, ảnh bìa và đoạn nghe thử 30 giây từ iTunes Search API; ảnh nghệ sĩ từ Deezer.',
    fetchedAt: new Date().toISOString().slice(0, 10),
  },
  genres,
  genreTracks,
  artists: outArtists,
  albums: [...outAlbums.values()],
  tracks: outTracks.map(({ trackNumber, ...t }) => t),
}
await fs.writeFile(OUT, JSON.stringify(out, null, 1) + '\n')
console.log(
  `\n${outArtists.length} nghệ sĩ, ${out.albums.length} album, ${outTracks.length} bài, ${genz.length} bài Gen Z, ${genreTracks.tet.length} bài Tết`,
)
