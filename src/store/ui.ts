import { useEffect } from 'react'
import { create } from 'zustand'

interface UiState {
  scrolled: boolean
  headerColor: string | null
  showNowPlaying: boolean
  toast: { id: number; msg: string } | null
  editingPlaylistId: string | null
  /** Full-screen player on phones. */
  fullPlayerOpen: boolean
  /** Full-screen "now playing" view on computers (button next to the volume). */
  fullscreen: boolean
  /** Lyrics: the music video's captions, when the channel uploaded them. */
  lyrics: boolean
}

export const useUi = create<UiState>()(() => ({
  scrolled: false,
  headerColor: null,
  showNowPlaying: true,
  toast: null,
  editingPlaylistId: null,
  fullPlayerOpen: false,
  fullscreen: false,
  lyrics: true,
}))

export function toast(msg: string) {
  const id = Date.now() + Math.random()
  useUi.setState({ toast: { id, msg } })
  setTimeout(() => {
    if (useUi.getState().toast?.id === id) useUi.setState({ toast: null })
  }, 2600)
}

/** Lets a page tint the sticky top bar with its own color. */
export function useHeaderColor(color: string | null) {
  useEffect(() => {
    useUi.setState({ headerColor: color })
    return () => useUi.setState({ headerColor: null })
  }, [color])
}
