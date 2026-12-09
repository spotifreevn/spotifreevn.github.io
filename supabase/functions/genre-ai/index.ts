// Spotifree Studio → Thể loại bằng AI: Claude picks the genres of each song.
//
// Supabase → Edge Functions → Deploy a new function → Via Editor → name it "genre-ai", paste this file, Deploy.
// Then Edge Functions → Secrets: ANTHROPIC_API_KEY (console.anthropic.com → API Keys). The key stays in
// Supabase: the app and the browser never see it. Each song costs a fraction of a cent.
//
// Only Studio admins may call it. Asked: { genres: [{ id, name, section }] (the genres Studio offers),
// songs: [{ id, title, artists, album?, year?, current?: genre names already chosen, bpm?, energy?,
// minor?, lyrics?: the start of the lyrics }] }, at most 20 songs at a time.
// Answers: { songs: [{ id, genres: 1–4 genre ids, best fit first }] }. Nothing is written here: Studio
// saves the result, keeping the genres an admin chose.

import Anthropic from 'npm:@anthropic-ai/sdk@1.18.0'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const env = (k: string) => Deno.env.get(k) ?? ''
const MODEL = 'claude-opus-5-5'
const MAX_SONGS = 20
const MAX_GENRES_PER_SONG = 4

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const num = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : undefined)

interface Genre {
  id: string
  name: string
  section: string
}
interface Song {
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

const SYSTEM = `You sort songs on Spotifree, a Vietnamese music app, into its genres.

For each song you get its title, artists, album, year, the genres an admin already gave it (if any), its tempo (BPM),
energy (0 = soft, 1 = loud and driving), whether it is in a minor key, and sometimes the start of its lyrics.
Use what you know about the artists and the song itself, then the sound and the lyrics.

Pick 1 to ${MAX_GENRES_PER_SONG} genres per song from the list you are given, best fit first: the style first
(e.g. Indie Việt, V-Pop, Rap Việt, R&B & Soul, Ballad), then a mood or setting only when it clearly fits
(e.g. Nhạc buồn, tâm trạng for a sad song, Chill & Lo-fi for a calm one). Rules:
- Occasion genres (Tết, Giáng sinh, wedding, children's songs, religious music) only for songs made for that occasion.
- Nhạc Remix, Vinahouse and Nhạc Cover only when the title or credits say so.
- Nhạc không lời only for instrumentals; Nhạc phim (OST) only for a film or series soundtrack.
- Era genres (Nhạc xưa, Nhạc vàng, Nhạc 8x 9x, tiền chiến, Trịnh) only for songs from or in that tradition.
- Keep the genres the admin already chose in mind: they are kept anyway, so add what is missing rather than repeating them.
- Unsure of the style: choose the broad one (V-Pop, or Nhạc Việt khác) rather than guessing a niche.
Answer for every song, using its id exactly as given.`

function describe(s: Song) {
  const lines = [`id: ${s.id}`, `title: ${s.title}`, `artists: ${s.artists}`]
  if (s.album) lines.push(`album: ${s.album}`)
  if (s.year) lines.push(`year: ${s.year}`)
  if (s.current?.length) lines.push(`admin's genres: ${s.current.join(', ')}`)
  const sound = [
    s.bpm ? `${Math.round(s.bpm)} BPM` : '',
    s.energy !== undefined ? `energy ${s.energy.toFixed(2)}` : '',
    s.minor !== undefined ? (s.minor ? 'minor key' : 'major key') : '',
  ].filter(Boolean)
  if (sound.length) lines.push(`sound: ${sound.join(', ')}`)
  if (s.lyrics) lines.push(`lyrics (start): ${s.lyrics.replace(/\s+/g, ' ')}`)
  return lines.join('\n')
}

export async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)

  // Studio admins only (the same check the database uses).
  const auth = req.headers.get('Authorization') ?? ''
  const apikey = env('SUPABASE_ANON_KEY') || req.headers.get('apikey') || ''
  const admin = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { apikey, Authorization: auth, 'Content-Type': 'application/json' },
    body: '{}',
  })
    .then((r) => (r.ok ? r.json() : false))
    .catch(() => false)
  if (admin !== true) return json({ error: 'not_admin' }, 403)

  if (!env('ANTHROPIC_API_KEY')) return json({ error: 'missing_keys', missing: ['ANTHROPIC_API_KEY'] })

  const body = await req.json().catch(() => null)
  const genres: Genre[] = (Array.isArray(body?.genres) ? body.genres : [])
    .map((g: Record<string, unknown>) => ({ id: str(g?.id, 24), name: str(g?.name, 60), section: str(g?.section, 60) }))
    .filter((g: Genre) => /^[a-z0-9]+$/.test(g.id) && g.name)
    .slice(0, 150)
  const songs: Song[] = (Array.isArray(body?.songs) ? body.songs : [])
    .map((s: Record<string, unknown>) => ({
      id: str(s?.id, 64),
      title: str(s?.title, 200),
      artists: str(s?.artists, 300),
      album: str(s?.album, 200) || undefined,
      year: num(s?.year),
      current: Array.isArray(s?.current)
        ? (s.current as unknown[])
            .map((c) => str(c, 60))
            .filter(Boolean)
            .slice(0, 6)
        : undefined,
      bpm: num(s?.bpm),
      energy: num(s?.energy),
      minor: typeof s?.minor === 'boolean' ? s.minor : undefined,
      lyrics: str(s?.lyrics, 500) || undefined,
    }))
    .filter((s: Song) => s.id && s.title)
    .slice(0, MAX_SONGS)
  if (!genres.length || !songs.length) return json({ error: 'empty' }, 400)

  const ids = genres.map((g) => g.id)
  const list = genres.map((g) => `${g.id}: ${g.name} (${g.section})`).join('\n')
  const schema = {
    type: 'object',
    properties: {
      songs: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            genres: { type: 'array', items: { type: 'string', enum: ids } },
          },
          required: ['id', 'genres'],
          additionalProperties: false,
        },
      },
    },
    required: ['songs'],
    additionalProperties: false,
  }

  const client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY') })
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      // Sorting into genres needs little deliberation.
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      // If Claude declines a request, the API retries it on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      messages: [
        {
          role: 'user',
          content: `Genres (id: name (section)):\n${list}\n\nSongs:\n\n${songs.map(describe).join('\n\n')}`,
        },
      ],
    })
    if (res.stop_reason === 'refusal') return json({ error: 'refused' }, 502)
    if (res.stop_reason === 'max_tokens') return json({ error: 'failed', detail: 'max_tokens' }, 502)
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
    const parsed = JSON.parse(text) as { songs: { id: string; genres: string[] }[] }
    const known = new Set(ids)
    const asked = new Set(songs.map((s) => s.id))
    const out = parsed.songs
      .filter((s) => asked.has(s.id))
      .map((s) => ({ id: s.id, genres: [...new Set(s.genres.filter((g) => known.has(g)))].slice(0, MAX_GENRES_PER_SONG) }))
      .filter((s) => s.genres.length)
    return json({ songs: out, model: res.model })
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return json({ error: 'bad_key' }, 502)
    if (err instanceof Anthropic.PermissionDeniedError) return json({ error: 'bad_key' }, 502)
    if (err instanceof Anthropic.RateLimitError) return json({ error: 'rate_limited' }, 429)
    if (err instanceof Anthropic.APIError) {
      return json({ error: 'failed', status: err.status ?? 0, detail: String(err.message).slice(0, 300) }, 502)
    }
    return json({ error: 'failed', detail: String((err as Error)?.message ?? err).slice(0, 300) }, 502)
  }
}

Deno.serve(handle)
