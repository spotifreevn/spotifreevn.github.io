/** The Spotify icon, marking Vietnamese songs, which open in Spotify. */
export function SpotifyIcon({ size = 16, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden>
      <circle cx="12" cy="12" r="12" fill="#1ed760" />
      <path
        d="M6.5 9.3c3.7-1.1 8-.8 11.2 1.1M7 12.5c3-.9 6.6-.6 9.3 1M7.6 15.5c2.4-.7 5.1-.5 7.3.8"
        stroke="#000"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}

