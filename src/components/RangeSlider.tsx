import { useState, type CSSProperties } from 'react'

/**
 * Range input with a filled track. With `onInput` it updates live (volume);
 * otherwise it only commits when the user lets go (seeking).
 */
export function RangeSlider({
  value,
  max,
  label,
  onInput,
  onCommit,
  step = 0.1,
  className = '',
}: {
  value: number
  max: number
  label: string
  onInput?: (v: number) => void
  onCommit?: (v: number) => void
  step?: number
  className?: string
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const v = drag ?? value
  const pct = max > 0 ? Math.min(100, (v / max) * 100) : 0

  const commit = () => {
    if (drag === null) return
    onCommit?.(drag)
    setDrag(null)
  }

  return (
    <input
      type="range"
      aria-label={label}
      className={`range ${className}`}
      min={0}
      max={max || 1}
      step={step}
      value={v}
      style={{ '--val': `${pct}%` } as CSSProperties}
      onChange={(e) => {
        const n = Number(e.target.value)
        if (onInput) onInput(n)
        else setDrag(n)
      }}
      onPointerUp={commit}
      onKeyUp={commit}
      onBlur={commit}
    />
  )
}
