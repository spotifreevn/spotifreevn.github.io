/** Spotifree mark: sound bars in a rounded tile with the brand gradient. */
export function Logo({ withText = true }: { withText?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-9 w-9 shrink-0 drop-shadow-[0_4px_14px_rgba(46,230,168,0.45)]" aria-hidden>
        <defs>
          <linearGradient id="sf-logo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2ee6a8" />
            <stop offset="1" stopColor="#22c3ee" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="10" fill="url(#sf-logo)" />
        <g fill="#05140f">
          <rect x="7.5" y="13" width="3" height="6" rx="1.5" />
          <rect x="12" y="9" width="3" height="14" rx="1.5" />
          <rect x="16.5" y="6.5" width="3" height="19" rx="1.5" />
          <rect x="21" y="11" width="3" height="10" rx="1.5" />
        </g>
      </svg>
      {withText && (
        <span className="text-[21px] leading-none font-extrabold tracking-[-0.03em]">
          Spoti<span className="text-brand">free</span>
        </span>
      )}
    </div>
  )
}
