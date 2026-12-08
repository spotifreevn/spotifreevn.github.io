/**
 * "Bộ chỉnh âm" (equalizer): six bands, like Spotify's, between the audio decks and the speakers.
 *
 * Only songs whose server allows it (CORS: Spotifree's own uploads, files from this computer) can pass
 * through Web Audio: any other source would come out silent. So a deck is routed only when the
 * equalizer is wanted, and lib/crossfade swaps a routed deck for a plain one before it loads a song
 * from elsewhere (the Creative Commons catalog): those simply play without the equalizer.
 *
 * Off on iOS, where Web Audio stops when the screen locks.
 */
import { isIOS } from './platform'

/** Centre of each band, in Hz. */
export const EQ_BANDS = [60, 150, 400, 1000, 2400, 15000] as const
export const EQ_MAX_DB = 12

export const EQ_PRESETS: { id: string; name: string; gains: number[] }[] = [
  { id: 'flat', name: 'Phẳng', gains: [0, 0, 0, 0, 0, 0] },
  { id: 'bass', name: 'Bass mạnh', gains: [7, 5, 1, 0, 0, 1] },
  { id: 'pop', name: 'Pop', gains: [-1, 2, 4, 3, 1, -1] },
  { id: 'vocal', name: 'Giọng hát', gains: [-3, -2, 2, 5, 4, 1] },
  { id: 'acoustic', name: 'Acoustic', gains: [4, 3, 1, 2, 3, 3] },
  { id: 'edm', name: 'Nhạc điện tử', gains: [6, 4, 0, -1, 3, 5] },
  { id: 'rock', name: 'Rock', gains: [5, 3, -1, -1, 3, 5] },
  { id: 'night', name: 'Đêm khuya', gains: [-4, -2, 0, 2, 0, -3] },
  { id: 'small', name: 'Loa nhỏ', gains: [-6, 3, 4, 2, 2, 0] },
]

export const eqSupported = !isIOS && typeof AudioContext !== 'undefined'

let ctx: AudioContext | null = null
let filters: BiquadFilterNode[] = []
let wanted = false
let gains: number[] = [0, 0, 0, 0, 0, 0]
const routed = new WeakSet<HTMLMediaElement>()

/** The song's address lets Web Audio hear it (otherwise it must play outside the equalizer). */
export function canRoute(src: string) {
  if (!src) return false
  if (src.startsWith('blob:') || src.startsWith('data:')) return true
  try {
    const u = new URL(src, location.href)
    return u.origin === location.origin || u.hostname.endsWith('.supabase.co')
  } catch {
    return false
  }
}

export const isRouted = (d: HTMLMediaElement) => routed.has(d)

function graph() {
  if (ctx) return ctx
  ctx = new AudioContext({ latencyHint: 'playback' })
  filters = EQ_BANDS.map((hz, i) => {
    const f = ctx!.createBiquadFilter()
    f.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking'
    f.frequency.value = hz
    f.Q.value = 1.1
    f.gain.value = wanted ? gains[i] : 0
    return f
  })
  for (let i = 1; i < filters.length; i++) filters[i - 1].connect(filters[i])
  // A little headroom so boosted bands don't clip.
  const out = ctx.createGain()
  out.gain.value = headroom()
  filters[filters.length - 1].connect(out).connect(ctx.destination)
  outGain = out
  return ctx
}
let outGain: GainNode | null = null
const headroom = () => (wanted ? Math.pow(10, -Math.max(0, ...gains) / 20 / 2) : 1)

/**
 * Pass this deck through the equalizer, if it is on and the deck's song allows it. Once routed, a deck
 * stays routed (the browser can't undo it); flat bands then leave the sound as it was.
 */
export function route(d: HTMLMediaElement) {
  if (!eqSupported || routed.has(d) || !wanted) return
  // The address just set (currentSrc still names the previous song until the new one starts loading).
  if (!canRoute(d.getAttribute('src') ?? '')) return
  const c = graph()
  c.createMediaElementSource(d).connect(filters[0])
  routed.add(d)
  if (!d.paused) void c.resume()
}

/** Playback is starting: the audio context may only run once the listener has interacted. */
export function wake() {
  if (ctx && ctx.state !== 'running') void ctx.resume()
}

/** Turn the equalizer on/off or change its bands; `decks` are routed now if it was just turned on. */
export function setEq(on: boolean, next: number[], decks: readonly HTMLMediaElement[]) {
  wanted = eqSupported && on
  gains = next.slice(0, EQ_BANDS.length)
  if (ctx) {
    const now = ctx.currentTime
    filters.forEach((f, i) => f.gain.setTargetAtTime(wanted ? gains[i] : 0, now, 0.04))
    outGain?.gain.setTargetAtTime(headroom(), now, 0.04)
  }
  if (wanted) for (const d of decks) route(d)
  wake()
}

/** dB at each of `freqs` for these band gains, to draw the curve (no audio needed). */
export function eqCurve(bands: number[], freqs: Float32Array<ArrayBuffer>): Float32Array {
  const off = new OfflineAudioContext(1, 128, 44100)
  const total = new Float32Array(freqs.length)
  const mag = new Float32Array(freqs.length)
  const phase = new Float32Array(freqs.length)
  EQ_BANDS.forEach((hz, i) => {
    const f = off.createBiquadFilter()
    f.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking'
    f.frequency.value = hz
    f.Q.value = 1.1
    f.gain.value = bands[i] ?? 0
    f.getFrequencyResponse(freqs, mag, phase)
    for (let k = 0; k < freqs.length; k++) total[k] += 20 * Math.log10(mag[k] || 1e-6)
  })
  return total
}
