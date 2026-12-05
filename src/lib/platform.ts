import { useSyncExternalStore } from 'react'

declare global {
  interface Window {
    /** Exposed by electron/preload.cjs in the Windows app. */
    spotifree?: { isElectron: boolean; platform: string }
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string }
  }
  interface Navigator {
    standalone?: boolean
  }
}

/** Running inside the Windows (Electron) app. */
export const isElectron = !!window.spotifree?.isElectron

/** Running inside the native iOS app (Capacitor). */
export const isNativeApp = !!window.Capacitor?.isNativePlatform?.()

/** iPhone / iPad (including iPadOS, which reports itself as a Mac). */
export const isIOS =
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

/** Installed PWA (home screen / desktop install). */
export const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true

/** iOS does not let web pages change audio volume. */
export const canSetVolume = !isIOS

const mobileQuery = matchMedia('(max-width: 767px)')

/** True on phone-sized screens; switches the app to the mobile layout. */
export function useIsMobile() {
  return useSyncExternalStore(
    (cb) => {
      mobileQuery.addEventListener('change', cb)
      return () => mobileQuery.removeEventListener('change', cb)
    },
    () => mobileQuery.matches,
  )
}
