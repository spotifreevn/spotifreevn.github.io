/**
 * Reads the tags inside an MP3 (ID3v2.2 / 2.3 / 2.4): title, artist, album,
 * year, genre, track number and the embedded cover picture. No library: only
 * the start of the file is read, where the tag lives.
 */

export interface Id3Tags {
  title?: string
  artist?: string
  albumArtist?: string
  album?: string
  year?: string
  genre?: string
  track?: number
  cover?: Blob
}

const syncsafe = (b: Uint8Array, o: number) =>
  ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)
const u32 = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0
const u24 = (b: Uint8Array, o: number) => (b[o] << 16) | (b[o + 1] << 8) | b[o + 2]

/** Undo "unsynchronisation" (0xFF 0x00 → 0xFF). */
function unsync(b: Uint8Array) {
  const out = new Uint8Array(b.length)
  let j = 0
  for (let i = 0; i < b.length; i++) {
    out[j++] = b[i]
    if (b[i] === 0xff && b[i + 1] === 0) i++
  }
  return out.subarray(0, j)
}

function decodeText(enc: number, b: Uint8Array) {
  const label = enc === 0 ? 'latin1' : enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : 'utf-8'
  return new TextDecoder(label).decode(b).replace(/\0+$/g, '').replace(/\0/g, ' / ').trim()
}

/** Length of a null-terminated string in the given encoding (1 or 2 zero bytes). */
function terminated(enc: number, b: Uint8Array, from: number) {
  const wide = enc === 1 || enc === 2
  for (let i = from; i < b.length - (wide ? 1 : 0); i += wide ? 2 : 1) {
    if (b[i] === 0 && (!wide || b[i + 1] === 0)) return i
  }
  return b.length
}

const TEXT: Record<string, keyof Id3Tags> = {
  TIT2: 'title',
  TT2: 'title',
  TPE1: 'artist',
  TP1: 'artist',
  TPE2: 'albumArtist',
  TP2: 'albumArtist',
  TALB: 'album',
  TAL: 'album',
  TYER: 'year',
  TYE: 'year',
  TDRC: 'year',
  TCON: 'genre',
  TCO: 'genre',
  TRCK: 'track',
  TRK: 'track',
}

export async function readId3(file: Blob): Promise<Id3Tags> {
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer())
  if (head[0] !== 0x49 || head[1] !== 0x44 || head[2] !== 0x33) return {} // "ID3"
  const version = head[3]
  const flags = head[5]
  const size = syncsafe(head, 6)
  let b = new Uint8Array(await file.slice(10, 10 + size).arrayBuffer())
  if (flags & 0x80 && version < 4) b = unsync(b)
  let pos = 0
  if (flags & 0x40) pos = version === 4 ? syncsafe(b, 0) : u32(b, 0) + 4 // extended header
  const tags: Id3Tags = {}
  const idLen = version === 2 ? 3 : 4
  const headLen = version === 2 ? 6 : 10
  while (pos + headLen <= b.length) {
    const id = String.fromCharCode(...b.subarray(pos, pos + idLen))
    if (!/^[A-Z0-9]+$/.test(id)) break // padding
    const len = version === 2 ? u24(b, pos + 3) : version === 4 ? syncsafe(b, pos + 4) : u32(b, pos + 4)
    let data = b.subarray(pos + headLen, pos + headLen + len)
    if (version === 4 && b[pos + 9] & 0x02) data = unsync(data)
    pos += headLen + len
    if (!len) continue
    const key = TEXT[id]
    if (key) {
      const text = decodeText(data[0], data.subarray(1))
      if (!text) continue
      if (key === 'track') tags.track = parseInt(text, 10) || undefined
      else if (key === 'year') tags.year = text.match(/\d{4}/)?.[0]
      // "(17)" style genres are numeric codes: skip them, names are what we can match.
      else if (key === 'genre') tags.genre = /^\(?\d+\)?$/.test(text) ? undefined : text.replace(/^\(\d+\)/, '')
      else tags[key] ??= text as never
    } else if ((id === 'APIC' || id === 'PIC') && !tags.cover) {
      const enc = data[0]
      let mime: string
      let p: number
      if (id === 'PIC') {
        const fmt = String.fromCharCode(...data.subarray(1, 4)).toLowerCase()
        mime = fmt === 'png' ? 'image/png' : 'image/jpeg'
        p = 5
      } else {
        const end = terminated(0, data, 1)
        mime = new TextDecoder('latin1').decode(data.subarray(1, end)) || 'image/jpeg'
        if (!mime.includes('/')) mime = `image/${mime.toLowerCase() === 'png' ? 'png' : 'jpeg'}`
        p = end + 2 // past the zero byte and the picture type
      }
      p = terminated(enc, data, p) + (enc === 1 || enc === 2 ? 2 : 1) // past the description
      const img = data.slice(p)
      if (img.length > 100) tags.cover = new Blob([img], { type: mime })
    }
  }
  return tags
}
