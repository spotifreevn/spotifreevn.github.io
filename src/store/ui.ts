import { useEffect } from 'react'
import { create } from 'zustand'

interface UiState {
  scrolled: boolean
  headerColor: string | null
  showNowPlaying: boolean
  toast: { id: number; msg: string; action?: ToastAction; duration: number } | null
  editingPlaylistId: string | null
  /** Full-screen player on phones. */
  fullPlayerOpen: boolean
  /** Full-screen "now playing" view on computers (button next to the volume). */
  fullscreen: boolean
  /** Lyrics shown over the page (like Spotify): the address stays the page you were on. */
  lyricsOpen: boolean
}

export const useUi = create<UiState>()(() => ({
  scrolled: false,
  headerColor: null,
  showNowPlaying: true,
  toast: null,
  editingPlaylistId: null,
  fullPlayerOpen: false,
  fullscreen: false,
  lyricsOpen: false,
}))

export interface ToastAction {
  label: string
  run: () => void
}

/** Short message at the bottom; with an action (e.g. "Hoàn tác") it stays longer, or for `ms` when given. */
export function toast(msg: string, action?: ToastAction, ms?: number) {
  const id = Date.now() + Math.random()
  const duration = ms ?? (action ? 6000 : 2600)
  useUi.setState({ toast: { id, msg, action, duration } })
  setTimeout(() => {
    if (useUi.getState().toast?.id === id) useUi.setState({ toast: null })
  }, duration)
}

/** Lets a page tint the sticky top bar with its own color. */
export function useHeaderColor(color: string | null) {
  useEffect(() => {
    useUi.setState({ headerColor: color })
    return () => useUi.setState({ headerColor: null })
  }, [color])
}
