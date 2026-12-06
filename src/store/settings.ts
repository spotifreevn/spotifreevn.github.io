import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type TextSize = 'small' | 'normal' | 'large' | 'xlarge'

interface Settings {
  /** Scales the whole interface (Cài đặt hiển thị → Cỡ chữ). */
  textSize: TextSize
  /** Brighter secondary text and stronger outlines. */
  highContrast: boolean
  /** Turn off animations (also follows the system "reduce motion" setting). */
  reduceMotion: boolean
  /** Chế độ nghe riêng tư: nothing played is added to "Gần đây" or counted as this listener. */
  privateSession: boolean
  /** Tự động phát: when a list ends (repeat off), keep going with similar songs. */
  autoplay: boolean
  /** Chuyển bài mượt (crossfade): seconds the end of a song overlaps the next one; 0 = off. */
  crossfade: number
  set: (patch: Partial<Omit<Settings, 'set'>>) => void
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      textSize: 'normal',
      highContrast: false,
      reduceMotion: false,
      privateSession: false,
      autoplay: true,
      crossfade: 5,
      set: (patch) => set(patch),
    }),
    { name: 'spotifree-settings', partialize: ({ set: _set, ...rest }) => rest },
  ),
)

/** Mirror the settings on <html>, where the CSS in index.css picks them up. */
function apply(s: Settings) {
  const root = document.documentElement
  if (s.textSize === 'normal') delete root.dataset.textSize
  else root.dataset.textSize = s.textSize
  if (s.highContrast) root.dataset.contrast = 'high'
  else delete root.dataset.contrast
  if (s.reduceMotion) root.dataset.motion = 'reduce'
  else delete root.dataset.motion
}
apply(useSettings.getState())
useSettings.subscribe(apply)
