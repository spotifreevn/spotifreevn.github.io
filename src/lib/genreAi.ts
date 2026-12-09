/**
 * Studio → Thể loại bằng AI: Claude (through the Supabase function genre-ai, whose key stays in Supabase)
 * sorts songs into Spotifree's genres. A song can have several genres. What an admin chose is kept: the
 * main genre (songs.genre) never changes once set, and the AI's picks are only added to songs.genres.
 */
import { VN_GENRES } from '../data/catalog'
import { supabase, type DbSong } from './supabase'

/** One-time setup: the columns (also in supabase/setup.sql). */
export const GENRES_SQL =
  'alter table public.songs add column if not exists genres text[]; alter table public.songs add column if not exists genres_ai_at timestamptz;'

/** Songs sent to the AI at a time (the function takes up to 20). */
export const GENRE_BATCH = 20

/** The function or its key isn't set up yet: what's missing, for the setup card. */
export class GenreAiNotReady extends Error {
  missing: string[]
  constructor(missing: string[]) {
    super('genre-ai not ready')
    this.missing = missing
  }
}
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

/** Lyrics without the [mm:ss] timings, the first few lines. */
const lyricsStart = (text: string) =>
  text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400)

interface Ask {
  id: string
  title: string
  artists: string
  album?: string
  year?: number
  current?: string[]
  bpm?: number
  energy?: number
  minor?: boolean
  lyrics?: string
}

/** Ask the AI for these songs' genres (at most GENRE_BATCH). Song id → genre ids, best fit first. */
export async function askGenres(songs: Ask[]): Promise<Map<string, string[]>> {
  const genres = VN_GENRES.map((g) => ({ id: g.id, name: g.name, section: g.section ?? '' }))
  const { data, error } = await supabase!.functions.invoke('genre-ai', { body: { genres, songs } })
  if (error) {
    const context = (error as { context?: unknown }).context
    if (!navigator.onLine) throw new Error('Không có mạng.')
    // 404, or no answer at all (a function that doesn't exist answers without CORS): not deployed yet.
    if (!(context instanceof Response) || context.status === 404) throw new GenreAiNotReady(['genre-ai'])
    if (context.status === 403) throw new Error('Chỉ quản trị viên mới dùng được AI thể loại.')
    const body = (await context.json().catch(() => null)) as { error?: string; detail?: string } | null
    if (body?.error === 'bad_key') throw new Error('Khóa ANTHROPIC_API_KEY trong Supabase không đúng hoặc đã bị thu hồi.')
    if (body?.error === 'rate_limited') throw new Error('AI đang bận (quá nhiều yêu cầu). Thử lại sau ít phút.')
    if (body?.error === 'refused') throw new Error('AI từ chối xếp thể loại cho nhóm bài này.')
    if (body?.detail && /credit/i.test(body.detail))
      throw new Error('Tài khoản Anthropic hết tiền: nạp thêm ở console.anthropic.com → Billing.')
    throw new Error(`AI chưa trả lời được, thử lại sau.${body?.detail ? ` (${body.detail.slice(0, 120)})` : ''}`)
  }
  const res = data as { songs?: { id: string; genres: string[] }[]; error?: string; missing?: string[] }
  if (res.error === 'missing_keys') throw new GenreAiNotReady(res.missing ?? ['ANTHROPIC_API_KEY'])
  return new Map((res.songs ?? []).map((s) => [s.id, cleanGenres(s.genres)]))
}

/** What the AI is told about these songs: title, artists, album, year, genres chosen, sound, lyrics. */
async function describe(ids: string[]) {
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
  const genreName = new Map(VN_GENRES.map((g) => [g.id, g.name]))
  const asks: Ask[] = rows.map((s) => {
    const a = s.analysis as { bpm?: number; energy?: number; key?: number } | null | undefined
    const performers = (links.data ?? [])
      .filter((l) => l.song_id === s.id)
      .sort((x, y) => x.position - y.position)
      .map((l) => artistName.get(l.artist_id) ?? '')
      .filter(Boolean)
    const current = songGenres(s).map((g) => genreName.get(g) ?? g)
    const text = lyricsOf.get(s.id)
    return {
      id: s.id,
      title: s.title,
      artists: performers.join(', '),
      album: s.album_id ? albumTitle.get(s.album_id) : undefined,
      year: s.year ?? undefined,
      current: current.length ? current : undefined,
      bpm: a?.bpm,
      energy: a?.energy,
      minor: typeof a?.key === 'number' ? a.key >= 12 : undefined,
      lyrics: text ? lyricsStart(text) || undefined : undefined,
    }
  })
  return { rows, asks }
}

/**
 * Sort these songs into genres with the AI and save it: the genres already chosen stay (main one first),
 * the AI's are added after them. Songs the AI had nothing for are marked as done too, so they aren't asked again.
 * Returns how many songs got new genres.
 */
export async function classifyAndSave(ids: string[]): Promise<number> {
  if (!ids.length) return 0
  const { rows, asks } = await describe(ids)
  if (rows.length && !('genres' in rows[0])) throw new GenresColumnMissing()
  const picks = await askGenres(asks)
  let changed = 0
  const now = new Date().toISOString()
  for (const s of rows) {
    const mine = songGenres(s)
    const merged = cleanGenres([...mine, ...(picks.get(s.id) ?? [])])
    const { error } = await supabase!
      .from('songs')
      .update({ genre: s.genre ?? merged[0] ?? null, genres: merged.length ? merged : null, genres_ai_at: now })
      .eq('id', s.id)
    if (error) throw columnMissing(error.message) ? new GenresColumnMissing() : new Error(error.message)
    if (merged.length > mine.length) changed++
  }
  return changed
}

/** Suggestions for one song being edited (nothing is saved). */
export async function suggestGenres(id: string): Promise<string[]> {
  const { asks } = await describe([id])
  if (!asks.length) return []
  return (await askGenres(asks)).get(id) ?? []
}

/**
 * New uploads: sorted into genres in the background, when the AI is set up. Quietly does nothing
 * otherwise (the Studio card says what's missing).
 */
export function autoGenres(ids: string[]) {
  if (!ids.length) return
  void (async () => {
    for (let i = 0; i < ids.length; i += GENRE_BATCH) {
      try {
        await classifyAndSave(ids.slice(i, i + GENRE_BATCH))
      } catch {
        return
      }
    }
  })()
}
