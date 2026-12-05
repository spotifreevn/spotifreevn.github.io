// Builds src/data/catalog-vn.json: Vietnamese songs that play through official
// YouTube music videos (embedded, which YouTube allows), with titles, albums,
// artwork and lengths from the Apple Music catalog (iTunes Search API) and
// artist photos from Deezer. No audio or lyrics are copied.
//
//   node scripts/fetch-vn.mjs
//
// Artists and seed videos are listed in scripts/vn-sources.mjs. Responses are
// cached in the system temp folder, so running it again is fast.
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { artists, genres } from './vn-sources.mjs'

const OUT = new URL('../src/data/catalog-vn.json', import.meta.url)
const CACHE = path.join(os.tmpdir(), 'spotifree-vn-cache')
const MAX_PER_ARTIST = 12
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36'

/** Other names an artist goes by in the Apple Music / Deezer catalogs. */
const ALIASES = {
  mck: ['MCK', 'RPT MCK'],
  den: ['Đen Vâu', 'Đen'],
  'k-icm': ['K-ICM', 'Kicm', 'ICM'],
  'son-tung-m-tp': ['Sơn Tùng M-TP', 'Sơn Tùng MTP', 'SON TUNG M-TP'],
  'hoa-minzy': ['Hòa Minzy', 'Hoà Minzy'],
  'grey-d': ['GREY D', 'Grey D', 'Dương Đoàn Hoàng Dương'],
  vu: ['Vũ.', 'Vũ'],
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
const has = (hay, needle) => needle && ` ${hay} `.includes(` ${needle} `)
const decode = (s) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')

await fs.mkdir(CACHE, { recursive: true })

/** GET with a disk cache. Returns { status, body }. */
async function get(url, { ua = false } = {}) {
  const file = path.join(CACHE, createHash('sha1').update(url).digest('hex'))
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'))
  } catch {}
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        headers: ua ? { 'User-Agent': UA, 'Accept-Language': 'vi,en' } : {},
        signal: AbortSignal.timeout(20_000),
      })
      const out = { status: res.status, body: await res.text() }
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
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
  const r = await get(url)
  try {
    return JSON.parse(r.body).results ?? []
  } catch {
    return []
  }
}

async function oembed(id) {
  const r = await get(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`)
  if (r.status !== 200) return null // private, removed, or embedding turned off
  const j = JSON.parse(r.body)
  return { id, title: j.title, author: j.author_name, authorUrl: j.author_url }
}

async function channelIdOf(authorUrl) {
  const r = await get(authorUrl, { ua: true })
  return r.body.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ?? r.body.match(/channel\/(UC[\w-]{22})/)?.[1]
}

async function feed(param) {
  const r = await get(`https://www.youtube.com/feeds/videos.xml?${param}`)
  if (r.status !== 200) return []
  return [...r.body.matchAll(/<entry>[\s\S]*?<yt:videoId>([^<]+)<\/yt:videoId>[\s\S]*?<title>([^<]*)<\/title>/g)].map((m) => ({
    id: m[1],
    title: decode(m[2]),
  }))
}

// Videos that aren't the song itself.
const NOISE =
  /\b(teaser|trailer|behind|making|bts|reaction|react|reacts|shorts|karaoke|instrumental|beat|live|concert|lien khuc|lk|tuyen tap|playlist|mix|hour|remix|cover|practice|tiktok|preview|snippet|vietsub|lofi|lo fi|sped|speed|piano ver|challenge|vlog|interview|phong van|tap \d+|ep \d+|episode|show|fancam|stage|dance|full album|album mix|nhac xuan thuy nga|paris by night|performance|nhac hoi|day \d+)\b/
const SEED_NOISE = /\b(reaction|react|reacts|cover|karaoke|hour|teaser|trailer|behind|making|lien khuc|lk|tuyen tap|by pnccn)\b/

/** Song part of a video title: drops the artist names, "(Official Music Video)" and the like. */
function titleFromVideo(raw, names) {
  let t = raw
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[(（][^)）]*(official|mv|m\/v|video|4k|prod|lyric|visualizer|audio|ft\.|feat|sáng tác|sang tac)[^)）]*[)）]/gi, ' ')
    .replace(/\s+(l|\/)\s+/g, ' | ') // "KAI ĐINH l ĐIỀU BUỒN NHẤT", "Giờ Thì / buitruonglinh"
    .replace(/\s*\|\s*/g, ' | ')
  const parts = t
    .split(/\s[|\-–—]\s|\s\|\s|:\s/)
    .map((s) =>
      s
        .replace(/['‘’"“”]/g, '')
        .replace(/\b(official\s+)?(music\s+video|mv|m\/v)\b/gi, '')
        .replace(/[\s!]+$/, (m) => (m.includes('!') ? '!' : ''))
        .trim(),
    )
    .filter(Boolean)
  const good = parts.filter((p) => {
    const n = norm(p)
    if (!n) return false
    if (/^(official|mv|m v|music video|lyric|visualizer|ofiicial|4k)/.test(n) || /official (music )?video|official mv/.test(n)) return false
    return !names.some((a) => has(n, a)) && !/\b(ft|feat|x)\b/.test(n.split(' ')[0])
  })
  let title = (good[0] ?? parts[0] ?? raw).replace(/\s+(ft|feat)\.?\s.*$/i, '').trim()
  // ALL CAPS → Title Case (Vietnamese titles are usually capitalised per word).
  if (title === title.toUpperCase() && /[A-ZÀ-Ỹ]/.test(title)) {
    title = title
      .toLowerCase()
      .replace(/(^|\s)(\p{L})/gu, (_, s, c) => s + c.toUpperCase())
      .replace(/\b(Ii|Iii|Iv)\b/g, (m) => m.toUpperCase()) // "Cao Nguyên Đá II"
  }
  return title
}

/** Title of a catalog song without "(feat. …)", "- Remix" etc., for matching against video titles. */
const core = (name) => norm(name.replace(/\s*[([].*?[)\]]/g, '').replace(/\s+-\s+.*$/, '').replace(/\s+(ft|feat)\.?\s.*$/i, ''))
const BAD_VERSION = /remix|beat|instrumental|karaoke|live|lofi|lo-fi|acoustic|sped|speed up|piano|version|ver\.|edit|mashup|cover/i

function matchSong(videoTitle, songs) {
  const vt = norm(videoTitle)
  let best
  for (const s of songs) {
    const c = core(s.trackName)
    if (c.length < 2 || !has(vt, c)) continue
    if (BAD_VERSION.test(s.trackName) && !BAD_VERSION.test(videoTitle)) continue
    const score = c.length * 10 - (BAD_VERSION.test(s.collectionName ?? '') ? 5 : 0)
    if (
      !best ||
      score > best.score ||
      (score === best.score && (s.releaseDate ?? '9') < (best.song.releaseDate ?? '9'))
    ) {
      best = { score, song: s }
    }
  }
  return best?.song
}

const artUrl = (u, size = 600) => u?.replace(/\/\d+x\d+bb\.(jpg|png)$/, `/${size}x${size}bb.jpg`)

// ---------- build ----------
const outArtists = []
const outAlbums = new Map()
const outTracks = []
const seenVideo = new Set()

for (const [n, artist] of artists.entries()) {
  console.log(`[${n + 1}/${artists.length}] ${artist.name}…`)
  const names = [...new Set([artist.name, ...(ALIASES[artist.id] ?? [])].map(norm))]
  const isArtist = (credit) =>
    credit
      .split(/,|&| x | X | ft\.? | feat\.? | và /)
      .map(norm)
      .some((p) => names.includes(p))

  // 1. Seeds → which channel is the artist's own.
  const seedInfo = (await Promise.all(artist.seeds.map(oembed))).filter(Boolean)
  const tally = new Map()
  for (const v of seedInfo) {
    if (names.some((n) => has(norm(v.author), n)) || !tally.size) tally.set(v.authorUrl, (tally.get(v.authorUrl) ?? 0) + 1)
  }
  const homeUrl = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const channelId = artist.channel ?? (homeUrl ? await channelIdOf(homeUrl) : undefined)
  const channelUrl = channelId ? `https://www.youtube.com/channel/${channelId}` : homeUrl
  const isHome = (v) => v.authorUrl === homeUrl || names.some((n) => has(norm(v.author), n))

  // 2. Apple Music songs credited to the artist.
  const songs = []
  for (const term of new Set([artist.name, ...(ALIASES[artist.id] ?? []).slice(0, 1)])) {
    for (const s of await itunes(term)) if (s.kind === 'song' && isArtist(s.artistName)) songs.push(s)
  }

  // 3. Candidate videos: seeds first, then the official playlists and the channel's latest uploads.
  const candidates = []
  for (const v of seedInfo) {
    if (!isHome(v) && !artist.channel) {
      console.log(`  skip (other channel: ${v.author}) ${v.title}`)
      continue
    }
    if (SEED_NOISE.test(norm(v.title))) continue
    candidates.push({ ...v, from: 'seed' })
  }
  const extra = [
    ...(await Promise.all((artist.playlists ?? []).map((p) => feed(`playlist_id=${p}`)))).flat().map((v) => ({ ...v, from: 'playlist' })),
    ...(channelId ? (await feed(`channel_id=${channelId}`)).map((v) => ({ ...v, from: 'channel' })) : []),
  ]
  for (const v of extra) {
    if (candidates.some((c) => c.id === v.id)) continue
    if (NOISE.test(norm(v.title)) || v.title.includes('#')) continue
    candidates.push(v)
  }

  // 4. Keep embeddable videos, matched to a song when possible.
  const kept = []
  const seenTitle = new Set()
  for (const v of candidates) {
    if (kept.length >= MAX_PER_ARTIST) break
    if (seenVideo.has(v.id)) continue
    const song = matchSong(v.title, songs)
    if (!song && v.from === 'channel') continue // unmatched uploads are often vlogs or clips
    const info = v.from === 'seed' ? v : await oembed(v.id)
    if (!info) continue
    const title = song ? song.trackName.replace(/\s*\((feat|ft)\.[^)]*\)/i, '') : titleFromVideo(v.title, names)
    const key = norm(title)
    if (!key || seenTitle.has(key)) continue
    seenTitle.add(key)
    seenVideo.add(v.id)
    kept.push({ v, song, title })
  }

  if (!kept.length) {
    console.log(`✗ ${artist.name}: no usable videos`)
    continue
  }

  // 5. Albums and tracks.
  for (const { v, song, title } of kept) {
    const albumId = song ? `vn-al-${song.collectionId}` : `vn-al-y${v.id}`
    const image = song ? artUrl(song.artworkUrl100) : `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`
    if (!outAlbums.has(albumId)) {
      const albumTitle = song ? song.collectionName.replace(/\s+-\s+(Single|EP)$/i, '') : title
      outAlbums.set(albumId, {
        id: albumId,
        title: albumTitle,
        artistId: artist.id,
        genre: artist.genre,
        image,
        year: song?.releaseDate ? Number(song.releaseDate.slice(0, 4)) : undefined,
        sourceUrl: song?.collectionViewUrl?.replace(/\?.*$/, ''),
        trackIds: [],
      })
    }
    const id = `y${v.id}`
    outAlbums.get(albumId).trackIds.push(id)
    outTracks.push({
      id,
      title,
      artistId: artist.id,
      artistName: song?.artistName ?? artist.name,
      albumId,
      albumTitle: outAlbums.get(albumId).title,
      youtubeId: v.id,
      preview: song?.previewUrl,
      image,
      duration: song?.trackTimeMillis ? Math.round(song.trackTimeMillis / 1000) : undefined,
      // Keep "?i=<track id>", which points the link at the song rather than its album.
      appleUrl: song?.trackViewUrl?.replace(/&.*$/, ''),
      videoTitle: v.title,
    })
  }

  // 6. Artist photo from Deezer.
  let image
  const dz = await get(`https://api.deezer.com/search/artist?${new URLSearchParams({ q: artist.name, limit: '10' })}`)
  try {
    const hit = JSON.parse(dz.body).data?.find((d) => names.includes(norm(d.name)) && !/\/artist\/\/|images\/artist\/\//.test(d.picture_xl))
    image = hit?.picture_big // 500×500: plenty for cards and headers, and loads fast
  } catch {}
  image ??= outAlbums.get(outTracks.find((t) => t.artistId === artist.id).albumId).image

  outArtists.push({ id: artist.id, name: artist.name, genre: artist.genre, genz: !!artist.genz, image, sourceUrl: channelUrl })
  const matched = kept.filter((k) => k.song).length
  console.log(`✓ ${artist.name}: ${kept.length} bài (${matched} khớp Apple Music) — ${channelUrl ?? 'no channel'}`)
}

// Gen Z Việt: the first songs of each Gen Z artist, interleaved so the mix alternates artists.
const genzLists = artists
  .filter((a) => a.genz)
  .map((a) => outTracks.filter((t) => t.artistId === a.id).slice(0, 4).map((t) => t.id))
const genz = []
for (let i = 0; i < 4; i++) for (const list of genzLists) if (list[i]) genz.push(list[i])

const genreTracks = {
  genz,
  // Nhạc Tết: songs about Tết / spring from every genre.
  tet: outTracks
    .filter((t) => /\b(tet|xuan|nam moi)\b/.test(norm(t.title)) && !/thanh xuan/.test(norm(t.title)))
    .map((t) => t.id),
}

const out = {
  source: {
    name: 'YouTube (MV chính thức) + Apple Music',
    note: 'Phát qua trình phát YouTube nhúng; thông tin bài hát từ iTunes Search API; ảnh nghệ sĩ từ Deezer.',
    fetchedAt: new Date().toISOString().slice(0, 10),
  },
  genres,
  genreTracks,
  artists: outArtists,
  albums: [...outAlbums.values()],
  tracks: outTracks,
}
await fs.writeFile(OUT, JSON.stringify(out, null, 1) + '\n')
console.log(`\n${outArtists.length} nghệ sĩ, ${out.albums.length} album, ${outTracks.length} bài, ${genz.length} bài Gen Z, ${genreTracks.tet.length} bài Tết → ${OUT.pathname}`)
