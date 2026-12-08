/**
 * "Nghe cùng nhau" (Jam): friends listen to the same song at the same moment, from anywhere.
 *
 * Whoever starts the Jam is its host: their player is the one everyone follows. Each change on it (song,
 * play/pause, a jump in the song, the songs coming up) is sent to the room over Supabase Realtime, plus a
 * reminder every few seconds so late or drifting players catch up. Guests can steer too: pausing, skipping,
 * picking a song or adding one to the queue on their side is sent to the host, who does it for everyone.
 *
 * Nothing is stored: a room is just a channel named after a random code, open while people are in it.
 * It uses the public key only (the room code is the invitation), so it doesn't depend on anyone's session.
 */
import { RealtimeClient, type RealtimeChannel } from '@supabase/realtime-js'
import { create } from 'zustand'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config'
import { displayName, useAuth } from '../store/auth'
import { currentTime, usePlayer, useProgress } from '../store/player'
import { getTrack } from '../store/tracks'
import { toast } from '../store/ui'
import { t } from './i18n'

export interface JamPerson {
  key: string
  name: string
  avatar?: string
  host: boolean
}

/** What the host's player is doing. */
interface JamState {
  trackId: string | null
  playing: boolean
  /** Seconds into the song when this was sent. */
  position: number
  upcoming: string[]
  /** The host plays a file from their own computer: nobody else can hear it. */
  local?: boolean
  title?: string
}

type Command = { cmd: 'play' } | { cmd: 'pause' } | { cmd: 'next' } | { cmd: 'track'; id: string } | { cmd: 'add'; id: string; by: string }

interface Jam {
  id: string | null
  role: 'host' | 'guest' | null
  status: 'connecting' | 'live' | 'error'
  people: JamPerson[]
  /** The host's last state, as a guest received it. */
  state: JamState | null
}

export const useJam = create<Jam>(() => ({ id: null, role: null, status: 'connecting', people: [], state: null }))

const SAVED = 'spotifree-jam'
/** How far a guest may drift from the host before being moved back in step (seconds). */
const DRIFT = 1.6
const HEARTBEAT_MS = 4000
/** Rough time a message takes to arrive, added to the host's position. */
const LATENCY = 0.15

let client: RealtimeClient | null = null
let channel: RealtimeChannel | null = null
let unsubs: (() => void)[] = []
let beat: ReturnType<typeof setInterval> | undefined
/** Until then, player changes are the Jam's own doing (applying the host's state), not the listener's. */
let applyingUntil = 0
let hostGoneTimer: ReturnType<typeof setTimeout> | undefined
let warnedLocal = false

const me = () => {
  const u = useAuth.getState().user
  return {
    key: u?.id ?? `guest-${Math.random().toString(36).slice(2, 8)}`,
    name: displayName(u) || t('Một người nghe'),
    avatar: (u?.user_metadata?.avatar_url as string | undefined) || undefined,
  }
}

export const jamPath = (id: string) => `/jam/${id}`
export const newJamId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('')

const jamContext = (name: string) => ({ type: 'similar' as const, id: 'jam', name: t('Jam của {0}', name) })
const hostName = () => useJam.getState().people.find((p) => p.host)?.name ?? t('chủ phòng')

/** Start a Jam with what's playing now; returns the room code. */
export function startJam() {
  const id = newJamId()
  void connect(id, 'host')
  return id
}

/** Join a friend's Jam (from their link). */
export function joinJam(id: string) {
  if (useJam.getState().id === id) return
  void connect(id, 'guest')
}

/** Leave (a guest), or end it for everyone (the host). */
export function leaveJam() {
  const { role } = useJam.getState()
  if (role === 'host') void channel?.send({ type: 'broadcast', event: 'end', payload: {} })
  disconnect()
  toast(role === 'host' ? t('Đã kết thúc Jam') : t('Đã rời Jam'))
}

/** A Jam open in this tab before a reload: join it again. */
export function resumeJam() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVED) ?? 'null') as { id: string; role: 'host' | 'guest' } | null
    if (saved?.id) void connect(saved.id, saved.role)
  } catch {
    /* nothing saved */
  }
}

/** A guest's "Thêm vào hàng đợi": goes to the shared queue, through the host. */
export function addToJam(id: string) {
  const { role } = useJam.getState()
  if (role === 'host') usePlayer.getState().addToQueue(id)
  else command({ cmd: 'add', id, by: me().name })
  toast(t('Đã thêm vào Jam'))
}

function disconnect() {
  clearInterval(beat)
  clearTimeout(hostGoneTimer)
  unsubs.forEach((u) => u())
  unsubs = []
  if (channel) void client?.removeChannel(channel)
  channel = null
  client?.disconnect()
  client = null
  sessionStorage.removeItem(SAVED)
  useJam.setState({ id: null, role: null, status: 'connecting', people: [], state: null })
}

async function connect(id: string, role: 'host' | 'guest') {
  disconnect()
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return
  const self = me()
  useJam.setState({ id, role, status: 'connecting', people: [], state: null })
  sessionStorage.setItem(SAVED, JSON.stringify({ id, role }))
  warnedLocal = false
  client = new RealtimeClient(`${SUPABASE_URL}/realtime/v1`, { params: { apikey: SUPABASE_ANON_KEY } })
  const ch = client.channel(`jam-${id}`, { config: { broadcast: { self: false }, presence: { key: self.key } } })
  channel = ch

  ch.on('presence', { event: 'sync' }, () => {
    const people = Object.values(ch.presenceState<Omit<JamPerson, 'key'> & { key?: string }>())
      .map((list) => list[0])
      .filter(Boolean)
      .map((p) => ({ key: p.key ?? '', name: p.name, avatar: p.avatar, host: p.host }))
      .sort((a, b) => Number(b.host) - Number(a.host))
    useJam.setState({ people })
    if (role !== 'guest') return
    // The host closed their app: wait a little (a reload), then the Jam is over.
    clearTimeout(hostGoneTimer)
    if (!people.some((p) => p.host))
      hostGoneTimer = setTimeout(() => {
        if (useJam.getState().id !== id || useJam.getState().people.some((p) => p.host)) return
        disconnect()
        toast(t('Chủ phòng đã rời đi, Jam kết thúc'))
      }, 25000)
  })

  if (role === 'host') {
    ch.on('broadcast', { event: 'hello' }, () => pushState())
    ch.on('broadcast', { event: 'cmd' }, ({ payload }) => runCommand(payload as Command))
    ch.on('presence', { event: 'join' }, () => pushState())
  } else {
    ch.on('broadcast', { event: 'state' }, ({ payload }) => applyState(payload as JamState))
    ch.on('broadcast', { event: 'end' }, () => {
      disconnect()
      toast(t('Chủ phòng đã kết thúc Jam'))
    })
  }

  ch.subscribe((status) => {
    if (useJam.getState().id !== id) return
    if (status === 'SUBSCRIBED') {
      useJam.setState({ status: 'live' })
      void ch.track({ key: self.key, name: self.name, avatar: self.avatar, host: role === 'host' })
      if (role === 'host') pushState()
      else void ch.send({ type: 'broadcast', event: 'hello', payload: {} })
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') useJam.setState({ status: 'error' })
  })

  if (role === 'host') watchHost()
  else watchGuest()
}

// ---------- host ----------

function snapshot(): JamState {
  const p = usePlayer.getState()
  const tk = p.currentId ? getTrack(p.currentId) : undefined
  const upcoming = [...p.userQueue, ...p.queue.slice(p.index + 1)].filter((id) => !getTrack(id)?.local).slice(0, 30)
  return {
    trackId: p.currentId,
    playing: useProgress.getState().isPlaying,
    position: currentTime(),
    upcoming,
    local: tk?.local || undefined,
    title: tk?.local ? tk.title : undefined,
  }
}

function pushState() {
  if (useJam.getState().role !== 'host' || !channel) return
  void channel.send({ type: 'broadcast', event: 'state', payload: snapshot() })
}

function watchHost() {
  unsubs.push(
    usePlayer.subscribe((now, before) => {
      if (
        now.currentId !== before.currentId ||
        now.userQueue !== before.userQueue ||
        now.queue !== before.queue ||
        now.index !== before.index
      )
        pushState()
    }),
    useProgress.subscribe((now, before) => {
      // Played, paused, or jumped in the song (the time moved more than playing would).
      if (now.isPlaying !== before.isPlaying || Math.abs(now.currentTime - before.currentTime) > 2.5) pushState()
    }),
  )
  beat = setInterval(pushState, HEARTBEAT_MS)
}

function runCommand(c: Command) {
  const p = usePlayer.getState()
  const playing = useProgress.getState().isPlaying
  if (c.cmd === 'play' && !playing) p.toggle()
  else if (c.cmd === 'pause' && playing) p.toggle()
  else if (c.cmd === 'next') p.next()
  else if (c.cmd === 'add') {
    if (!getTrack(c.id)) return
    p.addToQueue(c.id)
    toast(t('{0} đã thêm "{1}" vào Jam', c.by, getTrack(c.id)!.title))
  } else if (c.cmd === 'track' && c.id !== p.currentId && getTrack(c.id)) {
    const upcoming = [...p.userQueue, ...p.queue.slice(p.index + 1)].filter((x) => x !== c.id)
    p.playContext([c.id, ...upcoming], 0, p.context ?? jamContext(me().name))
  }
}

// ---------- guest ----------

function command(c: Command) {
  void channel?.send({ type: 'broadcast', event: 'cmd', payload: c })
}

function applyState(s: JamState) {
  useJam.setState({ state: s })
  const p = usePlayer.getState()
  if (!s.trackId) return
  if (s.local || !getTrack(s.trackId)) {
    if (!warnedLocal) toast(t('{0} đang phát bài từ máy của họ, bài này không nghe chung được', hostName()))
    warnedLocal = true
    if (useProgress.getState().isPlaying) hold(() => p.toggle())
    return
  }
  warnedLocal = false
  const at = s.position + (s.playing ? LATENCY : 0)
  if (p.currentId !== s.trackId) {
    hold(() => {
      p.playContext([s.trackId!, ...s.upcoming.filter((id) => getTrack(id))], 0, jamContext(hostName()))
      p.seek(at)
      if (!s.playing) setTimeout(() => useProgress.getState().isPlaying && hold(() => usePlayer.getState().toggle()), 300)
    })
    return
  }
  if (Math.abs(currentTime() - at) > DRIFT) hold(() => p.seek(at))
  const playing = useProgress.getState().isPlaying
  if (s.playing !== playing) hold(() => p.toggle())
  // Same song: keep the songs coming up in step, so the next one is the same for everyone.
  const mine = [...p.userQueue, ...p.queue.slice(p.index + 1)]
  if (mine.slice(0, s.upcoming.length).join() !== s.upcoming.join())
    hold(() => usePlayer.setState({ queue: [s.trackId!, ...s.upcoming.filter((id) => getTrack(id))], index: 0, userQueue: [] }))
}

/** Do something to the player on the Jam's behalf (not to be sent back to the host as the guest's own action). */
function hold(fn: () => void) {
  applyingUntil = performance.now() + 1200
  fn()
}

/**
 * The song is in its last seconds: a change now is the song ending (or the crossfade into the next one),
 * which the host's player does too, not the listener skipping. (Read before the new song resets the time.)
 */
function nearEnd(margin: number) {
  const { currentTime: at, duration } = useProgress.getState()
  return duration > 0 && at >= duration - margin
}

function watchGuest() {
  unsubs.push(
    usePlayer.subscribe((now, before) => {
      if (now.currentId === before.currentId || performance.now() < applyingUntil || !now.currentId) return
      if (nearEnd(15)) return
      const s = useJam.getState().state
      // The listener skipped or picked another song: the host plays it for everyone.
      if (s && now.currentId === s.upcoming[0]) command({ cmd: 'next' })
      else command({ cmd: 'track', id: now.currentId })
    }),
    useProgress.subscribe((now, before) => {
      if (now.isPlaying === before.isPlaying || performance.now() < applyingUntil) return
      // Stopping at the very end is the song finishing, not a pause.
      if (!now.isPlaying && nearEnd(1.5)) return
      command({ cmd: now.isPlaying ? 'play' : 'pause' })
    }),
  )
  // Ask again now and then, in case a message was missed.
  beat = setInterval(() => void channel?.send({ type: 'broadcast', event: 'hello', payload: {} }), HEARTBEAT_MS * 3)
}
