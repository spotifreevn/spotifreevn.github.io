import { Fragment, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router'
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import '@fontsource/be-vietnam-pro/800.css'
import App from './App'
import { UpdateBanner } from './components/UpdateBanner'
import './index.css'
import './store/settings'
import { startLiquidGlass } from './lib/liquidGlass'
import { startScrollbars } from './lib/scrollbars'
import { t, useLang } from './lib/i18n'
import { startVietnameseFormMessages } from './lib/formMessages'
import { loadLocalTracks } from './lib/localFiles'
import { isElectron, isNativeApp } from './lib/platform'
import { loadRemoteCatalog } from './lib/remoteCatalog'
import { initPlayCounts } from './lib/plays'
import { initVisits } from './lib/visits'
import { initAuth } from './store/auth'
import { startGifts } from './lib/gifts'
import { initBlends } from './store/blends'
import { initAudio } from './store/player'
import { initSpotifyPlayback } from './lib/spotifyPlayback'
import { toast } from './store/ui'

// The admin's uploaded music (Supabase) and local files must be loaded before
// restoring the last played track and drawing the app.
const catalogReady = loadRemoteCatalog().catch(() => {})
Promise.all([loadLocalTracks(), catalogReady]).finally(initAudio)
// Back from "Đăng nhập Spotify", or signed in before: get Spotify's player ready for Spotify songs.
initSpotifyPlayback((msg) => toast(msg, undefined, 7000))
// Member sign-in and syncing their library.
initAuth()
// Songs other listeners gave you (Có gì mới).
startGifts()
// Giai điệu chung (blends) of signed-in members, once the music list is known.
catalogReady.finally(initBlends)
// Play counts for uploaded songs.
initPlayCounts()
initVisits()
// Giao diện Kính lỏng: lenses that bend what is behind them, light that follows the pointer.
startLiquidGlass()
// Scrollbars that light up while their panel scrolls.
startScrollbars()
// Form warnings ("Hãy điền vào ô này.") in Vietnamese whatever language the browser is set to.
startVietnameseFormMessages()

// Pages scroll inside their own panels; the window itself never should. Focusing a
// hidden field (file pickers…) can still push it, leaving the page shifted with a
// black strip, so put it back right away.
window.addEventListener('scroll', () => {
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
})
for (const el of [document.documentElement, document.body, document.getElementById('root')!]) {
  el.addEventListener('scroll', () => {
    if (el.scrollTop || el.scrollLeft) el.scrollTo(0, 0)
  })
}

// The Windows app loads from file://, where only hash URLs work.
const isFile = location.protocol === 'file:'
// Web builds may live in a sub-folder (GitHub Pages: /spotifree/).
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/'

// Offline support for the web / installed PWA (not needed inside the native apps).
if (import.meta.env.PROD && 'serviceWorker' in navigator && !isElectron && !isNativeApp) {
  window.addEventListener('load', () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}))
}

/** Choosing another language redraws the app in it; the music keeps playing (the player lives outside React). */
function InLanguage({ children }: { children: ReactNode }) {
  const lang = useLang((s) => s.lang)
  return <Fragment key={lang}>{children}</Fragment>
}

// Another site showing Spotifree inside a frame could lay invisible buttons over it and trick
// someone into clicking "Xóa" or "Đổi mật khẩu" (clickjacking). Don't draw the app there.
const framed = (() => {
  try {
    return window.top !== window.self
  } catch {
    return true
  }
})()

if (framed) {
  const root = document.getElementById('root')!
  root.innerHTML =
    '<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;background:#0c0a09;color:#fff;font:600 15px system-ui,sans-serif">' +
    '<a target="_blank" rel="noopener" style="color:#ffc35a"></a></div>'
  const link = root.querySelector('a')!
  link.href = location.href
  link.textContent = t('Mở Spotifree trong tab mới')
} else
  catalogReady.finally(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <InLanguage>
          <UpdateBanner />
        </InLanguage>
        {isFile ? (
          <HashRouter>
            <InLanguage>
              <App />
            </InLanguage>
          </HashRouter>
        ) : (
          <BrowserRouter basename={basename}>
            <InLanguage>
              <App />
            </InLanguage>
          </BrowserRouter>
        )}
      </StrictMode>,
    ),
  )
