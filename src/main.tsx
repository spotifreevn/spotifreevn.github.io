import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router'
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import '@fontsource/be-vietnam-pro/800.css'
import App from './App'
import './index.css'
import { loadLocalTracks } from './lib/localFiles'
import { isElectron, isNativeApp } from './lib/platform'
import { handleRedirect, initSpotify, useSpotify } from './lib/spotify'
import { initAudio, usePlayer } from './store/player'
import { toast } from './store/ui'

// Local files must be loaded before restoring the last played track.
loadLocalTracks().finally(initAudio)

// Spotify: finish signing in if Spotify just sent the listener back here, then connect the player.
handleRedirect().then(async (returned) => {
  await initSpotify(usePlayer.getState().volume)
  const s = useSpotify.getState()
  if (s.status === 'error') useSpotify.setState({ dialogOpen: true })
  else if (returned && s.user) toast(`Đã kết nối Spotify: ${s.user.name}`)
})

// The Windows app loads from file://, where only hash URLs work.
const isFile = location.protocol === 'file:'
// Web builds may live in a sub-folder (GitHub Pages: /spotifree/).
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/'

// Offline support for the web / installed PWA (not needed inside the native apps).
if (import.meta.env.PROD && 'serviceWorker' in navigator && !isElectron && !isNativeApp) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {}),
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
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
)
