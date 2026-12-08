import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type TextSize = 'small' | 'normal' | 'large' | 'xlarge'
/** Giao diện: "liquid" (Kính lỏng: see-through glass) or "classic" (solid lacquer panels). */
export type Theme = 'liquid' | 'classic'

/** Crossfade lengths offered (seconds), and the default. */
export const CROSSFADE_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12]
export const CROSSFADE_DEFAULT = 5

interface Settings {
  theme: Theme
  /** Scales the whole interface (Cài đặt hiển thị → Cỡ chữ). */
  textSize: TextSize
  /** Brighter secondary text and stronger outlines. */
  highContrast: boolean
  /** Turn off animations (also follows the system "reduce motion" setting). */
  reduceMotion: boolean
  /** Giảm độ trong suốt: solid panels instead of see-through glass. */
  reduceTransparency: boolean
  /** Chế độ nghe riêng tư: nothing played is added to "Gần đây" or counted as this listener. */
  privateSession: boolean
  /** Tự động phát: when a list ends (repeat off), keep going with similar songs. */
  autoplay: boolean
  /** Chuyển tiếp bài hát (crossfade): the end of a song overlaps the next one. */
  crossfadeOn: boolean
  /** Crossfade length in seconds (1–12), kept while it's switched off. */
  crossfade: number
  /** Phát liền mạch: without crossfade, the next song starts with no silence in between. */
  gapless: boolean
  /** Hòa trộn thông minh: Tự động phát picks songs that blend (key, tempo, taste) and crossfades follow the music. */
  smartMix: boolean
  /** Cân bằng âm lượng: loud songs are turned down to match the others (songs analysed for loudness). */
  normalize: boolean
  /** "Cho phép nội dung nhạy cảm": off skips songs marked E. */
  explicit: boolean
  /** "Bộ chỉnh âm" (equalizer) on. */
  eqOn: boolean
  /** Its six bands in dB (lib/eq EQ_BANDS), and the preset they came from ('custom' once moved by hand). */
  eqGains: number[]
  eqPreset: string
  set: (patch: Partial<Omit<Settings, 'set'>>) => void
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      theme: 'liquid',
      textSize: 'normal',
      highContrast: false,
      reduceMotion: false,
      reduceTransparency: false,
      privateSession: false,
      autoplay: true,
      crossfadeOn: true,
      crossfade: CROSSFADE_DEFAULT,
      gapless: true,
      smartMix: true,
      normalize: true,
      explicit: true,
      eqOn: false,
      eqGains: [0, 0, 0, 0, 0, 0],
      eqPreset: 'flat',
      set: (patch) => set(patch),
    }),
    {
      name: 'spotifree-settings',
      partialize: ({ set: _set, ...rest }) => rest,
      version: 1,
      // v0 kept a single number for crossfade, 0 meaning off.
      migrate: (old, version) => {
        const s = old as Record<string, unknown>
        if (version < 1 && typeof s.crossfade === 'number')
          return { ...s, crossfadeOn: s.crossfade > 0, crossfade: s.crossfade || CROSSFADE_DEFAULT }
        return s
      },
    },
  ),
)

/** Mirror the settings on <html>, where the CSS in index.css picks them up. */
function apply(s: Settings) {
  const root = document.documentElement
  root.dataset.theme = s.theme
  if (s.textSize === 'normal') delete root.dataset.textSize
  else root.dataset.textSize = s.textSize
  if (s.highContrast) root.dataset.contrast = 'high'
  else delete root.dataset.contrast
  if (s.reduceMotion) root.dataset.motion = 'reduce'
  else delete root.dataset.motion
  // Only the app's own switch, not the system's "reduce transparency": Windows reports it whenever
  // Hiệu ứng trong suốt is off (often for speed, not eyesight), which would turn the glass solid unasked.
  if (s.reduceTransparency) root.dataset.transparency = 'reduce'
  else delete root.dataset.transparency
}
apply(useSettings.getState())
useSettings.subscribe(apply)
