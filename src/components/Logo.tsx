export function Logo({ withText = true }: { withText?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden>
        <circle cx="16" cy="16" r="16" fill="var(--color-accent)" />
        <g fill="#000">
          <rect x="8" y="12" width="3" height="8" rx="1.5" />
          <rect x="12.5" y="8" width="3" height="16" rx="1.5" />
          <rect x="17" y="10.5" width="3" height="11" rx="1.5" />
          <rect x="21.5" y="13" width="3" height="6" rx="1.5" />
        </g>
      </svg>
      {withText && <span className="text-xl font-bold tracking-tight">Spotifree</span>}
    </div>
  )
}
