// Builds src/data/catalog.json from real Creative Commons music on Jamendo,
// found through the Openverse API (https://api.openverse.org, no key needed).
//
//   node scripts/fetch-catalog.mjs
//
// For each genre it searches Openverse, picks a few artists with real albums,
// then pulls more tracks by those artists so albums have several songs.
// Only licenses that allow sharing are used; attribution is stored per track
// and shown in the app.
import { writeFile } from 'node:fs/promises'

const API = 'https://api.openverse.org/v1/audio/'
const OUT = new URL('../src/data/catalog.json', import.meta.url)

/** Vietnamese label, search terms, card color. */
const GENRES = [
  { id: 'chill', name: 'Chill & Lo-fi', queries: ['lofi', 'chill'], color: '#4b6cb7' },
  { id: 'pop', name: 'Pop', queries: ['pop'], color: '#e13300' },
  { id: 'electronic', name: 'Electronic', queries: ['electronic', 'edm'], color: '#7d4bd6' },
  { id: 'rock', name: 'Rock', queries: ['rock'], color: '#c0392b' },
  { id: 'jazz', name: 'Jazz', queries: ['jazz'], color: '#b8860b' },
  { id: 'acoustic', name: 'Acoustic', queries: ['acoustic'], color: '#2e8b57' },
  { id: 'piano', name: 'Piano', queries: ['piano'], color: '#57606f' },
  { id: 'ambient', name: 'Ambient', queries: ['ambient'], color: '#16768c' },
  { id: 'hiphop', name: 'Hip-hop', queries: ['hiphop'], color: '#ba5d07' },
]

const ARTISTS_PER_GENRE = 4
const MAX_TRACKS_PER_ARTIST = 10
const MIN_SECONDS = 70
const MAX_SECONDS = 10 * 60

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Two pages of 20 (the anonymous maximum page size). */
async function search(params) {
  const first = await searchPage({ ...params, page: '1' })
  return first.length < 20 ? first : first.concat(await searchPage({ ...params, page: '2' }))
}

async function searchPage(params) {
  const url = `${API}?${new URLSearchParams({ source: 'jamendo', category: 'music', page_size: '20', ...params })}`
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'spotifree-catalog-builder' } })
    if (res.status === 429) {
      await sleep(15000)
      continue
    }
    if (res.status === 400 || res.status === 401) return [] // e.g. page past the end of results
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    await sleep(700) // stay well under the anonymous burst limit
    return (await res.json()).results
  }
  throw new Error(`rate limited: ${url}`)
}

const idFrom = (url, kind) => url?.match(new RegExp(`/${kind}/(\\d+)`))?.[1]

/** Openverse returns some names HTML-escaped ("Jazyus &amp; EdSeGaMe"). */
const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')

// A performer can license their recording but not someone else's song, so skip
// covers and remixes of well-known copyrighted songs (Christmas pop standards etc.).
const NOT_ORIGINAL =
  /\bcover\b|christmas|jingle|navidad|santa claus|holly jolly|over the rainbow|where'?s my mind|depeche|beatles|nirvana|\bvs\.? /i

function usable(r) {
  const secs = (r.duration ?? 0) / 1000
  return (
    !r.mature &&
    !NOT_ORIGINAL.test(`${r.title} ${r.audio_set?.title ?? ''}`) &&
    r.url &&
    r.audio_set?.foreign_landing_url &&
    idFrom(r.audio_set.foreign_landing_url, 'album') &&
    idFrom(r.creator_url, 'artist') &&
    secs >= MIN_SECONDS &&
    secs <= MAX_SECONDS
  )
}

const slug = (s) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)

const artists = new Map() // jamendo artist id -> artist
const albums = new Map() // jamendo album id -> album
const tracks = new Map() // jamendo track id -> track

function addTrack(raw, genreId) {
  const r = {
    ...raw,
    title: decode(raw.title),
    creator: decode(raw.creator),
    audio_set: { ...raw.audio_set, title: decode(raw.audio_set.title) },
  }
  const jamendoTrackId = idFrom(r.foreign_landing_url, 'track') ?? r.id
  if (tracks.has(jamendoTrackId)) return
  const artistJid = idFrom(r.creator_url, 'artist')
  const albumJid = idFrom(r.audio_set.foreign_landing_url, 'album')

  if (!artists.has(artistJid)) {
    artists.set(artistJid, {
      id: `${slug(r.creator)}-${artistJid}`,
      name: r.creator,
      genre: genreId,
      image: `https://usercontent.jamendo.com?type=artist&id=${artistJid}&width=500`,
      sourceUrl: r.creator_url,
    })
  }
  const artist = artists.get(artistJid)

  if (!albums.has(albumJid)) {
    albums.set(albumJid, {
      id: `${slug(r.audio_set.title)}-${albumJid}`,
      title: r.audio_set.title,
      artistId: artist.id,
      genre: genreId,
      image: `https://usercontent.jamendo.com?type=album&id=${albumJid}&width=500`,
      sourceUrl: r.audio_set.foreign_landing_url,
      trackIds: [],
    })
  }
  const album = albums.get(albumJid)

  const track = {
    id: `t${jamendoTrackId}`,
    title: r.title,
    artistId: artist.id,
    artistName: artist.name,
    albumId: album.id,
    albumTitle: album.title,
    src: r.url,
    image: album.image,
    duration: Math.round(r.duration / 1000),
    license: `CC ${r.license.toUpperCase()} ${r.license_version}`,
    licenseUrl: r.license_url,
    sourceUrl: r.foreign_landing_url,
  }
  tracks.set(jamendoTrackId, track)
  album.trackIds.push(track.id)
}

for (const genre of GENRES) {
  // 1. Find artists for this genre.
  const found = []
  for (const q of genre.queries) {
    let results = await search({ q, license_type: 'commercial' })
    if (results.filter(usable).length < 10) results = results.concat(await search({ q, license_type: 'all-cc' }))
    for (const r of results.filter(usable)) {
      const aid = idFrom(r.creator_url, 'artist')
      // `creator` stays raw: it is sent back to the API to find more tracks by this artist.
      if (!artists.has(aid) && !found.some((f) => f.aid === aid)) found.push({ aid, name: r.creator })
    }
  }
  const picked = found.slice(0, ARTISTS_PER_GENRE)

  // 2. Pull more tracks by each picked artist so albums are not single songs.
  for (const { name, aid } of picked) {
    const results = (await search({ creator: name, license_type: 'all-cc' })).filter(
      (r) => usable(r) && idFrom(r.creator_url, 'artist') === aid,
    )
    for (const r of results.slice(0, MAX_TRACKS_PER_ARTIST)) addTrack(r, genre.id)
  }
  console.log(`${genre.name}: ${picked.map((p) => p.name).join(', ')}`)
}

const catalog = {
  generatedAt: new Date().toISOString(),
  source: 'Jamendo via Openverse (Creative Commons)',
  genres: GENRES.map(({ id, name, color }) => ({ id, name, color })),
  artists: [...artists.values()],
  albums: [...albums.values()].filter((a) => a.trackIds.length > 0),
  tracks: [...tracks.values()],
}

await writeFile(OUT, JSON.stringify(catalog, null, 1) + '\n')
console.log(
  `\n${catalog.artists.length} artists, ${catalog.albums.length} albums, ${catalog.tracks.length} tracks -> src/data/catalog.json`,
)
