import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { t } from '../lib/i18n'

/**
 * Drag handle in the gap next to a side column, like Spotify's: drag to make
 * the column wider or narrower, double-click to go back to the usual width.
 * Also works with the keyboard (arrow keys, Home).
 */
export function ResizeHandle({
  edge,
  width,
  min,
  max,
  label,
  onResize,
  onReset,
}: {
  /** Which edge of the column the handle sits on. */
  edge: 'right' | 'left'
  width: number
  min: number
  max: number
  label: string
  /** New width, and the width when the drag started. */
  onResize: (width: number, startWidth: number) => void
  onReset: () => void
}) {
  const start = useRef<{ x: number; w: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const dir = edge === 'right' ? 1 : -1

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { x: e.clientX, w: width }
    setDragging(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    onResize(start.current.w + (e.clientX - start.current.x) * dir, start.current.w)
  }
  const up = () => {
    start.current = null
    setDragging(false)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 48 : 16
    if (e.key === 'ArrowRight') onResize(width + step * dir, width)
    else if (e.key === 'ArrowLeft') onResize(width - step * dir, width)
    else if (e.key === 'Home') onReset()
    else return
    e.preventDefault()
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(width)}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      title={t('{0} • kéo để đổi độ rộng, bấm đúp để về mặc định', label)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
      onKeyDown={key}
      className={`group absolute top-0 bottom-0 z-20 flex w-3 cursor-col-resize justify-center outline-none ${
        edge === 'right' ? '-right-3' : '-left-3'
      }`}
    >
      <span
        className={`my-6 w-[3px] rounded-full transition-colors duration-150 ${
          dragging ? 'bg-accent' : 'bg-transparent group-hover:bg-white/25 group-focus-visible:bg-accent'
        }`}
      />
    </div>
  )
}
