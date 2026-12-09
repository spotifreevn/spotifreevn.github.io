/**
 * Studio → Tải bản sao lưu: a copy of the music library to keep on the admin's own computer, in case the
 * Supabase project is ever paused or lost. Read-only: nothing in the database changes.
 *
 * - The data: every row of the library tables, as one JSON file.
 * - Optionally the files too (songs, covers, artist photos), with the JSON, in one .zip. Files are stored
 *   as they are (MP3 and JPG don't shrink further), so no compression library is needed.
 */
import { supabase } from './supabase'

/** The library, in the order it would be put back: artists and albums before the songs that use them. */
const TABLES = ['artists', 'albums', 'songs', 'song_artists', 'song_lyrics', 'daily_plays'] as const
/** Tables that may not exist yet (made by later setup files): skipped if missing. */
const OPTIONAL = new Set<string>(['song_lyrics', 'daily_plays'])

export interface Backup {
  app: 'spotifree'
  version: 1
  created_at: string
  tables: Record<string, Record<string, unknown>[]>
  /** Optional tables that couldn't be read (not set up yet). */
  skipped: string[]
}

/** Every row of a table, 1000 at a time (the most Supabase returns at once). */
async function allRows(table: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase!
      .from(table)
      .select('*')
      .range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...((data ?? []) as Record<string, unknown>[]))
    if (!data || data.length < 1000) return rows
  }
}

export async function loadBackup(): Promise<Backup> {
  const tables: Backup['tables'] = {}
  const skipped: string[] = []
  for (const t of TABLES) {
    try {
      tables[t] = await allRows(t)
    } catch (err) {
      if (!OPTIONAL.has(t)) throw err
      skipped.push(t)
    }
  }
  return { app: 'spotifree', version: 1, created_at: new Date().toISOString(), tables, skipped }
}

/** "2026-12-09" for file names. */
export const today = () => new Date().toLocaleDateString('sv-SE')

export function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export const backupJson = (b: Backup) => new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' })

/** The files the library points to: Supabase Storage URL → path in the zip ("audio/2026/x.mp3"). */
export function mediaOf(b: Backup): { url: string; name: string }[] {
  const urls = new Set<string>()
  const pick = (rows: Record<string, unknown>[] | undefined, ...keys: string[]) =>
    rows?.forEach((r) => keys.forEach((k) => typeof r[k] === 'string' && r[k] && urls.add(r[k] as string)))
  pick(b.tables.songs, 'audio_url', 'cover_url')
  pick(b.tables.albums, 'cover_url')
  pick(b.tables.artists, 'image_url', 'banner_url')
  return [...urls].map((url) => {
    // https://….supabase.co/storage/v1/object/public/audio/2026/x.mp3 → audio/2026/x.mp3
    const m = url.match(/\/storage\/v1\/object\/public\/(.+?)(\?|$)/)
    const name = m ? decodeURIComponent(m[1]) : `other/${url.replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '_')}`
    return { url, name }
  })
}

// ---- A plain .zip (stored, no compression) ----

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (data: Uint8Array) => {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Builds a zip one file at a time; the files stay in Blob parts, not one big array. */
export class ZipWriter {
  private parts: BlobPart[] = []
  private central: Uint8Array[] = []
  private offset = 0
  private count = 0

  add(name: string, data: Uint8Array) {
    const nameBytes = new TextEncoder().encode(name)
    const crc = crc32(data)
    const d = new Date()
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(6, 0x0800, true) // names are UTF-8
    local.setUint16(8, 0, true) // stored
    local.setUint16(10, time, true)
    local.setUint16(12, date, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, data.length, true)
    local.setUint32(22, data.length, true)
    local.setUint16(26, nameBytes.length, true)
    const head = new DataView(new ArrayBuffer(46))
    head.setUint32(0, 0x02014b50, true)
    head.setUint16(4, 20, true)
    head.setUint16(6, 20, true)
    head.setUint16(8, 0x0800, true)
    head.setUint16(12, time, true)
    head.setUint16(14, date, true)
    head.setUint32(16, crc, true)
    head.setUint32(20, data.length, true)
    head.setUint32(24, data.length, true)
    head.setUint16(28, nameBytes.length, true)
    head.setUint32(42, this.offset, true)
    this.parts.push(local.buffer, nameBytes, data as Uint8Array<ArrayBuffer>)
    this.central.push(new Uint8Array(head.buffer), nameBytes)
    this.offset += 30 + nameBytes.length + data.length
    this.count++
    if (this.offset > 0xfff00000) throw new Error('Bản sao lưu quá 4 GB, không đóng gói được.')
  }

  finish(): Blob {
    const size = this.central.reduce((n, p) => n + p.length, 0)
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, this.count, true)
    end.setUint16(10, this.count, true)
    end.setUint32(12, size, true)
    end.setUint32(16, this.offset, true)
    return new Blob([...this.parts, ...(this.central as Uint8Array<ArrayBuffer>[]), end.buffer], { type: 'application/zip' })
  }
}
