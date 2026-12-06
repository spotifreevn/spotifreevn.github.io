import { useId } from 'react'

/**
 * Spotifree mark: an "S" drawn as one flowing sound wave, dark on an amber →
 * vermilion tile (the "Hổ phách & Son" identity). The wordmark is lowercase,
 * with "free" in the brand gradient.
 */
export function LogoMark({ className = 'h-9 w-9' }: { className?: string }) {
  const id = useId()
  return (
    <svg viewBox="0 0 32 32" className={`shrink-0 drop-shadow-[0_6px_16px_rgba(255,120,60,0.35)] ${className}`} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0.05" stopColor="#ffc35a" />
          <stop offset="0.95" stopColor="#ff5f3a" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="10" fill={`url(#${id})`} />
      <path
        d="M21.2 10.8A5.2 5.2 0 1 0 16 16a5.2 5.2 0 1 1-5.2 5.2"
        fill="none"
        stroke="var(--color-on-accent)"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Logo({ withText = true }: { withText?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      {withText && (
        <span className="text-[22px] leading-none font-extrabold tracking-[-0.045em]">
          spoti<span className="text-brand">free</span>
        </span>
      )}
    </div>
  )
}
