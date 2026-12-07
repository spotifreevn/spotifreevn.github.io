import { StrictMode } from 'react'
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
import { loadLocalTracks } from './lib/localFiles'
import { isElectron, isNativeApp } from './lib/platform'
import { loadRemoteCatalog } from './lib/remoteCatalog'
import { restoreAppleMusic } from './lib/applemusic'
import { probeYouTube } from './lib/youtubeMatch'
import { initPlayCounts } from './lib/plays'
import { initAuth } from './store/auth'
import { initBlends } from './store/blends'
import { initAudio } from './store/player'

// The admin's uploaded music (Supabase) and local files must be loaded before
// restoring the last played track and drawing the app.
const catalogReady = loadRemoteCatalog().catch(() => {})
Promise.all([loadLocalTracks(), catalogReady]).finally(initAudio)
// Apple Music: a listener who connected before gets MusicKit back without signing in again.
restoreAppleMusic()
void probeYouTube()
// Member sign-in and syncing their library.
initAuth()
// Giai điệu chung (blends) of signed-in members, once the music list is known.
catalogReady.finally(initBlends)
// Play counts for uploaded songs.
initPlayCounts()
// Giao diện Kính lỏng: lenses that bend what is behind them, light that follows the pointer.
startLiquidGlass()
// Scrollbars that light up while their panel scrolls.
startScrollbars()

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

catalogReady.finally(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <UpdateBanner />
      {isFile ? (
        <HashRouter>
          <App />
        </HashRouter>
      ) : (
        <BrowserRouter basename={basename}>
          <App />
        </BrowserRouter>
      )}
    </StrictMode>,
  ),
)
