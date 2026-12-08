import { AlertTriangle, RotateCcw } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { t } from '../lib/i18n'

export interface ConfirmOptions {
  title: string
  message: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  /** Red button and warning badge (deleting, leaving). */
  danger?: boolean
  /** Artwork of what's being deleted; a warning icon otherwise. */
  cover?: ReactNode
  /** Small facts under the message, e.g. "12 bài hát". */
  details?: string[]
  /** Reassurance shown at the bottom, e.g. that it can be undone. */
  note?: string
}

type Request = ConfirmOptions & { resolve: (ok: boolean) => void }

const useConfirm = create<{ req: Request | null }>(() => ({ req: null }))

/** Asks in the app's own dialog (not the browser's) and resolves true when confirmed. */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    useConfirm.getState().req?.resolve(false)
    useConfirm.setState({ req: { ...options, resolve } })
  })
}

/** Renders the dialog when one is asked for. Put once near the root of each layout. */
export function ConfirmHost() {
  const req = useConfirm((s) => s.req)
  const cancelRef = useRef<HTMLButtonElement>(null)

  const answer = (ok: boolean) => {
    req?.resolve(ok)
    useConfirm.setState({ req: null })
  }

  useEffect(() => {
    if (!req) return
    const before = document.activeElement as HTMLElement | null
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        answer(false)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      before?.focus?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [req])

  if (!req) return null
  const danger = req.danger ?? true

  return createPortal(
    <div
      className="backdrop-in fixed inset-0 z-[70] flex items-end justify-center bg-black/65 p-3 backdrop-blur-md sm:items-center"
      onMouseDown={() => answer(false)}
    >
      <div
        role="alertdialog"
        aria-modal
        aria-labelledby="confirm-title"
        aria-describedby="confirm-message"
        onMouseDown={(e) => e.stopPropagation()}
        className="dialog-in relative w-full max-w-[420px] overflow-hidden rounded-[28px] bg-[linear-gradient(180deg,#23222e,#17161f)] p-6 shadow-[0_40px_120px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/10 sm:p-7"
      >
        {/* Soft glow behind the artwork */}
        <div
          aria-hidden
          className={`pointer-events-none absolute -top-24 left-1/2 h-48 w-72 -translate-x-1/2 rounded-full blur-3xl ${
            danger ? 'bg-red-500/20' : 'bg-accent/20'
          }`}
        />
        <div className="relative flex flex-col items-center text-center">
          <div className="relative">
            {req.cover ? (
              <div className="h-24 w-24 overflow-hidden rounded-2xl shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] ring-1 ring-white/10">
                {req.cover}
              </div>
            ) : (
              <div
                className={`flex h-16 w-16 items-center justify-center rounded-2xl ${danger ? 'bg-red-500/15 text-red-300' : 'bg-accent/15 text-accent'}`}
              >
                <AlertTriangle size={28} />
              </div>
            )}
            {req.cover && danger && (
              <span className="absolute -right-2 -bottom-2 flex h-8 w-8 items-center justify-center rounded-full bg-[#e5484d] text-white shadow-lg ring-4 ring-[#1d1c27]">
                <AlertTriangle size={15} />
              </span>
            )}
          </div>

          <h2 id="confirm-title" className="mt-5 text-[22px] leading-tight font-extrabold tracking-[-0.01em]">
            {req.title}
          </h2>
          <div id="confirm-message" className="mt-2 text-[15px] leading-relaxed text-white/75">
            {req.message}
          </div>
          {!!req.details?.length && (
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {req.details.map((d) => (
                <span key={d} className="rounded-full bg-white/[0.07] px-3 py-1 text-xs font-semibold text-white/80">
                  {d}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="relative mt-6 grid grid-cols-2 gap-2.5">
          <button
            ref={cancelRef}
            onClick={() => answer(false)}
            className="h-12 rounded-2xl bg-white/[0.08] font-bold text-white ring-1 ring-white/10 transition outline-none hover:bg-white/[0.13] focus-visible:ring-2 focus-visible:ring-white/60"
          >
            {req.cancelLabel ?? t('Giữ lại')}
          </button>
          <button
            onClick={() => answer(true)}
            className={`h-12 rounded-2xl font-bold transition outline-none hover:brightness-110 focus-visible:ring-2 focus-visible:ring-white/70 active:scale-[0.98] ${
              danger
                ? 'bg-[linear-gradient(135deg,#ff5f6d,#e5484d)] text-white shadow-[0_10px_30px_-8px_rgba(229,72,77,0.7)]'
                : 'bg-brand text-on-accent'
            }`}
          >
            {req.confirmLabel ?? t('Xóa')}
          </button>
        </div>
        {req.note && (
          <p className="relative mt-4 flex items-center justify-center gap-1.5 text-xs text-subdued">
            <RotateCcw size={13} /> {req.note}
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}
