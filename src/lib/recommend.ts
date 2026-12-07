import { getTrack } from '../store/tracks'
import type { Track } from '../types'
import { analysisOf, mixScore } from './analysis'
import { artistsOf, genreOf, playableTracks, tasteProfile } from './taste'

/**
 * Smart transitions, part 3: what plays after a list ends (Tự động phát). Like a
 * DJ, it builds a chain where each song flows into the next: keys that blend on
 * the Camelot wheel, close tempos, a steady energy, the same mood (artists and
 * genre of what was just played), and the listener's taste. A little randomness
 * keeps it fresh, and no artist plays twice in a row.
 */
export function smartQueue(played: string[], count = 20): string[] {
  const recent = played.slice(-40)
  const done = new Set(recent)
  const session = recent
    .slice(-8)
    .map(getTrack)
    .filter((t): t is Track => !!t)
  const sessionArtists = new Set(session.flatMap(artistsOf))
  const sessionGenres = new Set(session.map(genreOf).filter(Boolean))
  const taste = tasteProfile()

  // The same song uploaded twice (a single and its album version) counts once.
  const sameSong = (t: Track) => `${t.title.toLowerCase().trim()}|${artistsOf(t)[0]}`
  const heard = new Set(
    recent
      .map(getTrack)
      .filter((t): t is Track => !!t)
      .map(sameSong),
  )
  const unique = (list: Track[]) => {
    const seen = new Set<string>()
    return list.filter((t) => !seen.has(sameSong(t)) && seen.add(sameSong(t)))
  }
  let pool = unique(playableTracks().filter((t) => !done.has(t.id) && !heard.has(sameSong(t))))
  // Everything was played recently: allow songs again, except the last few.
  if (!pool.length) {
    const last = new Set(played.slice(-5))
    pool = unique(playableTracks().filter((t) => !last.has(t.id)))
  }
  if (!pool.length) return played.slice(-1)

  const mood = new Map(
    pool.map((t) => [
      t.id,
      (artistsOf(t).some((a) => sessionArtists.has(a)) ? 1.2 : 0) +
        (sessionGenres.has(genreOf(t)) ? 0.8 : 0) +
        1.6 * taste.score(t) +
        0.25 * Math.log10(1 + (t.plays ?? 0)),
    ]),
  )

  const picks: Track[] = []
  let prev = session[session.length - 1]
  while (picks.length < count && pool.length) {
    const a = analysisOf(prev)
    const lastArtists = new Set(picks.slice(-3).flatMap(artistsOf))
    let best = pool[0]
    let bestScore = -Infinity
    for (const t of pool) {
      const b = analysisOf(t)
      // Unknown sound: a neutral score, so analysed songs that fit win, and clashing ones lose.
      const flow = a && b ? mixScore(a, b) : 0.5
      const same = prev && artistsOf(t).some((x) => artistsOf(prev).includes(x)) ? 1.2 : 0
      const repeat = artistsOf(t).some((x) => lastArtists.has(x)) ? 0.5 : 0
      const s = (mood.get(t.id) ?? 0) + 6 * flow - same - repeat + 0.5 * Math.random()
      if (s > bestScore) {
        bestScore = s
        best = t
      }
    }
    picks.push(best)
    pool = pool.filter((t) => t !== best)
    prev = best
  }
  return picks.map((t) => t.id)
}
