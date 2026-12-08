import { ArrowLeft, Check, ChevronRight } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useIsMobile } from '../lib/platform'
import { t } from '../lib/i18n'

export type MenuItem =
  | {
      label: string
      icon?: ReactNode
      onSelect: () => void
      /** Shown on the right, e.g. a keyboard hint. */
      hint?: string
      checked?: boolean
      danger?: boolean
      disabled?: boolean
    }
  | { label: string; icon?: ReactNode; submenu: MenuItem[] }
  | 'divider'

/**
 * Right-click / "…" menu in Spotify's style: a popup at the pointer on
 * computers (submenus open to the side), a bottom sheet on phones (submenus
 * replace the list, with a back button).
 */
export function ContextMenu({
  x,
  y,
  items,
  title,
  onClose,
}: {
  x: number
  y: number
  items: MenuItem[]
  title?: string
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const mobile = useIsMobile()
  const [pos, setPos] = useState({ left: x, top: y })
  /** Phones: the submenu being shown instead of the main list. */
  const [sheet, setSheet] = useState<{ label: string; items: MenuItem[] } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || mobile) return
    const { width, height } = el.getBoundingClientRect()
    setPos({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8)),
    })
  }, [x, y, mobile])

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('[data-context-menu]')) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onScroll = (e: Event) => {
      if (!mobile && !(e.target as HTMLElement).closest?.('[data-context-menu]')) onClose()
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onClose)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose, mobile])

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus()
  }, [sheet])

  const list = sheet?.items ?? items

  return createPortal(
    <>
      {mobile && <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />}
      <div
        ref={ref}
        data-context-menu
        role="menu"
        aria-label={title ?? t('Tùy chọn')}
        style={mobile ? undefined : pos}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => moveFocus(e, ref.current)}
        className={
          mobile
            ? 'fixed inset-x-0 bottom-0 z-50 max-h-[calc(80dvh/var(--zoom))] overflow-y-auto rounded-t-3xl bg-popover p-2 pb-[calc(env(safe-area-inset-bottom)+8px)] shadow-2xl'
            : 'fixed z-50 w-[300px] rounded-2xl bg-popover/95 p-1.5 text-[14px] shadow-[0_24px_60px_-10px_rgba(0,0,0,0.85)] ring-1 ring-white/10 backdrop-blur-xl'
        }
      >
        {mobile && (title || sheet) && (
          <div className="flex items-center gap-2 px-3 pt-2 pb-3 font-bold">
            {sheet && (
              <button aria-label={t('Quay lại')} onClick={() => setSheet(null)} className="-ml-1 rounded-full p-1.5 hover:bg-white/10">
                <ArrowLeft size={20} />
              </button>
            )}
            <span className="truncate">{sheet?.label ?? title}</span>
          </div>
        )}
        <Items items={list} mobile={mobile} onClose={onClose} openSheet={(label, items) => setSheet({ label, items })} />
      </div>
    </>,
    document.body,
  )
}

function Items({
  items,
  mobile,
  onClose,
  openSheet,
}: {
  items: MenuItem[]
  mobile: boolean
  onClose: () => void
  openSheet: (label: string, items: MenuItem[]) => void
}) {
  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      {items.map((item, i) => {
        if (item === 'divider') return <div key={i} className="mx-2 my-1.5 h-px bg-white/10" />
        const base = `flex w-full items-center gap-3 rounded-xl px-3 text-left outline-none transition focus-visible:bg-white/10 ${
          mobile ? 'py-3.5 text-[15px]' : 'py-2.5'
        }`
        if ('submenu' in item) {
          return (
            <div key={i} className="relative" onMouseEnter={() => !mobile && setOpen(i)} onMouseLeave={() => !mobile && setOpen(null)}>
              <button
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={open === i}
                onClick={() => (mobile ? openSheet(item.label, item.submenu) : setOpen(open === i ? null : i))}
                onKeyDown={(e) => e.key === 'ArrowRight' && setOpen(i)}
                className={`${base} ${open === i ? 'bg-white/10' : 'hover:bg-white/10'}`}
              >
                <Icon>{item.icon}</Icon>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <ChevronRight size={16} className="text-subdued" />
              </button>
              {open === i && !mobile && <SideMenu items={item.submenu} onClose={onClose} />}
            </div>
          )
        }
        return (
          <button
            key={i}
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              item.onSelect()
              onClose()
            }}
            className={`${base} enabled:hover:bg-white/10 disabled:opacity-40 ${item.danger ? 'text-red-300' : ''}`}
          >
            <Icon>{item.icon}</Icon>
            <span className={`min-w-0 flex-1 truncate ${item.checked ? 'text-accent' : ''}`}>{item.label}</span>
            {item.checked && <Check size={16} className="text-accent" />}
            {item.hint && <span className="text-xs text-subdued">{item.hint}</span>}
          </button>
        )
      })}
    </>
  )
}

/** A submenu next to its row, flipped to the left near the screen edge. */
function SideMenu({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [style, setStyle] = useState<CSSProperties>({ left: '100%', top: -6 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const next: CSSProperties = { top: -6 }
    if (r.right > window.innerWidth - 8) next.right = '100%'
    else next.left = '100%'
    if (r.bottom > window.innerHeight - 8) next.top = Math.min(-6, window.innerHeight - 8 - r.bottom)
    setStyle(next)
  }, [])
  return (
    <div
      ref={ref}
      role="menu"
      style={style}
      className="scroll-area absolute z-10 max-h-[calc(60dvh/var(--zoom))] w-[260px] overflow-y-auto rounded-2xl bg-popover p-1.5 shadow-[0_24px_60px_-10px_rgba(0,0,0,0.85)] ring-1 ring-white/10"
    >
      <Items items={items} mobile={false} onClose={onClose} openSheet={() => {}} />
    </div>
  )
}

function Icon({ children }: { children?: ReactNode }) {
  return <span className="flex w-5 shrink-0 justify-center text-subdued">{children}</span>
}

/** Arrow keys move between rows, like a native menu. */
function moveFocus(e: { key: string; preventDefault: () => void }, root: HTMLElement | null) {
  if (!root || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
  e.preventDefault()
  const rows = [...root.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')]
  const i = rows.indexOf(document.activeElement as HTMLElement)
  const next = e.key === 'ArrowDown' ? (i + 1) % rows.length : (i - 1 + rows.length) % rows.length
  rows[next]?.focus()
}
