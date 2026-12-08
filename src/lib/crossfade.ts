/**
 * Two audio "decks", like a DJ's: one plays (the active deck, the one the app
 * follows), the other waits with the next song preloaded. A transition swaps
 * their roles: the preloaded deck starts, and the old one either stops at once
 * (gapless) or keeps playing while the two volumes cross (crossfade).
 *
 * Why HTMLAudioElement volumes and not Web Audio gain nodes: routing an element
 * through Web Audio silences any source without CORS headers, and the Creative
 * Commons catalog (Jamendo) sends none. On iOS, Web Audio routing also stops when
 * the screen locks, and element volumes are read-only, so crossfading is off
 * there and the player keeps its single-element behaviour.
 *
 * This module knows nothing about queues or stores: the player decides *what*
 * plays next and *when*; the decks only load, swap and mix.
 */

export type Curve = (p: number) => number
/** Equal-power curves: the overall loudness stays even through the overlap (no dip, no clipping). */
export const fadeInCurve: Curve = (p) => Math.sin((p * Math.PI) / 2)
export const fadeOutCurve: Curve = (p) => Math.cos((p * Math.PI) / 2)

const RAMP_STEP_MS = 40

export interface DeckCallbacks {
  /** The listener's volume (0–1) right now; read on every step, so volume changes during a fade apply. */
  volume: () => number
  muted: () => boolean
}

export class Decks {
  readonly decks: [HTMLAudioElement, HTMLAudioElement]
  private activeIndex = 0
  /** Song id loaded (or loading) in the standby deck, and how that's going. */
  private preloadedId: string | null = null
  private preloadState: 'loading' | 'ready' | 'failed' = 'loading'
  /** The deck fading out during a crossfade. */
  private outgoing: HTMLAudioElement | null = null
  private rampTimer: ReturnType<typeof setInterval> | undefined
  private readonly cb: DeckCallbacks
  /** "Cân bằng âm lượng": how much each deck's song is turned down (1 = as is). */
  private readonly gains = new WeakMap<HTMLAudioElement, number>()
  private gain(d: HTMLAudioElement) {
    return this.gains.get(d) ?? 1
  }

  constructor(cb: DeckCallbacks) {
    this.cb = cb
    this.decks = [new Audio(), new Audio()]
    for (const d of this.decks) {
      d.preload = 'auto'
      d.addEventListener('canplaythrough', () => d === this.standby && this.preloadedId && (this.preloadState = 'ready'))
      d.addEventListener('canplay', () => {
        // Some browsers hold back canplaythrough on slow networks; enough data to start is fine.
        if (d === this.standby && this.preloadedId && this.preloadState === 'loading' && d.readyState >= 3) this.preloadState = 'ready'
      })
      d.addEventListener('error', () => {
        if (d === this.standby && this.preloadedId) this.preloadState = 'failed'
      })
      // The fading-out song reached its end before the fade did: drop it.
      d.addEventListener('ended', () => d === this.outgoing && this.finish())
    }
  }

  get active() {
    return this.decks[this.activeIndex]
  }
  get standby() {
    return this.decks[1 - this.activeIndex]
  }
  get transitioning() {
    return !!this.outgoing
  }
  isDeck(el: EventTarget | null) {
    return el === this.decks[0] || el === this.decks[1]
  }

  // ---------- preloading ----------

  /**
   * Start loading `id` in the standby deck. No-op if it's already there, and no retry
   * after a failure: the player then falls back to an ordinary switch. Only one song is ever preloaded.
   */
  preload(id: string, src: string) {
    if (this.preloadedId === id) return
    if (this.transitioning) return // the standby deck is busy fading the old song out
    const d = this.standby
    this.preloadedId = id
    this.preloadState = 'loading'
    d.muted = this.cb.muted()
    d.volume = 0
    d.src = src
    d.load()
  }

  /** Forget the preloaded song and free its buffer (the next song changed, or none will play). */
  clearPreload() {
    if (!this.preloadedId || this.transitioning) return
    this.preloadedId = null
    release(this.standby)
  }

  isReady(id: string) {
    return this.preloadedId === id && this.preloadState === 'ready'
  }
  /** `id` is preloaded or still loading in the standby deck (not failed): worth switching to. */
  holds(id: string) {
    return this.preloadedId === id && this.preloadState !== 'failed'
  }

  // ---------- transitions ----------

  /**
   * Make the standby deck (holding `id`) the active one. With `fadeSeconds` > 0
   * the old deck keeps playing and the two cross over that long; otherwise the
   * old deck stops right away. The caller starts playback on the new active deck.
   */
  swapTo(id: string, fadeSeconds: number) {
    if (!this.holds(id)) return false
    this.finish()
    const old = this.active
    this.activeIndex = 1 - this.activeIndex
    this.preloadedId = null
    const next = this.active
    next.muted = this.cb.muted()
    if (fadeSeconds > 0 && !old.paused && !old.ended) {
      next.volume = 0
      this.outgoing = old
      this.ramp(fadeSeconds)
    } else {
      next.volume = this.cb.volume() * this.gain(next)
      release(old)
    }
    return true
  }

  private ramp(seconds: number) {
    clearInterval(this.rampTimer)
    const start = performance.now()
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / (seconds * 1000))
      const v = this.cb.volume()
      const m = this.cb.muted()
      this.active.muted = m
      this.active.volume = v * fadeInCurve(p) * this.gain(this.active)
      if (this.outgoing) {
        this.outgoing.muted = m
        this.outgoing.volume = v * fadeOutCurve(p) * this.gain(this.outgoing)
      }
      if (p >= 1) this.finish()
    }
    step()
    this.rampTimer = setInterval(step, RAMP_STEP_MS)
  }

  /** End any crossfade now: the old song stops, the new one plays at the listener's volume. Safe to call any time. */
  finish() {
    clearInterval(this.rampTimer)
    this.rampTimer = undefined
    if (this.outgoing) {
      release(this.outgoing)
      this.outgoing = null
    }
    this.active.volume = this.cb.volume() * this.gain(this.active)
  }

  /** Turn the song in this deck down by `gain` (≤ 1) to match the others; applies at once if it's playing alone. */
  setGain(d: HTMLAudioElement, gain: number) {
    this.gains.set(d, gain)
    if (d === this.active && !this.transitioning) d.volume = this.cb.volume() * gain
  }

  /** Apply a volume / mute change to whatever is playing (both decks during a fade). */
  setVolume(v: number, muted: boolean) {
    for (const d of this.decks) d.muted = muted
    if (!this.transitioning) this.active.volume = v * this.gain(this.active)
  }
}

/** Stop a deck and let the browser drop its buffered audio. */
function release(d: HTMLAudioElement) {
  d.pause()
  d.removeAttribute('src')
  d.load()
}
