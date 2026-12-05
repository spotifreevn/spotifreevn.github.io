import { ExternalLink } from 'lucide-react'
import type { Track } from '../types'

/** Search for a song on Spotify (app or web). Spotify Free plays full songs, with ads. */
const spotifySearchUrl = (t: Pick<Track, 'title' | 'artistName'>) =>
  `https://open.spotify.com/search/${encodeURIComponent(`${t.title} ${t.artistName}`)}`

/** The Spotify icon, marking the link that opens a song on Spotify. */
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

/** Where to hear the full song: links out to Spotify and Apple Music. */
export function ListenFull({ track, className = '' }: { track: Track; className?: string }) {
  const link = 'inline-flex items-center gap-1.5 font-semibold text-subdued hover:text-white'
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${className}`}>
      <a href={spotifySearchUrl(track)} target="_blank" rel="noreferrer" className={link}>
        <SpotifyIcon size={14} /> Mở trong Spotify
      </a>
      {track.appleUrl && (
        <a href={track.appleUrl} target="_blank" rel="noreferrer" className={link}>
          <ExternalLink size={14} /> Apple Music
        </a>
      )}
    </div>
  )
}
