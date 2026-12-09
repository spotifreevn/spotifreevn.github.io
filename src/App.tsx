import { lazy, Suspense, useEffect, useRef, type CSSProperties } from 'react'
import { useCoverColor } from './lib/color'
import { useTrack } from './store/tracks'
import { Route, Routes, useLocation, useNavigate } from 'react-router'
import { GuestBar } from './components/GuestBar'
import { setCurrentPath, setNavigator } from './lib/nav'
import { countView } from './lib/visits'
import { supabase } from './lib/supabase'
import { takeAfterLogin, useAuth } from './store/auth'
import { FullPlayer, MiniPlayer, MobileNav } from './components/Mobile'
import { NowPlayingPanel } from './components/NowPlayingPanel'
import { TitleBar } from './components/TitleBar'
import { isElectron, useIsMobile } from './lib/platform'
import LibraryPage from './pages/LibraryPage'
import { EditPlaylistModal, Toast } from './components/Overlays'
import { ConfirmHost } from './components/ConfirmDialog'
import { PlayerBar } from './components/PlayerBar'
import { Sidebar } from './components/Sidebar'
import { SiteFooter } from './components/SiteFooter'
import { TopBar } from './components/TopBar'
import AlbumPage from './pages/Album'
import ArtistPage from './pages/Artist'
import GenrePage from './pages/Genre'
import Home from './pages/Home'
import FolderPage from './pages/Folder'
import BlendPage from './pages/Blend'
import Liked from './pages/Liked'
import LocalFiles from './pages/LocalFiles'
import NotFound from './pages/NotFound'
import PlaylistPage from './pages/Playlist'
import Queue from './pages/Queue'
import LyricsPage from './pages/Lyrics'
import TrackPage from './pages/Track'
import QuizPage from './pages/Quiz'
import { JamBar, JamPage } from './components/Jam'
import { SpotifyDock } from './components/Spotify'
import { SpAlbumPage, SpArtistPage, SpotifyBrowsePage, SpPlaylistPage, SpTrackPage, SpotifyOr } from './pages/SpotifyPages'
import { GiftHost, GiftPage } from './components/Gift'
import { resumeJam } from './lib/jam'
import { SharedPlaylistPage, UserPage } from './pages/Social'
import WrappedPage from './pages/Wrapped'
import Search from './pages/Search'
import NotificationsPage from './pages/Notifications'
import { AccountPage, CopyrightPage, HelpPage, ProfilePage, RecentPage, SettingsPage, UpdatesPage } from './pages/Me'
import { currentDuration, currentTime, usePlayer, useProgress } from './store/player'
import { artistNames } from './components/ArtistLinks'
import { FullscreenView } from './components/PlayerViews'
import { useUi } from './store/ui'
import { WelcomeNotice } from './components/WelcomeNotice'
import { t } from './lib/i18n'

// Loaded only when /admin is opened, so listeners never download it.
const AdminPage = lazy(() => import('./pages/Admin'))
const AuthPage = lazy(() => import('./pages/Auth'))

export default function App() {
  const mainRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const showNowPlaying = useUi((s) => s.showNowPlaying)
  const lyricsOpen = useUi((s) => s.lyricsOpen)
  const hasTrack = usePlayer((s) => !!s.currentId)
  const mobile = useIsMobile()
  const navigate = useNavigate()
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  const guest = !!supabase && ready && !user

  useEffect(() => {
    setNavigator((to, options) => void navigate(to, options))
  }, [navigate])
  useEffect(() => {
    setCurrentPath(pathname)
    countView(pathname)
  }, [pathname])

  // Back from Google's sign-in page: on to where the listener was, or back to the form if it failed.
  useEffect(() => {
    if (!ready) return
    const next = takeAfterLogin()
    const { oauthError, needSignup } = useAuth.getState()
    if (needSignup !== null) navigate('/signup', { replace: true, state: { from: next ?? '/' } })
    else if (oauthError) navigate('/login', { replace: true, state: { from: next ?? '/' } })
    else if (user && next && next !== pathname) navigate(next, { replace: true })
    // Only when the session is first known (or changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, user])

  // Scroll back to the top on navigation, like a real page change.
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0)
    useUi.setState({ scrolled: false })
  }, [pathname])

  // Lyrics are shown over the page, as on Spotify: the address stays the page you were on (the album,
  // the artist…). Going to another page puts them away; an old /lyrics link opens them over the home page.
  const keepLyrics = useRef(false)
  const pageScroll = useRef(0)
  useEffect(() => {
    if (pathname === '/lyrics') {
      keepLyrics.current = true
      useUi.setState({ lyricsOpen: true })
      navigate('/', { replace: true })
    } else if (keepLyrics.current) keepLyrics.current = false
    else {
      pageScroll.current = 0
      useUi.setState({ lyricsOpen: false })
    }
  }, [pathname, navigate])
  // Opening them starts at the top; closing them goes back to where the page was scrolled.
  useEffect(() => {
    const main = mainRef.current
    if (!main) return
    main.scrollTo(0, lyricsOpen ? 0 : pageScroll.current)
  }, [lyricsOpen])

  useKeyboardShortcuts()

  // A Jam this tab was in before a reload: back into it.
  useEffect(() => {
    if (ready && user) resumeJam()
  }, [ready, user])

  if (pathname === '/login' || pathname === '/signup' || pathname === '/reset-password') {
    return (
      <Suspense fallback={null}>
        <AuthPage />
      </Suspense>
    )
  }

  if (pathname.startsWith('/admin')) {
    return (
      <Suspense fallback={null}>
        <AdminPage />
      </Suspense>
    )
  }

  return (
    <div className="relative isolate flex h-full flex-col pt-[env(safe-area-inset-top)] md:gap-3 md:p-3">
      <a href="#main" className="skip-link">
        {t('Bỏ qua tới nội dung chính')}
      </a>
      <Aurora />
      <TabTitle />
      <GiftHost />
      {isElectron && <TitleBar />}
      <div className="flex min-h-0 flex-1 md:gap-3">
        <Sidebar />
        {/* The top bar floats over the page (outside the scrolling panel), so glass can show what scrolls under it. */}
        <div className="panel relative flex min-w-0 flex-1">
          <main
            id="main"
            tabIndex={-1}
            aria-label={t('Nội dung chính')}
            ref={mainRef}
            onScroll={(e) => {
              // Where the page is scrolled to (not the lyrics over it), to come back to when they close.
              if (!useUi.getState().lyricsOpen) pageScroll.current = e.currentTarget.scrollTop
              const scrolled = e.currentTarget.scrollTop > 40
              if (scrolled !== useUi.getState().scrolled) useUi.setState({ scrolled })
            }}
            className="scroll-area relative min-w-0 flex-1 overflow-y-auto bg-surface outline-none md:glass md:rounded-[var(--radius-panel)]"
          >
            {lyricsOpen && <LyricsPage />}
            <div hidden={lyricsOpen}>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/search" element={<Search />} />
                <Route path="/album/:id" element={<SpotifyOr kind="album" page={<AlbumPage />} />} />
                <Route path="/track/:id" element={<SpotifyOr kind="track" page={<TrackPage />} />} />
                <Route path="/quiz" element={<QuizPage />} />
                <Route path="/jam/:id" element={<JamPage />} />
                <Route path="/gift/:code" element={<GiftPage />} />
                <Route path="/artist/:id" element={<SpotifyOr kind="artist" page={<ArtistPage />} />} />
                <Route path="/kho-nhac" element={<SpotifyBrowsePage />} />
                <Route path="/sp/artist/:id" element={<SpArtistPage />} />
                <Route path="/sp/album/:id" element={<SpAlbumPage />} />
                <Route path="/sp/track/:id" element={<SpTrackPage />} />
                <Route path="/sp/playlist/:id" element={<SpPlaylistPage />} />
                <Route path="/playlist/:id" element={<PlaylistPage />} />
                <Route path="/folder/:id" element={<FolderPage />} />
                <Route path="/blend/:id" element={<BlendPage />} />
                <Route path="/genre/:id" element={<GenrePage />} />
                <Route path="/collection/tracks" element={<Liked />} />
                <Route path="/local" element={<LocalFiles />} />
                <Route path="/queue" element={<Queue />} />
                <Route path="/lyrics" element={null} />
                <Route path="/library" element={<LibraryPage />} />
                <Route path="/user/me" element={<ProfilePage />} />
                <Route path="/user/:id" element={<UserPage />} />
                <Route path="/shared/:id" element={<SharedPlaylistPage />} />
                <Route path="/wrapped" element={<WrappedPage />} />
                <Route path="/account" element={<AccountPage />} />
                <Route path="/recent" element={<RecentPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/help" element={<HelpPage />} />
                <Route path="/copyright" element={<CopyrightPage />} />
                <Route path="/updates" element={<UpdatesPage />} />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
              <SiteFooter />
            </div>
          </main>
          <TopBar />
          <JamBar />
          <SpotifyDock />
        </div>
        {!mobile && !guest && showNowPlaying && hasTrack && <NowPlayingPanel />}
      </div>
      {mobile ? (
        <>
          <div className="mobile-dock shrink-0">
            {guest ? <GuestBar /> : <MiniPlayer />}
            <MobileNav />
          </div>
          <FullPlayer />
        </>
      ) : guest ? (
        <GuestBar />
      ) : (
        <PlayerBar />
      )}
      <FullscreenView />
      <Toast />
      <ConfirmHost />
      <WelcomeNotice />
      <EditPlaylistModal />
    </div>
  )
}

/** Soft glows behind everything, tinted by the playing song's artwork. */
function Aurora() {
  const track = useTrack(usePlayer((s) => s.currentId))
  const color = useCoverColor(track?.cover)
  // The glass picks up the song's colour too (Kính lỏng): one colour, never the artwork itself.
  useEffect(() => {
    const root = document.documentElement
    if (track) root.style.setProperty('--ambient', color)
    else root.style.removeProperty('--ambient')
  }, [track, color])
  // Only a colour from the artwork, never the artwork itself (Kính lỏng included).
  return <div className="aurora" style={{ '--tint': track ? color : undefined } as CSSProperties} aria-hidden />
}

/** While a song plays the browser tab shows it ("Falling For U • VSTRA, Tyronee"), as on Spotify. */
function TabTitle() {
  const track = useTrack(usePlayer((s) => s.currentId))
  const playing = useProgress((s) => s.isPlaying)
  useEffect(() => {
    if (!track || !playing) return
    const before = document.title
    document.title = `${track.title} • ${artistNames(track)}`
    return () => {
      document.title = before
    }
  }, [track, playing])
  return null
}

function useKeyboardShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, [contenteditable]')) return
      const p = usePlayer.getState()
      if (e.code === 'Space') {
        e.preventDefault()
        p.toggle()
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowRight') {
        e.preventDefault()
        p.next()
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowLeft') {
        e.preventDefault()
        p.prev()
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowUp') {
        e.preventDefault()
        p.setVolume(Math.min(1, p.volume + 0.1))
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowDown') {
        e.preventDefault()
        p.setVolume(Math.max(0, p.volume - 0.1))
      } else if (e.shiftKey && e.key === 'ArrowRight') {
        p.seek(Math.min(currentDuration() || 0, currentTime() + 5))
      } else if (e.shiftKey && e.key === 'ArrowLeft') {
        p.seek(Math.max(0, currentTime() - 5))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
