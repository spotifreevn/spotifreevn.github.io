import { Maximize2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useIsMobile } from '../lib/platform'
import { ytHost } from '../lib/youtube'
import { usePlayer, useProgress } from '../store/player'
import { useTrack } from '../store/tracks'
import { useUi } from '../store/ui'

/** Places where the music video can show; the most recently mounted visible one wins. */
const slots: { el: HTMLElement; z: number }[] = []

/**
 * An empty box that the playing music video is laid over (the "now playing"
 * panel, the full-screen player on phones).
 */
export function VideoSlot({ className = '', z = 20 }: { className?: string; z?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const entry = { el: ref.current!, z }
    slots.push(entry)
    return () => {
      slots.splice(slots.indexOf(entry), 1)
    }
  }, [z])
  return <div ref={ref} className={`bg-black ${className}`} />
}

/**
 * Holds the YouTube iframe for the whole app. It follows a <VideoSlot> when
 * one is on screen, and otherwise floats in a corner. YouTube's terms don't
 * allow hiding the player while it plays, so it is never hidden then.
 */
export function VideoDock() {
  const source = useProgress((s) => s.source)
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const mobile = useIsMobile()
  const boxRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const [floating, setFloating] = useState(true)
  const active = source === 'youtube' && !!track?.youtubeId

  useEffect(() => {
    hostRef.current!.appendChild(ytHost)
  }, [])

  useEffect(() => {
    const box = boxRef.current!
    if (!active) {
      box.style.visibility = 'hidden'
      return
    }
    let frame = 0
    let wasFloating: boolean | undefined
    const tick = () => {
      frame = requestAnimationFrame(tick)
      let placed = false
      for (let i = slots.length - 1; i >= 0 && !placed; i--) {
        const { el, z } = slots[i]
        // The text-size setting zooms <body>; measured rects are zoomed, but positions we set get zoomed again.
        const zoom = parseFloat(getComputedStyle(document.body).zoom) || 1
        const raw = el.getBoundingClientRect()
        const r = new DOMRect(raw.x / zoom, raw.y / zoom, raw.width / zoom, raw.height / zoom)
        if (r.width < 2 || r.height < 2) continue // hidden (e.g. panel not shown at this width)
        // Clip to the scrolling panel it sits in, like a normal element would be.
        const clipRaw = el.closest('.scroll-area')?.getBoundingClientRect()
        const clip = clipRaw && new DOMRect(clipRaw.x / zoom, clipRaw.y / zoom, clipRaw.width / zoom, clipRaw.height / zoom)
        const top = clip ? Math.max(0, clip.top - r.top) : 0
        const bottom = clip ? Math.max(0, r.bottom - clip.bottom) : 0
        Object.assign(box.style, {
          left: `${r.left}px`,
          top: `${r.top}px`,
          width: `${r.width}px`,
          height: `${r.height}px`,
          right: '',
          bottom: '',
          zIndex: String(z),
          clipPath: top || bottom ? `inset(${top}px 0 ${bottom}px 0 round 12px)` : '',
          visibility: top + bottom >= r.height ? 'hidden' : 'visible',
        })
        placed = true
      }
      if (!placed) {
        // The smallest player YouTube allows (200×200), under a 32px title bar.
        Object.assign(box.style, {
          left: '',
          top: '',
          right: mobile ? '8px' : '16px',
          bottom: mobile ? 'calc(env(safe-area-inset-bottom) + 132px)' : '100px',
          width: '200px',
          height: '232px',
          zIndex: '30',
          clipPath: '',
          visibility: 'visible',
        })
      }
      if (wasFloating !== !placed) {
        wasFloating = !placed
        setFloating(!placed)
      }
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [active, mobile])

  return (
    <div
      ref={boxRef}
      style={{ visibility: 'hidden', position: 'fixed' }}
      className={`flex flex-col overflow-hidden rounded-xl bg-black ${
        floating ? 'shadow-[0_12px_40px_rgba(0,0,0,0.6)] ring-1 ring-white/10' : ''
      }`}
    >
      {floating && (
        <div className="flex h-8 shrink-0 items-center gap-2 bg-[#15151d] pr-1 pl-3 text-xs">
          <span className="min-w-0 flex-1 truncate font-semibold">{track?.title}</span>
          <button
            aria-label="Mở rộng"
            title="Mở rộng"
            onClick={() => useUi.setState(mobile ? { fullPlayerOpen: true } : { showNowPlaying: true })}
            className="rounded p-1.5 text-subdued hover:bg-white/10 hover:text-white"
          >
            <Maximize2 size={14} />
          </button>
        </div>
      )}
      <div ref={hostRef} className="min-h-0 flex-1" />
    </div>
  )
}
