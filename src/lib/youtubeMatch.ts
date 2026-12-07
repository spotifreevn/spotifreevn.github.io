import { create } from 'zustand'
import { isNativeApp } from './platform'

/**
 * The official YouTube video of catalog songs (Edge Function youtube-match), so they play in full in
 * Spotifree's player through YouTube's embedded player: free, on YouTube's terms (the video stays
 * visible, YouTube may show its ads). Each song is searched once on the server and kept there.
 *
 *   on      : the function is set up; catalog songs play from their official video
 *   off     : not set up yet (or the iOS app, where YouTube's player doesn't play embedded)
 *   unknown : not asked yet
 */
export type YouTubeStatus = 'unknown' | 'on' | 'off'

const URL_ = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/functions/v1/youtube-match`
/** Songs with no official video found, so their button is the sample, not "play". */
const NONE_KEY = 'spotifree-yt-none'
const NONE_DAYS = 7
const NONE_MAX = 1500

function loadNone(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(NONE_KEY) ?? '{}') as Record<string, number>
    const since = Date.now() - NONE_DAYS * 86400_000
    return Object.fromEntries(Object.entries(all).filter(([, at]) => at > since))
  } catch {
    return {}
  }
}

export const useYouTubeMatch = create<{ status: YouTubeStatus; none: Record<string, number> }>(() => ({
  status: isNativeApp ? 'off' : 'unknown',
  none: loadNone(),
}))

export interface Found {
  youtubeId: string
  channel: string | null
}
/** null: no official video; undefined: not known now (not set up, quota, network). */
export type Lookup = Found | null | undefined

const known = new Map<string, Found | null>()
const asking = new Map<string, Promise<Lookup>>()

async function post(body: object) {
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY ?? ''
  const res = await fetch(URL_, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as {
    configured?: boolean
    results?: Record<string, { youtubeId?: string | null; channel?: string | null; pending?: boolean }>
  }
  // 404: the function isn't deployed; 503: no API key yet, or the database isn't upgraded.
  if (res.status === 404 || data.configured === false) {
    useYouTubeMatch.setState({ status: 'off' })
    return null
  }
  if (!res.ok) throw new Error(`youtube-match: HTTP ${res.status}`)
  if (useYouTubeMatch.getState().status !== 'on') useYouTubeMatch.setState({ status: 'on' })
  return data
}

let probing: Promise<void> | null = null
/** Ask once whether catalog songs can play from YouTube here. */
export function probeYouTube() {
  if (useYouTubeMatch.getState().status !== 'unknown') return Promise.resolve()
  probing ??= post({})
    .then(() => {})
    .catch(() => {
      // Offline or a network error: try again on the next call.
      probing = null
    })
  return probing
}

function markNone(ids: string[]) {
  if (!ids.length) return
  const none = { ...useYouTubeMatch.getState().none }
  for (const id of ids) none[id] = Date.now()
  const entries = Object.entries(none)
    .sort((a, b) => b[1] - a[1])
    .slice(0, NONE_MAX)
  const next = Object.fromEntries(entries)
  useYouTubeMatch.setState({ none: next })
  try {
    localStorage.setItem(NONE_KEY, JSON.stringify(next))
  } catch {
    /* storage full: it is only a hint */
  }
}

/** The official videos of these catalog songs (music_tracks ids), asking the server for what isn't known. */
export async function findYouTube(ids: string[]): Promise<Record<string, Lookup>> {
  const out: Record<string, Lookup> = {}
  const ask: string[] = []
  const waits: Promise<void>[] = []
  for (const id of ids) {
    if (known.has(id)) out[id] = known.get(id)
    else if (asking.has(id)) waits.push(asking.get(id)!.then((r) => void (out[id] = r)))
    else ask.push(id)
  }
  if (ask.length && useYouTubeMatch.getState().status !== 'off') {
    const p = post({ ids: ask })
      .then((data) => data?.results ?? {})
      .catch(() => ({}) as Record<string, { youtubeId?: string | null; channel?: string | null; pending?: boolean }>)
    const none: string[] = []
    for (const id of ask) {
      const one = p.then((results): Lookup => {
        const r = results[id]
        if (!r || r.pending) return undefined
        if (!r.youtubeId) {
          none.push(id)
          known.set(id, null)
          return null
        }
        const found = { youtubeId: r.youtubeId, channel: r.channel ?? null }
        known.set(id, found)
        return found
      })
      asking.set(id, one)
      waits.push(one.then((r) => void (out[id] = r)).finally(() => asking.delete(id)))
    }
    await p
    await Promise.all(waits)
    markNone(none)
    return out
  }
  await Promise.all(waits)
  return out
}

/**
 * The player couldn't play this video (removed, embedding turned off…): the server checks it and,
 * if YouTube really won't play it any more, forgets it so the song is searched again.
 */
export function reportYouTube(catalogId: string, youtubeId: string) {
  known.delete(catalogId)
  void post({ report: { id: catalogId, youtubeId } }).catch(() => {})
}
