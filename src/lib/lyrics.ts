import { supabase } from './supabase'
import type { Track } from '../types'

export interface LyricWord {
  /** Seconds into the song when the word starts. */
  time: number
  text: string
}

export interface LyricLine {
  /** Seconds into the song (synced lyrics only). An empty line with a time = the music plays on (dạo nhạc). */
  time?: number
  text: string
  /** Each word's time, when the lyrics have them ("<00:12.80>yêu"). */
  words?: LyricWord[]
}

export interface Lyrics {
  /** Lines have times (LRC): the view follows the song and a line can be tapped to jump there. */
  synced: boolean
  lines: LyricLine[]
}

const STAMP = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g
const WORD_STAMP = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g
const seconds = (m: string, s: string) => Number(m) * 60 + Number(s.replace(':', '.'))
/** "[ar: …]", "[ti: …]", "[length: …]" … at the top of LRC files. */
const META = /^\[([a-z#]+):([^\]]*)\]$/i

/**
 * Plain lyrics, or LRC ("[00:12.30] Câu hát"): lines with times make synced lyrics.
 * Several times on one line ("[00:12][01:40] Điệp khúc") repeat it; "[offset: 300]" shifts them all.
 * Words can have their own times too ("[00:12.30]<00:12.30>Anh <00:12.80>yêu <00:13.20>em").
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
      times.push(seconds(m[1], m[2]))
      end = STAMP.lastIndex
    }
    const rest = line.slice(end).trim()
    const words = wordsOf(rest)
    const text = words ? words.map((w) => w.text).join(' ') : rest
    if (times.length) for (const time of times) timed.push({ time, text, ...(words && times.length === 1 ? { words } : {}) })
    else plain.push({ text })
  }
  if (timed.length) {
    // An LRC offset in ms: positive shows the lines earlier.
    const shift = (t: number) => Math.max(0, t - offset)
    const lines = timed
      .map((l) => ({ ...l, time: shift(l.time!), ...(l.words ? { words: l.words.map((w) => ({ ...w, time: shift(w.time) })) } : {}) }))
      .sort((a, b) => a.time - b.time)
    return { synced: true, lines }
  }
  // Plain lyrics: blank lines between verses kept (one), none at the ends.
  const lines = plain.filter((l, i) => l.text || (i > 0 && plain[i - 1].text))
  while (lines.length && !lines[lines.length - 1].text) lines.pop()
  return { synced: false, lines }
}

/** "<00:12.30>Anh <00:12.80>yêu" → the words with their times (undefined when the line has none). */
function wordsOf(text: string): LyricWord[] | undefined {
  WORD_STAMP.lastIndex = 0
  if (!WORD_STAMP.test(text)) return undefined
  const words: LyricWord[] = []
  const parts = text.split(WORD_STAMP)
  // split() with 2 groups: [before, m, s, text, m, s, text, …]
  for (let i = 1; i + 2 < parts.length; i += 3) {
    const time = seconds(parts[i], parts[i + 1])
    for (const [k, w] of parts[i + 2].trim().split(/\s+/).filter(Boolean).entries()) words.push({ time: time + k * 0.01, text: w })
  }
  return words.length ? words : undefined
}

// ---------- what the synced view shows ----------

export interface BlockWord {
  text: string
  start: number
  end: number
}

/** A sung line, or a stretch with no singing (intro, dạo nhạc, outro). */
export type LyricBlock =
  /** `timed`: the lyrics give each word's time; otherwise the words' times are only a guess (the line lights up whole). */
  | { kind: 'line'; start: number; end: number; text: string; words: BlockWord[]; timed: boolean }
  | { kind: 'gap'; start: number; end: number; part: 'intro' | 'break' | 'outro' }

/** About how long one Vietnamese word (a syllable) is sung, when the lyrics only time each line. */
const PER_WORD = 0.5
/** Silence of singing this long, or longer, between lines shows as dạo nhạc. */
const MIN_BREAK = 5
const MIN_INTRO = 3

/**
 * The synced view's blocks: each line with every word's start and end (given by the lyrics, or spread
 * over the line like a singer would when only lines are timed), and the stretches without singing.
 */
export function lyricBlocks(lyrics: Lyrics, duration?: number): LyricBlock[] {
  const lines = lyrics.lines.filter((l) => l.time !== undefined) as (LyricLine & { time: number })[]
  const blocks: LyricBlock[] = []
  if (!lines.length) return blocks
  if (lines[0].time >= MIN_INTRO) blocks.push({ kind: 'gap', start: 0, end: lines[0].time, part: 'intro' })
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const nextLine = lines[i + 1]
    const next = nextLine?.time ?? (duration && duration > line.time ? duration : line.time + 10)
    if (!line.text) {
      if (next - line.time >= 1) blocks.push({ kind: 'gap', start: line.time, end: next, part: nextLine ? 'break' : 'outro' })
      continue
    }
    const words = blockWords(line, next)
    const end = words[words.length - 1].end
    blocks.push({ kind: 'line', start: line.time, end, text: line.text, words, timed: !!line.words?.length })
    // A long wait before the next line (or the song's end): the music plays on.
    if (nextLine?.text === '') continue
    if (next - end >= MIN_BREAK) blocks.push({ kind: 'gap', start: end, end: next, part: nextLine ? 'break' : 'outro' })
  }
  return blocks
}

function blockWords(line: LyricLine & { time: number }, next: number): BlockWord[] {
  if (line.words?.length) {
    return line.words.map((w, k, all) => {
      const after = all[k + 1]?.time ?? next
      // A held note fills until the next word; a breath in between leaves the word done.
      return { text: w.text, start: w.time, end: Math.max(w.time + 0.05, Math.min(after, w.time + (all[k + 1] ? 2 : PER_WORD * 2))) }
    })
  }
  const tokens = line.text.split(/\s+/).filter(Boolean)
  const room = Math.max(0.3, next - line.time - 0.25)
  const sung = Math.min(room, tokens.length * PER_WORD)
  const each = sung / tokens.length
  return tokens.map((text, k) => ({ text, start: line.time + k * each, end: line.time + (k + 1) * each }))
}

/** Index of the block playing at `time` (-1 before the first). */
export function activeBlock(blocks: LyricBlock[], time: number) {
  let i = -1
  for (let k = 0; k < blocks.length; k++) {
    if (blocks[k].start <= time) i = k
    else break
  }
  return i
}

/** Lyrics back to LRC text: one line per row, word times when there are any; empty rows = dạo nhạc. */
export function toLrc(lines: LyricLine[]) {
  return lines
    .filter((l) => l.time !== undefined)
    .map((l) => `[${stamp(l.time!)}]${l.words?.length ? l.words.map((w) => `<${stamp(w.time)}>${w.text}`).join(' ') : l.text}`)
    .join('\n')
}

/** Every time in LRC text moved by `delta` seconds (positive = later), the rest kept as written. */
export function shiftLrc(raw: string, delta: number) {
  const move = (m: string, s: string) => stamp(Math.max(0, seconds(m, s) + delta))
  return raw
    .replace(STAMP, (_, m: string, s: string) => `[${move(m, s)}]`)
    .replace(WORD_STAMP, (_, m: string, s: string) => `<${move(m, s)}>`)
}

/** 75.5 → "01:15.50" */
export const stamp = (t: number) => {
  const cs = Math.max(0, Math.round(t * 100))
  return `${String(Math.floor(cs / 6000)).padStart(2, '0')}:${String(Math.floor((cs % 6000) / 100)).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`
}

/** The words of lyrics, without any times ("[00:12.30]<00:12.30>Anh" → "Anh"), one line per row. */
export function plainText(raw: string) {
  const l = parseLyrics(raw)
  return l.lines
    .filter((x) => x.text)
    .map((x) => x.text)
    .join('\n')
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
