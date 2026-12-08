/**
 * Finding a song's lyrics, already timed line by line, in LRCLIB (lrclib.net): a free lyrics database
 * written by its users. Only words and times come from there, never music. Studio shows what it found
 * and nothing is saved until the admin saves the song.
 */

import { parseLyrics } from './lyrics'

const API = 'https://lrclib.net/api'

export interface FoundLyrics {
  /** LRC when `synced`, plain lyrics otherwise. */
  lyrics: string
  synced: boolean
  track: string
  artist: string
  album: string
  /** Seconds, as LRCLIB has it. */
  duration: number
  /** How far that version's length is from the uploaded song's (seconds; null when the song's is unknown). */
  off: number | null
}

interface Entry {
  trackName: string
  artistName: string
  albumName: string | null
  duration: number
  instrumental: boolean
  plainLyrics: string | null
  syncedLyrics: string | null
}

/** Lengths this close are the same recording; further apart the times won't fit the uploaded song. */
export const SAME_LENGTH = 3
/** Further apart than this it's another cut (a clip, a live take…). */
const FAR = 30

const norm = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s*[([].*?[)\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

async function search(params: Record<string, string>): Promise<Entry[]> {
  let res = await fetch(`${API}/search?${new URLSearchParams(params)}`)
  // Too many requests: wait as long as LRCLIB asks, then try again.
  for (let k = 0; res.status === 429 && k < 4; k++) {
    const wait = Math.min(15, Number(res.headers.get('retry-after')) || 2 * (k + 1))
    await new Promise((r) => setTimeout(r, wait * 1000))
    res = await fetch(`${API}/search?${new URLSearchParams(params)}`)
  }
  if (!res.ok) throw new Error(`LRCLIB đang lỗi (mã ${res.status}), thử lại sau`)
  const data = (await res.json()) as unknown
  return Array.isArray(data) ? (data as Entry[]) : []
}

/**
 * The versions found for the song, best first: timed lyrics of a recording as long as the uploaded one,
 * then the others. Empty when there are none. Throws when LRCLIB can't be reached.
 */
export async function findLyrics(song: { title: string; artists: string[]; duration: number | null }): Promise<FoundLyrics[]> {
  const title = song.title.replace(/\s*\((feat|ft|với|cùng với)\.?\s[^)]*\)/gi, '').trim()
  const artist = song.artists[0] ?? ''
  let found = artist ? await search({ track_name: title, artist_name: artist }) : []
  if (!found.length) found = await search({ q: `${title} ${artist}`.trim() })
  // Last try: by the title alone, keeping only versions credited to one of the song's artists
  // (LRCLIB may list them as "A, B", "B & A", "A và B"…).
  if (!found.length && song.artists.length) {
    const ours = song.artists.map(norm).filter(Boolean)
    found = (await search({ track_name: title })).filter((r) => ours.some((a) => norm(r.artistName).includes(a)))
  }

  const want = norm(title)
  const seen = new Set<string>()
  return (
    found
      .filter((r) => !r.instrumental && (r.syncedLyrics?.trim() || r.plainLyrics?.trim()))
      .map((r): FoundLyrics & { titleOk: boolean } => ({
        lyrics: (r.syncedLyrics?.trim() || r.plainLyrics?.trim())!,
        synced: !!r.syncedLyrics?.trim(),
        track: r.trackName,
        artist: r.artistName,
        album: r.albumName ?? '',
        duration: r.duration,
        off: song.duration ? Math.round((r.duration - song.duration) * 10) / 10 : null,
        titleOk: norm(r.trackName) === want || norm(r.trackName).startsWith(want),
      }))
      .sort((a, b) => rank(a) - rank(b))
      // A clip or a very different recording only when nothing closer was found.
      .filter((r, _, all) => r.off === null || Math.abs(r.off) <= FAR || !all.some((x) => x.off !== null && Math.abs(x.off) <= FAR))
      .filter((r) => {
        // The same lyrics listed for several albums: once is enough.
        const key = r.lyrics.replace(/\s+/g, ' ')
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, 5)
      .map(({ titleOk: _, ...r }) => r)
  )
}

function rank(r: FoundLyrics & { titleOk: boolean }) {
  const fits = r.off === null || Math.abs(r.off) <= SAME_LENGTH
  return (r.titleOk ? 0 : 100) + (r.synced && fits ? 0 : r.synced ? 20 : 40) + Math.min(Math.abs(r.off ?? 0), 19)
}

/**
 * How far lyrics already saved run behind (+) or ahead (−) of another timed version, in seconds: the median over
 * lines with the same words, matched in order (`shift`), and how much single lines stray from it (`spread`).
 * Null when too few lines match to tell.
 */
export function lyricsOffset(mine: string, other: string): { shift: number; spread: number } | null {
  const timed = (raw: string) =>
    parseLyrics(raw)
      .lines.filter((l) => l.time !== undefined && l.text)
      .map((l) => ({ t: l.time!, key: words(l.text) }))
  const a = timed(mine)
  const b = timed(other)
  const diffs: number[] = []
  let j = 0
  for (const line of a) {
    for (let k = j; k < Math.min(b.length, j + 6); k++) {
      if (b[k].key !== line.key) continue
      diffs.push(line.t - b[k].t)
      j = k + 1
      break
    }
  }
  if (diffs.length < Math.max(3, a.length * 0.3)) return null
  diffs.sort((x, y) => x - y)
  const median = diffs[Math.floor(diffs.length / 2)]
  // How unevenly: most lines (4 in 5) are this close to that shift.
  const apart = diffs.map((d) => Math.abs(d - median)).sort((x, y) => x - y)
  const r = (x: number) => Math.round(x * 10) / 10
  return { shift: r(median), spread: r(apart[Math.floor(apart.length * 0.8)]) }
}

/** The words alone: no case, punctuation or "(oh, oh)" backing parts. */
const words = (s: string) =>
  norm(s)
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
