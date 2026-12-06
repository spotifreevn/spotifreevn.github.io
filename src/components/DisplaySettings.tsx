import { Settings2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSettings, type TextSize } from '../store/settings'

const SIZES: { id: TextSize; label: string; sample: string }[] = [
  { id: 'small', label: 'Nhỏ', sample: 'text-[13px]' },
  { id: 'normal', label: 'Vừa', sample: 'text-[15px]' },
  { id: 'large', label: 'Lớn', sample: 'text-[17px]' },
  { id: 'xlarge', label: 'Rất lớn', sample: 'text-[19px]' },
]

const SHORTCUTS: [string, string][] = [
  ['Space', 'Phát / tạm dừng'],
  ['Ctrl + → / ←', 'Bài tiếp / bài trước'],
  ['Ctrl + ↑ / ↓', 'Tăng / giảm âm lượng'],
  ['Shift + → / ←', 'Tua tới / lùi 5 giây'],
  ['/ hoặc Ctrl + K', 'Tìm kiếm'],
  ['?', 'Mở bảng này'],
]

/** Settings button in the top bar: opens display settings (text size, contrast, motion) and the shortcut list. */
export function DisplaySettingsButton() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, [contenteditable]')
      if (e.key === 'Escape') setOpen(false)
      if (e.key === '?' && !typing) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [])

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        aria-label="Cài đặt hiển thị"
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Cài đặt hiển thị (?)"
        onClick={() => setOpen(!open)}
        className={`flex h-10 w-10 items-center justify-center rounded-full transition ${
          open ? 'bg-white text-black' : 'bg-black/40 text-white hover:bg-black/60'
        }`}
      >
        <Settings2 size={19} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Cài đặt hiển thị"
          className="fixed inset-x-3 top-16 z-50 max-h-[80vh] overflow-y-auto rounded-3xl bg-elevated p-5 shadow-[0_24px_60px_-10px_rgba(0,0,0,0.8)] ring-1 ring-white/10 md:absolute md:inset-x-auto md:top-12 md:right-0 md:w-[380px]"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-extrabold tracking-tight">Cài đặt hiển thị</h2>
            <button
              aria-label="Đóng"
              onClick={() => setOpen(false)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-subdued hover:bg-white/10 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>

          <DisplayControls />
          <div className="mt-5 mb-2 text-sm font-bold">Phím tắt</div>
          <ShortcutList />
        </div>
      )}
    </div>
  )
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-2xl px-1 py-2.5 text-left"
    >
      <span>
        <span className="block text-sm font-bold">{label}</span>
        <span className="block text-xs text-subdued">{hint}</span>
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-white/20'}`} aria-hidden>
        <span
          className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  )
}

/** Text size, contrast and motion: in the top-bar popover and on the Settings page. */
export function DisplayControls() {
  const { textSize, highContrast, reduceMotion, set } = useSettings()
  return (
    <>
      <div className="mb-2 text-sm font-bold">Cỡ chữ</div>
      <div role="radiogroup" aria-label="Cỡ chữ" className="mb-5 grid grid-cols-4 gap-1.5 rounded-2xl bg-black/30 p-1.5">
        {SIZES.map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={textSize === s.id}
            onClick={() => set({ textSize: s.id })}
            className={`flex flex-col items-center gap-0.5 rounded-xl py-2 transition ${
              textSize === s.id ? 'bg-white text-black' : 'text-white/85 hover:bg-white/10'
            }`}
          >
            <span className={`font-extrabold ${s.sample}`}>Aa</span>
            <span className="text-[11px] font-semibold">{s.label}</span>
          </button>
        ))}
      </div>

      <Toggle
        label="Tương phản cao"
        hint="Chữ phụ sáng hơn, viền rõ hơn"
        checked={highContrast}
        onChange={(v) => set({ highContrast: v })}
      />
      <Toggle
        label="Giảm hiệu ứng chuyển động"
        hint="Tắt các hiệu ứng trượt, phóng to"
        checked={reduceMotion}
        onChange={(v) => set({ reduceMotion: v })}
      />
    </>
  )
}

export function ShortcutList() {
  return (
    <dl className="space-y-1.5 text-sm">
      {SHORTCUTS.map(([keys, action]) => (
        <div key={keys} className="flex items-center justify-between gap-3">
          <dt className="text-subdued">{action}</dt>
          <dd>
            <kbd className="rounded-md bg-white/10 px-2 py-0.5 font-sans text-xs font-semibold">{keys}</kbd>
          </dd>
        </div>
      ))}
    </dl>
  )
}
