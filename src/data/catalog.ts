import { coverFromString } from '../lib/format'
import type { Album, AlbumType, Artist, Genre, Track } from '../types'
import raw from './catalog.json'
import { t } from '../lib/i18n'

/**
 * Two sources:
 * - Vietnamese music the admin uploads on /admin, stored in Supabase and added
 *   at start-up with addRemoteCatalog() (see lib/remoteCatalog.ts).
 * - catalog.json (`node scripts/fetch-catalog.mjs`): free Creative Commons
 *   music from Jamendo, with licenses and links shown as credit.
 *
 * The lists below are filled in place, so every import sees the uploaded music.
 */
export const catalogSource = raw.source

/** Genres the admin can pick for uploaded songs and albums, by section.
 * Pages only show genres that have music, so long lists cost nothing. Keep ids:
 * songs and albums store them. */
export const VN_GENRES: Genre[] = [
  // Thịnh hành
  { id: 'vpop', name: 'V-Pop', color: '#e8115b', group: 'vn', section: 'Thịnh hành' },
  { id: 'nhactre', name: 'Nhạc Trẻ', color: '#dc148c', group: 'vn', section: 'Thịnh hành' },
  { id: 'genz', name: 'Gen Z Việt', color: '#8c1932', group: 'vn', section: 'Thịnh hành' },
  { id: 'ballad', name: 'Ballad', color: '#8d67ab', group: 'vn', section: 'Thịnh hành' },
  { id: 'rnb', name: 'R&B & Soul', color: '#1e3264', group: 'vn', section: 'Thịnh hành' },
  { id: 'indie', name: 'Indie Việt', color: '#477d95', group: 'vn', section: 'Thịnh hành' },
  { id: 'acoustic', name: 'Acoustic', color: '#7d4b32', group: 'vn', section: 'Thịnh hành' },
  { id: 'cover', name: 'Nhạc Cover', color: '#608108', group: 'vn', section: 'Thịnh hành' },
  { id: 'ost', name: 'Nhạc phim (OST)', color: '#2d46b9', group: 'vn', section: 'Thịnh hành' },
  { id: 'usuk', name: 'Nhạc US-UK', color: '#3a5bd9', group: 'vn', section: 'Thịnh hành' },
  { id: 'kpop', name: 'K-Pop', color: '#e0407b', group: 'vn', section: 'Thịnh hành' },
  // Rap & Điện tử
  { id: 'rap', name: 'Rap Việt', color: '#ba5d07', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'hiphop', name: 'Hip-hop & Trap', color: '#5f8109', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'remix', name: 'Nhạc Remix', color: '#af2896', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'vinahouse', name: 'Vinahouse', color: '#e91e63', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'edm', name: 'EDM Việt', color: '#0d73ec', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'tiktok', name: 'Nhạc hot TikTok', color: '#ff0050', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'melodicrap', name: 'Melodic Rap', color: '#c2551b', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'drill', name: 'Drill', color: '#4a4a6a', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'underground', name: 'Rap Underground', color: '#5c3b1e', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'phonk', name: 'Phonk', color: '#6d1f7a', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'house', name: 'House & Deep House', color: '#1565c0', group: 'vn', section: 'Rap & Điện tử' },
  { id: 'dance', name: 'Dance & Electropop', color: '#d81b60', group: 'vn', section: 'Rap & Điện tử' },
  // Indie & Alternative
  { id: 'alternative', name: 'Alternative', color: '#3d6b5a', group: 'vn', section: 'Indie & Alternative' },
  { id: 'dreampop', name: 'Dream Pop', color: '#7e6bc4', group: 'vn', section: 'Indie & Alternative' },
  { id: 'citypop', name: 'City Pop', color: '#e8743b', group: 'vn', section: 'Indie & Alternative' },
  { id: 'synthpop', name: 'Synth-pop', color: '#8e24aa', group: 'vn', section: 'Indie & Alternative' },
  { id: 'poprock', name: 'Pop Rock', color: '#c62828', group: 'vn', section: 'Indie & Alternative' },
  { id: 'poppunk', name: 'Pop Punk', color: '#ad1457', group: 'vn', section: 'Indie & Alternative' },
  { id: 'metal', name: 'Metal', color: '#37474f', group: 'vn', section: 'Indie & Alternative' },
  { id: 'funk', name: 'Funk & Disco', color: '#ef6c00', group: 'vn', section: 'Indie & Alternative' },
  { id: 'bossanova', name: 'Bossa Nova', color: '#558b2f', group: 'vn', section: 'Indie & Alternative' },
  // Tâm trạng
  { id: 'chill', name: 'Chill & Lo-fi', color: '#27856a', group: 'vn', section: 'Tâm trạng' },
  { id: 'tamtrang', name: 'Nhạc buồn, tâm trạng', color: '#535f8c', group: 'vn', section: 'Tâm trạng' },
  { id: 'tinhyeu', name: 'Nhạc tình yêu', color: '#e1118c', group: 'vn', section: 'Tâm trạng' },
  { id: 'khongloi', name: 'Nhạc không lời', color: '#148a08', group: 'vn', section: 'Tâm trạng' },
  { id: 'rock', name: 'Rock Việt', color: '#e91429', group: 'vn', section: 'Tâm trạng' },
  { id: 'jazz', name: 'Jazz & Blues', color: '#7358ff', group: 'vn', section: 'Tâm trạng' },
  { id: 'vuive', name: 'Nhạc vui, sôi động', color: '#f4a100', group: 'vn', section: 'Tâm trạng' },
  { id: 'chualanh', name: 'Nhạc chữa lành', color: '#2e9e8f', group: 'vn', section: 'Tâm trạng' },
  { id: 'cafe', name: 'Nhạc cà phê', color: '#795548', group: 'vn', section: 'Tâm trạng' },
  { id: 'hoctap', name: 'Nhạc học bài, tập trung', color: '#3f6fb5', group: 'vn', section: 'Tâm trạng' },
  { id: 'ngungon', name: 'Nhạc ngủ ngon', color: '#283593', group: 'vn', section: 'Tâm trạng' },
  { id: 'workout', name: 'Nhạc tập luyện', color: '#e53935', group: 'vn', section: 'Tâm trạng' },
  { id: 'party', name: 'Nhạc tiệc tùng', color: '#c51162', group: 'vn', section: 'Tâm trạng' },
  { id: 'roadtrip', name: 'Nhạc đi đường', color: '#00897b', group: 'vn', section: 'Tâm trạng' },
  // Nhạc xưa & Trữ tình
  { id: 'bolero', name: 'Bolero & Trữ tình', color: '#a56752', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  { id: 'nhacvang', name: 'Nhạc vàng', color: '#c8a200', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  { id: 'quehuong', name: 'Nhạc quê hương', color: '#509bf5', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  { id: 'trinh', name: 'Nhạc Trịnh', color: '#503750', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  { id: 'tienchien', name: 'Nhạc tiền chiến', color: '#6b4a2e', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  { id: 'haingoai', name: 'Nhạc hải ngoại', color: '#1d6e8c', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  { id: '8x9x', name: 'Nhạc 8x 9x', color: '#b06239', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  { id: 'hoaloiviet', name: 'Nhạc Hoa lời Việt', color: '#c32b2b', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  { id: 'nhacxua', name: 'Nhạc xưa', color: '#8a6a4a', group: 'vn', section: 'Nhạc xưa & Trữ tình' },
  // Truyền thống
  { id: 'folk', name: 'Dân gian đương đại', color: '#e13300', group: 'vn', section: 'Truyền thống' },
  { id: 'danca', name: 'Dân ca ba miền', color: '#bc5900', group: 'vn', section: 'Truyền thống' },
  { id: 'cotruyen', name: 'Nhạc cổ truyền', color: '#7a3f17', group: 'vn', section: 'Truyền thống' },
  { id: 'cailuong', name: 'Cải lương', color: '#9b2f4b', group: 'vn', section: 'Truyền thống' },
  { id: 'cachmang', name: 'Nhạc cách mạng', color: '#b3001b', group: 'vn', section: 'Truyền thống' },
  // Theo dịp
  { id: 'tet', name: 'Nhạc Tết', color: '#d84000', group: 'vn', section: 'Theo dịp' },
  { id: 'giangsinh', name: 'Nhạc Giáng sinh', color: '#0b7a3b', group: 'vn', section: 'Theo dịp' },
  { id: 'thieunhi', name: 'Nhạc thiếu nhi', color: '#f59b23', group: 'vn', section: 'Theo dịp' },
  { id: 'thanhca', name: 'Thánh ca & Nhạc Phật', color: '#8c6a3f', group: 'vn', section: 'Theo dịp' },
  { id: 'cuoi', name: 'Nhạc đám cưới', color: '#d4577a', group: 'vn', section: 'Theo dịp' },
  // Khác
  { id: 'vn', name: 'Nhạc Việt khác', color: '#3d5a80', group: 'vn', section: 'Khác' },
]

// Shown in the chosen language (ids stay the same, so stored songs keep their genre).
for (const g of VN_GENRES) {
  const vi = g.name
  Object.defineProperty(g, 'name', { get: () => t(vi), enumerable: true })
}

const ccGenreList: Genre[] = raw.genres.map((g) => ({ ...g, group: 'cc' as const }))

export const genres: Genre[] = [...VN_GENRES, ...ccGenreList]
export const genreById: Record<string, Genre> = Object.fromEntries(genres.map((g) => [g.id, g]))
export const ccGenres = ccGenreList
/** Vietnamese genres that have music (updated when the uploaded catalog loads). */
export let vnGenres: Genre[] = []

export const typeFor = (count: number): AlbumType => (count >= 4 ? 'Album' : count >= 2 ? 'EP' : 'Đĩa đơn')

export const artists: Artist[] = raw.artists.map((a) => ({
  id: a.id,
  name: a.name,
  genre: a.genre,
  sourceUrl: a.sourceUrl,
  cover: { ...coverFromString(a.id), image: a.image },
}))

export const albums: Album[] = raw.albums.map((a) => ({
  id: a.id,
  title: a.title,
  artistId: a.artistId,
  genre: a.genre,
  type: typeFor(a.trackIds.length),
  trackIds: a.trackIds,
  sourceUrl: a.sourceUrl,
  cover: { ...coverFromString(a.id), image: a.image },
}))

export const artistById: Record<string, Artist> = Object.fromEntries(artists.map((a) => [a.id, a]))
export const albumById: Record<string, Album> = Object.fromEntries(albums.map((a) => [a.id, a]))

export const tracks: Track[] = raw.tracks.map((tk) => ({
  id: tk.id,
  title: tk.title,
  artistId: tk.artistId,
  artistName: tk.artistName,
  albumId: tk.albumId,
  albumTitle: tk.albumTitle,
  src: tk.src,
  duration: tk.duration,
  license: tk.license,
  licenseUrl: tk.licenseUrl,
  sourceUrl: tk.sourceUrl,
  cover: albumById[tk.albumId]?.cover ?? { ...coverFromString(tk.id), image: tk.image },
}))

export const catalogTrackById: Record<string, Track> = Object.fromEntries(tracks.map((tk) => [tk.id, tk]))

/** The release's main artists: one, or all of them for a shared single / EP / album. */
export const albumArtistIds = (a: Album) => a.artistIds ?? [a.artistId]
/** "A" or "A, B & C". */
export const albumArtistName = (a: Album) => a.artistName ?? artistById[a.artistId]?.name ?? ''

/** Biggest releases first, shared releases included (they're the artist's own too). */
export const albumsByArtist = (artistId: string) =>
  albums.filter((a) => albumArtistIds(a).includes(artistId)).sort((a, b) => b.trackIds.length - a.trackIds.length)

/** An artist's tracks: their own albums in order, then songs they're featured on. */
export const tracksByArtist = (artistId: string) => {
  const own = albumsByArtist(artistId).flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]).filter(Boolean))
  const ownIds = new Set(own.map((tk) => tk.id))
  const featured = tracks.filter((tk) => !ownIds.has(tk.id) && tk.artistIds?.includes(artistId))
  return [...own, ...featured]
}

// ---------- browsing order ----------
//
// Lists people browse (a genre's artists, releases and songs, the home page) don't
// put whatever was uploaded last first: well-known artists come first, in an order
// that changes each time the app is opened and stays put while it's open.
// "Well-known" = marked "Đã xác minh" in Studio.

const SEED = Math.floor(Math.random() * 2 ** 32)
/** FNV-1a: a quick, well-spread number for a string. */
function hash(s: string) {
  let h = 2166136261 ^ SEED
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  // Final mix, so ids that differ only in their last characters still land far apart.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return (h ^ (h >>> 16)) >>> 0
}
/** The list in this visit's random order (`salt` gives each shelf its own). */
export const shuffled = <T extends { id: string }>(list: T[], salt = '') => [...list].sort((a, b) => hash(salt + a.id) - hash(salt + b.id))

export const isWellKnown = (a: Artist | undefined) => !!a?.verified

/**
 * Artists shown in artist lists (home, genres, "Fan cũng thích"): verified ones, and the main
 * artist of at least one release. Featured and guest artists aren't listed; their pages are
 * still there, linked from the songs they're on.
 */
let mainIds = new Set<string>()
let mainFor = -1
export function isMainArtist(a: Artist | undefined) {
  if (!a) return false
  if (a.verified) return true
  if (mainFor !== albums.length) {
    // Everyone credited as a main artist, shared releases included ("Wala, Thắng, Kế Phúc").
    mainIds = new Set(albums.flatMap(albumArtistIds))
    mainFor = albums.length
  }
  return mainIds.has(a.id)
}
const byWellKnown = (a: Album | Track) =>
  ('trackIds' in a ? albumArtistIds(a) : (a.artistIds ?? [a.artistId])).some((id) => isWellKnown(artistById[id]))
/** Well-known first, each part shuffled. */
function knownFirst<T extends { id: string }>(list: T[], known: (x: T) => boolean, salt: string) {
  return [
    ...shuffled(list.filter(known), salt),
    ...shuffled(
      list.filter((x) => !known(x)),
      salt,
    ),
  ]
}
/** Only the well-known artists, for shelves of "popular" artists; everyone when none is. */
export function wellKnownOnly(list: Artist[]) {
  const known = list.filter(isWellKnown)
  return known.length ? known : list
}

/** A song's genres: its own (a song can have several), or else its release's. */
export function trackGenres(tk: Track | undefined): string[] {
  if (!tk) return []
  if (tk.genres?.length) return tk.genres
  const g = tk.albumId ? albumById[tk.albumId]?.genre : undefined
  return g ? [g] : []
}
/** A release belongs to a genre when that's its genre, or when at least half its songs have it. */
const albumInGenre = (a: Album, genreId: string) =>
  a.genre === genreId ||
  (a.trackIds.length > 0 && a.trackIds.filter((id) => trackGenres(catalogTrackById[id]).includes(genreId)).length * 2 >= a.trackIds.length)

/** A genre's songs (every song that has it), a mix: well-known artists' songs first, shuffled. */
export const tracksByGenre = (genreId: string) =>
  knownFirst(
    albums.flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]).filter((tk) => tk && trackGenres(tk).includes(genreId))),
    byWellKnown,
    genreId,
  )

/** A genre's releases: well-known artists' first, shuffled. */
export const albumsByGenre = (genreId: string) =>
  knownFirst(
    albums.filter((a) => albumInGenre(a, genreId)),
    byWellKnown,
    genreId,
  )

/** A genre's artists (everyone with songs in it): well-known first, shuffled. */
export const artistsByGenre = (genreId: string) =>
  knownFirst(
    artists.filter((a) => (a.genres?.length ? a.genres.includes(genreId) : a.genre === genreId) && isMainArtist(a)),
    isWellKnown,
    genreId,
  )

/** Whether an artist / album is Vietnamese (uploaded) music. */
export const isVn = (genreId: string) => genreById[genreId]?.group === 'vn'

/** Uploaded artists for the home page, in today's order (see homeArtists). */
export let featuredArtists: Artist[] = []
/** Uploaded releases, newest first. */
export let latestAlbums: Album[] = []

/** Free (Creative Commons) albums with several tracks, one per artist. */
export const featuredAlbums: Album[] = (() => {
  const seen = new Set<string>()
  return albums
    .filter((a) => !isVn(a.genre))
    .sort((a, b) => b.trackIds.length - a.trackIds.length)
    .filter((a) => {
      if (a.trackIds.length < 3 || seen.has(a.artistId)) return false
      seen.add(a.artistId)
      return true
    })
})()

/**
 * Every main artist with songs is on the home page by itself (see isMainArtist): nobody
 * has to be picked. The artists of the newest releases move up, verified artists a
 * little, and a random part that changes each day keeps the page fresh (so the
 * spotlight isn't always the latest upload).
 */
/**
 * Who opens the home page, in this order: the best-known names among young listeners. They
 * take turns on the stage and lead the artist shelves; everyone else follows as below.
 * Names are matched as written in Studio (case aside).
 */
const SPOTLIGHT = ['RPT MCK', 'VSTRA', 'Hngle', 'SUNI', 'Ngọt']
const spotlightRank = (a: Artist) => SPOTLIGHT.findIndex((n) => n.normalize('NFC').toLowerCase() === a.name.normalize('NFC').toLowerCase())

function homeArtists(list: Artist[], newestFirst: Album[]) {
  const release = new Map<string, number>()
  newestFirst.forEach((al, i) => albumArtistIds(al).forEach((id) => release.has(id) || release.set(id, i)))
  const day = Math.floor(Date.now() / 86_400_000)
  const score = (a: Artist) => {
    const star = spotlightRank(a)
    if (star >= 0) return 100 - star
    const r = release.get(a.id) ?? Infinity
    const fresh = r < 3 ? 2 : r < 8 ? 1 : 0
    return fresh + (a.verified ? 1 : 0) + (hash(`${day}:${a.id}`) / 2 ** 32) * 2.5
  }
  return list
    .filter((a) => isMainArtist(a) && tracksByArtist(a.id).length > 0)
    .map((a) => ({ a, s: score(a) }))
    .sort((x, y) => y.s - x.s)
    .map((x) => x.a)
}

/** Add the admin's uploaded music (already converted, newest first) to the catalog. */
export function addRemoteCatalog(data: { artists: Artist[]; albums: Album[]; tracks: Track[] }) {
  for (const a of data.artists) {
    artists.push(a)
    artistById[a.id] = a
  }
  for (const a of data.albums) {
    albums.push(a)
    albumById[a.id] = a
  }
  for (const tk of data.tracks) {
    tracks.push(tk)
    catalogTrackById[tk.id] = tk
  }
  latestAlbums = data.albums
  featuredArtists = homeArtists(data.artists, data.albums)
  // Genres with music in them: a release's genre, or any song's.
  const used = new Set([...albums.map((a) => a.genre), ...data.tracks.flatMap((tk) => tk.genres ?? [])])
  vnGenres = VN_GENRES.filter((g) => used.has(g.id))
}
