import { hashString } from '../lib/format'
import type { Album, Artist, Genre, Track } from '../types'

/**
 * Demo catalog. Artists and albums are fictional; the audio files are the
 * free demo tracks published by SoundHelix (https://www.soundhelix.com).
 * Replace this file with your own catalog or an API when you have real content.
 */
const soundHelix = (n: number) => `https://www.soundhelix.com/examples/mp3/SoundHelix-Song-${n}.mp3`

export const genres: Genre[] = [
  { id: 'synthwave', name: 'Synthwave', color: '#8d3fc4' },
  { id: 'ambient', name: 'Ambient', color: '#1e7a8c' },
  { id: 'indie', name: 'Indie', color: '#c9512a' },
  { id: 'electronic', name: 'Electronic', color: '#2d46b9' },
  { id: 'lofi', name: 'Lo-fi', color: '#477d95' },
]

export const artists: Artist[] = [
  {
    id: 'neon-harbor',
    name: 'Neon Harbor',
    monthlyListeners: 2847120,
    genre: 'synthwave',
    cover: { hue: 290, hue2: 210, shape: 3 },
    bio: 'Bộ đôi synthwave đến từ một thành phố cảng không có thật, chuyên viết nhạc cho những chuyến xe đêm dài. Âm thanh của họ pha trộn synth analog thập niên 80 với nhịp điệu điện tử hiện đại.',
  },
  {
    id: 'lena-moravec',
    name: 'Lena Moravec',
    monthlyListeners: 964301,
    genre: 'ambient',
    cover: { hue: 190, hue2: 240, shape: 1 },
    bio: 'Nghệ sĩ piano và nhà soạn nhạc ambient. Những bản nhạc của Lena được thu âm trong một căn phòng kính nhỏ, nơi tiếng mưa trở thành một nhạc cụ.',
  },
  {
    id: 'static-orchard',
    name: 'Static Orchard',
    monthlyListeners: 1532877,
    genre: 'indie',
    cover: { hue: 20, hue2: 350, shape: 0 },
    bio: 'Ban nhạc indie rock bốn thành viên, nổi tiếng với tiếng guitar thô ráp và những đoạn điệp khúc ai cũng hát theo được.',
  },
  {
    id: 'kairo-vance',
    name: 'Kairo Vance',
    monthlyListeners: 3410559,
    genre: 'electronic',
    cover: { hue: 220, hue2: 160, shape: 2 },
    bio: 'Nhà sản xuất nhạc điện tử với những set diễn kéo dài đến bình minh. Kairo kết hợp nhịp breakbeat với giai điệu mang chất điện ảnh.',
  },
  {
    id: 'song-dem',
    name: 'Sóng Đêm',
    monthlyListeners: 718244,
    genre: 'lofi',
    cover: { hue: 200, hue2: 30, shape: 1 },
    bio: 'Dự án lo-fi từ Sài Gòn: tiếng mưa, tiếng xe và những vòng hòa âm chậm rãi dành cho các buổi tối học bài.',
  },
]

type AlbumDef = Omit<Album, 'trackIds'> & { tracks: [title: string, soundHelixNo: number][] }

const albumDefs: AlbumDef[] = [
  {
    id: 'midnight-transit',
    title: 'Midnight Transit',
    artistId: 'neon-harbor',
    year: 2024,
    type: 'Album',
    genre: 'synthwave',
    cover: { hue: 300, hue2: 230, shape: 3 },
    tracks: [['Last Train Home', 1], ['Chrome Horizon', 2], ['Neon Rain', 3], ['Đèn Đường Tím', 4]],
  },
  {
    id: 'glass-rooms',
    title: 'Glass Rooms',
    artistId: 'lena-moravec',
    year: 2023,
    type: 'Album',
    genre: 'ambient',
    cover: { hue: 185, hue2: 250, shape: 1 },
    tracks: [['Morning Glass', 5], ['Quiet Hours', 6], ['Paper Moon', 7]],
  },
  {
    id: 'rust-and-bloom',
    title: 'Rust & Bloom',
    artistId: 'static-orchard',
    year: 2022,
    type: 'EP',
    genre: 'indie',
    cover: { hue: 15, hue2: 340, shape: 0 },
    tracks: [['Rust & Bloom', 8], ['Kitchen Lights', 9], ['Running Out of Summer', 10]],
  },
  {
    id: 'signal-fire',
    title: 'Signal Fire',
    artistId: 'kairo-vance',
    year: 2025,
    type: 'Album',
    genre: 'electronic',
    cover: { hue: 210, hue2: 150, shape: 2 },
    tracks: [['Signal Fire', 11], ['Low Orbit', 12], ['Pulse Theory', 13]],
  },
  {
    id: 'pho-mua',
    title: 'Phố Mưa',
    artistId: 'song-dem',
    year: 2024,
    type: 'EP',
    genre: 'lofi',
    cover: { hue: 205, hue2: 25, shape: 1 },
    tracks: [['Phố Mưa', 14], ['Cà Phê Lúc 2 Giờ', 15]],
  },
  {
    id: 'afterglow',
    title: 'Afterglow',
    artistId: 'neon-harbor',
    year: 2025,
    type: 'Đĩa đơn',
    genre: 'synthwave',
    cover: { hue: 330, hue2: 270, shape: 3 },
    tracks: [['Afterglow', 16]],
  },
]

function playsFor(id: string) {
  return 200_000 + (hashString(id) % 48_000_000)
}

export const artistById: Record<string, Artist> = Object.fromEntries(artists.map((a) => [a.id, a]))
export const genreById: Record<string, Genre> = Object.fromEntries(genres.map((g) => [g.id, g]))

export const albums: Album[] = []
export const tracks: Track[] = []

for (const def of albumDefs) {
  const { tracks: list, ...album } = def
  const trackIds = list.map(([title, n], i) => {
    const id = `${def.id}-${i + 1}`
    tracks.push({
      id,
      title,
      artistId: def.artistId,
      artistName: artistById[def.artistId].name,
      albumId: def.id,
      albumTitle: def.title,
      src: soundHelix(n),
      cover: def.cover,
      plays: playsFor(id),
    })
    return id
  })
  albums.push({ ...album, trackIds })
}

export const albumById: Record<string, Album> = Object.fromEntries(albums.map((a) => [a.id, a]))
export const catalogTrackById: Record<string, Track> = Object.fromEntries(tracks.map((t) => [t.id, t]))

export const albumsByArtist = (artistId: string) =>
  albums.filter((a) => a.artistId === artistId).sort((a, b) => b.year - a.year)

export const popularTracksByArtist = (artistId: string) =>
  tracks.filter((t) => t.artistId === artistId).sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0))

export const tracksByGenre = (genreId: string) =>
  albums.filter((a) => a.genre === genreId).flatMap((a) => a.trackIds.map((id) => catalogTrackById[id]))
