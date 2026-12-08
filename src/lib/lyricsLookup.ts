/**
 * Finding a song's lyrics, already timed line by line, in LRCLIB (lrclib.net): a free lyrics database
 * written by its users. Only words and times come from there, never music. Studio shows what it found
 * and nothing is saved until the admin saves the song.
 */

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
  const res = await fetch(`${API}/search?${new URLSearchParams(params)}`)
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`)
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
