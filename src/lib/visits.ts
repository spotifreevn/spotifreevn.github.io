import { useAuth } from '../store/auth'
import { deviceId } from './plays'
import { supabase } from './supabase'

/**
 * Visits for Studio → Thống kê (supabase/stats.sql): how many devices opened Spotifree each day,
 * how many times (a session: opening it, or coming back after 30 minutes away) and how many pages
 * they viewed. Only the random device id and, when signed in, the account; nothing else.
 * Studio pages and test runs on this computer (localhost) aren't counted.
 */

/** Away this long, coming back counts as a new visit. */
const SESSION_GAP = 30 * 60_000
const FLUSH_EVERY = 60_000

let views = 0
let newSession = false
let hiddenAt = 0
let off = false
let sending = false
let lastPath = ''

const counted = () => !!supabase && !off && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)

async function flush() {
  if (!counted() || sending || (!views && !newSession)) return
  // Wait for the saved sign-in to be known, so a member's visit carries their account.
  if (!useAuth.getState().ready) return
  sending = true
  const body = { visitor: deviceId(), new_session: newSession, views }
  views = 0
  newSession = false
  const { error } = await supabase!.rpc('track_visit', body)
  sending = false
  if (error) {
    // stats.sql not run yet: stop for this visit.
    if (/track_visit|function|schema cache/i.test(error.message)) off = true
    else {
      views += body.views
      newSession ||= body.new_session
    }
  }
}

/** A page was opened (route change). */
export function countView(path: string) {
  if (path === lastPath || path.startsWith('/admin')) return
  lastPath = path
  views++
}

export function initVisits() {
  if (!counted()) return
  newSession = true
  setInterval(() => void flush(), FLUSH_EVERY)
  // The first page counts as soon as the sign-in is known.
  const stop = useAuth.subscribe((s) => {
    if (!s.ready) return
    stop()
    setTimeout(() => void flush(), 3000)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now()
      void flush()
    } else if (hiddenAt && Date.now() - hiddenAt > SESSION_GAP) {
      newSession = true
      void flush()
    }
  })
}
