import { useSettings } from '../store/settings'
import { create } from 'zustand'
import { useAuth } from '../store/auth'
import { usePlayer, useProgress } from '../store/player'
import { supabase } from './supabase'
import { locale } from './i18n'

/**
 * Play counts ("lượt nghe") for uploaded songs, like Spotify: a play counts
 * once a song has been listened to for 30 seconds (half of it, if shorter).
 * Skipping around doesn't add listening time; replaying counts again.
 */

/** Plays counted on this device since the catalog loaded, so numbers go up right away. */
export const usePlaysAdded = create<Record<string, number>>()(() => ({}))

/** "63.836.761" */
export const formatPlays = (n: number) => n.toLocaleString(locale())

/** "719,5 N", "1,2 Tr": short numbers like Spotify's header. */
export const formatCompact = (n: number) =>
  n < 10000 ? formatPlays(n) : new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/**
 * Who is listening, for "người nghe hằng tháng": the member's account id, or
 * a random id kept on this device. Never a name or an email.
 */
function listenerId() {
  return useAuth.getState().user?.id ?? deviceId()
}

/** A random id kept on this device (never a name, an email or an IP address). */
export function deviceId() {
  const key = 'spotifree-listener'
  let id = localStorage.getItem(key)
  if (!id || !UUID.test(id)) {
    id =
      crypto.randomUUID?.() ??
      '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (+c ^ ((Math.random() * 16) >> (+c / 4))).toString(16))
    localStorage.setItem(key, id)
  }
  return id
}

const songId = (trackId: string | null) => /^db-([0-9a-f]{8}-[0-9a-f-]{27})$/.exec(trackId ?? '')?.[1]

export function initPlayCounts() {
  if (!supabase) return
  const db = supabase
  let id: string | null = null
  let last = 0
  let listened = 0
  let counted = false

  // Tổng kết năm: the member's listening time and plays per song, sent now and then (not in Nghe riêng tư).
  let pending = { song: '', seconds: 0, plays: 0 }
  const flush = () => {
    const { song, seconds, plays } = pending
    pending = { song: '', seconds: 0, plays: 0 }
    const s = Math.round(seconds)
    if (!song || (!s && !plays) || !useAuth.getState().user) return
    // Missing until features.sql has been run: nothing is kept then.
    void db.rpc('log_listening', { song, plays, seconds: s }).then(() => {})
  }
  const remember = (song: string, seconds: number, play = 0) => {
    if (useSettings.getState().privateSession || !useAuth.getState().user) return
    if (pending.song !== song) flush()
    pending = { song, seconds: pending.seconds + seconds, plays: pending.plays + play }
    if (pending.seconds >= 120) flush()
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush())
  window.addEventListener('pagehide', flush)

  usePlayer.subscribe((s) => {
    if (s.currentId === id) return
    flush()
    id = s.currentId
    last = 0
    listened = 0
    counted = false
  })

  useProgress.subscribe((s) => {
    const t = s.currentTime
    const step = t - last
    // Back at the start (repeat, or "previous" on the same song): a new play.
    if (t < 1 && last > 5) {
      flush()
      listened = 0
      counted = false
    }
    last = t
    const song = songId(id)
    if (!song || !s.isPlaying || step <= 0 || step > 2) return
    remember(song, step)
    if (counted) return
    listened += step
    if (listened < Math.min(30, (s.duration || 60) / 2)) return
    counted = true
    remember(song, 0, 1)
    const track = id!
    const added = () => usePlaysAdded.setState((p) => ({ ...p, [track]: (p[track] ?? 0) + 1 }))
    // Private listening: the play counts, but not who listened.
    if (useSettings.getState().privateSession) {
      void db.rpc('count_play', { song }).then((r) => !r.error && added())
      return
    }
    void db.rpc('count_listen', { song, listener: listenerId() }).then(({ error }) => {
      if (!error) return added()
      // The database doesn't have count_listen yet (setup.sql not run again): count the play only.
      void db.rpc('count_play', { song }).then((r) => !r.error && added())
    })
  })
}
