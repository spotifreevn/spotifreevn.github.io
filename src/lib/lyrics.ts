import { supabase } from './supabase'
import type { Track } from '../types'

export interface LyricLine {
  /** Seconds into the song (synced lyrics only). */
  time?: number
  text: string
}

export interface Lyrics {
  /** Lines have times (LRC): the view follows the song and a line can be tapped to jump there. */
  synced: boolean
  lines: LyricLine[]
}

const STAMP = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g
/** "[ar: …]", "[ti: …]", "[length: …]" … at the top of LRC files. */
const META = /^\[([a-z#]+):([^\]]*)\]$/i

/**
 * Plain lyrics, or LRC ("[00:12.30] Câu hát"): lines with times make synced lyrics.
 * Several times on one line ("[00:12][01:40] Điệp khúc") repeat it; "[offset: 300]" shifts them all.
 */
export function parseLyrics(raw: string): Lyrics {
  const rows = raw.replace(/\r\n?/g, '\n').split('\n')
  let offset = 0
  const timed: LyricLine[] = []
  const plain: LyricLine[] = []
  for (const row of rows) {
    const line = row.trim()
    const meta = META.exec(line)
    if (meta && !/^\d/.test(meta[1])) {
      if (meta[1].toLowerCase() === 'offset') offset = (Number(meta[2]) || 0) / 1000
      continue
    }
    const times: number[] = []
    STAMP.lastIndex = 0
    let m: RegExpExecArray | null
    let end = 0
    while ((m = STAMP.exec(line)) && m.index === end) {
      times.push(Number(m[1]) * 60 + Number(m[2].replace(':', '.')))
      end = STAMP.lastIndex
    }
    const text = line.slice(end).trim()
    if (times.length) for (const time of times) timed.push({ time, text })
    else plain.push({ text })
  }
  if (timed.length) {
    // An LRC offset in ms: positive shows the lines earlier.
    const lines = timed.map((l) => ({ ...l, time: Math.max(0, l.time! - offset) })).sort((a, b) => a.time - b.time)
    return { synced: true, lines }
  }
  // Plain lyrics: blank lines between verses kept (one), none at the ends.
  const lines = plain.filter((l, i) => l.text || (i > 0 && plain[i - 1].text))
  while (lines.length && !lines[lines.length - 1].text) lines.pop()
  return { synced: false, lines }
}

/** The uploaded song's id in the database ("db-<uuid>" in the catalog). */
export const songUuid = (t: Pick<Track, 'id'>) => (t.id.startsWith('db-') && !t.id.startsWith('db-ar-') ? t.id.slice(3) : null)

const cache = new Map<string, string | null>()

/** The song's lyrics as entered in Studio; null when it has none. Throws when they can't be loaded. */
export async function fetchLyrics(t: Track): Promise<string | null> {
  const id = songUuid(t)
  // The catalog knows which songs have lyrics: no request for the others.
  if (!id || !supabase || !t.hasLyrics) return null
  if (cache.has(id)) return cache.get(id)!
  const { data, error } = await supabase.from('song_lyrics').select('lyrics').eq('song_id', id).maybeSingle()
  if (error) throw new Error(error.message)
  const text = (data?.lyrics as string | undefined)?.trim() || null
  cache.set(id, text)
  return text
}

/** Index of the line being sung at `time` (-1 before the first). */
export function activeLine(lines: LyricLine[], time: number) {
  let i = -1
  for (let k = 0; k < lines.length; k++) {
    if ((lines[k].time ?? Infinity) <= time) i = k
    else break
  }
  return i
}
