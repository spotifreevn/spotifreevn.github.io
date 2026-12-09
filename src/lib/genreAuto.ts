/**
 * Studio → Tự xếp thể loại: every song sorted into Spotifree's genres, several each, for free (no AI
 * service, no key): Apple Music's genre for the song plus rules on its title, lyrics, year and sound
 * (genreRules.ts). What an admin chose is kept: the main genre (songs.genre) never changes once set, and
 * the guesses are only added to songs.genres.
 */
import { VN_GENRES } from '../data/catalog'
import { guessGenres } from './genreRules'
import { itunesGenre } from './songMatch'
import { supabase, type DbSong } from './supabase'

/** One-time setup: the columns (also in supabase/setup.sql). */
export const GENRES_SQL =
  'alter table public.songs add column if not exists genres text[]; alter table public.songs add column if not exists genres_ai_at timestamptz;'

/** The columns songs.genres / genres_ai_at don't exist yet. */
export class GenresColumnMissing extends Error {
  constructor() {
    super('genres column missing')
  }
}

const validIds = new Set(VN_GENRES.map((g) => g.id))
/** Main genre first, no repeats, only genres Studio knows. */
export const cleanGenres = (list: (string | null | undefined)[]) => [...new Set(list.filter((g): g is string => !!g && validIds.has(g)))]
/** Every genre of a song as stored: the main one, then the others. */
export const songGenres = (s: Pick<DbSong, 'genre' | 'genres'>) => cleanGenres([s.genre, ...(s.genres ?? [])])

const columnMissing = (msg: string) => /genres(_ai_at)?/.test(msg) && /column|schema cache/i.test(msg)

/** What's known about these songs: the rows, their artists' names, album titles and lyrics. */
async function load(ids: string[]) {
  const db = supabase!
  const [songs, links, lyrics] = await Promise.all([
    db.from('songs').select('*').in('id', ids),
    db.from('song_artists').select('*').in('song_id', ids),
    db.from('song_lyrics').select('song_id, lyrics').in('song_id', ids),
  ])
  if (songs.error) throw new Error(songs.error.message)
  const rows = (songs.data ?? []) as DbSong[]
  const artistIds = [...new Set((links.data ?? []).map((l) => l.artist_id as string))]
  const albumIds = [...new Set(rows.map((s) => s.album_id).filter((x): x is string => !!x))]
  const [artists, albums] = await Promise.all([
    artistIds.length ? db.from('artists').select('id, name').in('id', artistIds) : Promise.resolve({ data: [] }),
    albumIds.length ? db.from('albums').select('id, title').in('id', albumIds) : Promise.resolve({ data: [] }),
  ])
  const artistName = new Map((artists.data ?? []).map((a) => [a.id as string, a.name as string]))
  const albumTitle = new Map((albums.data ?? []).map((a) => [a.id as string, a.title as string]))
  const lyricsOf = new Map((lyrics.data ?? []).map((l) => [l.song_id as string, String(l.lyrics ?? '')]))
  const performers = (id: string) =>
    (links.data ?? [])
      .filter((l) => l.song_id === id)
      .sort((x, y) => x.position - y.position)
      .map((l) => artistName.get(l.artist_id) ?? '')
      .filter(Boolean)
  return { rows, performers, albumTitle, lyricsOf }
}

type Loaded = Awaited<ReturnType<typeof load>>

/** The genres to add to one song (none it already has). */
async function guessFor(s: DbSong, k: Loaded): Promise<string[]> {
  const names = k.performers(s.id)
  // Apple Music lookups are slow (a few seconds apart) and sometimes refused: a refusal just means
  // the rules work without Apple's genre.
  const itunes = await itunesGenre(s.title, names).catch(() => '')
  return guessGenres({
    title: s.title,
    album: s.album_id ? k.albumTitle.get(s.album_id) : undefined,
    year: s.year,
    lyrics: k.lyricsOf.get(s.id),
    analysis: s.analysis as { bpm?: number; energy?: number; key?: number; keyConf?: number } | null | undefined,
    itunes,
    current: songGenres(s),
  })
}

/**
 * Sort these songs into genres and save it, one by one (onEach after each): the genres already chosen
 * stay (main one first), the guesses are added after them. Songs with nothing to add are marked as done
 * too, so they aren't looked at again. Returns how many songs got new genres.
 */
export async function classifyAndSave(ids: string[], onEach?: () => void, stopped?: () => boolean): Promise<number> {
  if (!ids.length) return 0
  const k = await load(ids)
  if (k.rows.length && !('genres' in k.rows[0])) throw new GenresColumnMissing()
  let changed = 0
  for (const s of k.rows) {
    if (stopped?.()) break
    const mine = songGenres(s)
    const merged = cleanGenres([...mine, ...(await guessFor(s, k))])
    const { error } = await supabase!
      .from('songs')
      .update({ genre: s.genre ?? merged[0] ?? null, genres: merged.length ? merged : null, genres_ai_at: new Date().toISOString() })
      .eq('id', s.id)
    if (error) throw columnMissing(error.message) ? new GenresColumnMissing() : new Error(error.message)
    if (merged.length > mine.length) changed++
    onEach?.()
  }
  return changed
}

/** Suggestions for one song being edited (nothing is saved). */
export async function suggestGenres(id: string): Promise<string[]> {
  const k = await load([id])
  return k.rows[0] ? guessFor(k.rows[0], k) : []
}

/** New uploads: sorted into genres in the background. Quietly does nothing if the columns aren't there yet. */
export function autoGenres(ids: string[]) {
  if (ids.length) void classifyAndSave(ids).catch(() => {})
}
