import { lazy, Suspense, useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { useCoverColor } from './lib/color'
import { useTrack } from './store/tracks'
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router'
import { GuestBar } from './components/GuestBar'
import { setCurrentPath, setNavigator } from './lib/nav'
import { supabase } from './lib/supabase'
import { useAuth } from './store/auth'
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
import Search from './pages/Search'
import NotificationsPage from './pages/Notifications'
import { AccountPage, CopyrightPage, HelpPage, ProfilePage, RecentPage, SettingsPage, UpdatesPage } from './pages/Me'
import { currentDuration, currentTime, usePlayer } from './store/player'
import { VideoDock } from './components/Video'
import { FullscreenView } from './components/PlayerViews'
import { useUi } from './store/ui'
import { WelcomeNotice } from './components/WelcomeNotice'

// Loaded only when /admin is opened, so listeners never download it.
const AdminPage = lazy(() => import('./pages/Admin'))
const AuthPage = lazy(() => import('./pages/Auth'))
// Bảng xếp hạng and the synced music catalog (lib/music).
const DiscoverPage = lazy(() => import('./pages/Discover'))
const ChartPage = lazy(() => import('./pages/Discover').then((m) => ({ default: m.ChartPage })))
const MusicAlbumPage = lazy(() => import('./pages/Discover').then((m) => ({ default: m.MusicAlbumPage })))
const MusicArtistPage = lazy(() => import('./pages/Discover').then((m) => ({ default: m.MusicArtistPage })))
const MusicTrackPage = lazy(() => import('./pages/Discover').then((m) => ({ default: m.MusicTrackPage })))
const MusicBrowsePage = lazy(() => import('./pages/Discover').then((m) => ({ default: m.MusicBrowsePage })))
const lazyPage = (page: ReactNode) => <Suspense fallback={null}>{page}</Suspense>

/**
 * Apple Music songs in the queue point at their catalog album and artist ("mc-al-<id>", "mc-ar-<id>"):
 * those open on the catalog's own pages.
 */
function CatalogRedirect({ kind, page }: { kind: 'album' | 'artist'; page: ReactNode }) {
  const { id = '' } = useParams()
  const prefix = kind === 'album' ? 'mc-al-' : 'mc-ar-'
  return id.startsWith(prefix) ? <Navigate to={`/discover/${kind}/${id.slice(prefix.length)}`} replace /> : page
}

export default function App() {
  const mainRef = useRef<HTMLElement>(null)
  const { pathname } = useLocation()
  const showNowPlaying = useUi((s) => s.showNowPlaying)
  const hasTrack = usePlayer((s) => !!s.currentId)
  const mobile = useIsMobile()
  const navigate = useNavigate()
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  const guest = !!supabase && ready && !user

  useEffect(() => {
    setNavigator((to, options) => void navigate(to, options))
  }, [navigate])
  useEffect(() => setCurrentPath(pathname), [pathname])

  // Scroll back to the top on navigation, like a real page change.
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0)
    useUi.setState({ scrolled: false })
  }, [pathname])

  useKeyboardShortcuts()

  if (pathname === '/login' || pathname === '/signup') {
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
        Bỏ qua tới nội dung chính
      </a>
      <Aurora />
      {isElectron && <TitleBar />}
      <div className="flex min-h-0 flex-1 md:gap-3">
        <Sidebar />
        {/* The top bar floats over the page (outside the scrolling panel), so glass can show what scrolls under it. */}
        <div className="panel relative flex min-w-0 flex-1">
          <main
            id="main"
            tabIndex={-1}
            aria-label="Nội dung chính"
            ref={mainRef}
            onScroll={(e) => {
              const scrolled = e.currentTarget.scrollTop > 40
              if (scrolled !== useUi.getState().scrolled) useUi.setState({ scrolled })
            }}
            className="scroll-area relative min-w-0 flex-1 overflow-y-auto bg-surface outline-none md:glass md:rounded-[var(--radius-panel)]"
          >
            <div>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/search" element={<Search />} />
                <Route path="/discover" element={lazyPage(<DiscoverPage />)} />
                <Route path="/discover/chart/:id" element={lazyPage(<ChartPage />)} />
                <Route path="/discover/album/:id" element={lazyPage(<MusicAlbumPage />)} />
                <Route path="/discover/artist/:id" element={lazyPage(<MusicArtistPage />)} />
                <Route path="/discover/track/:id" element={lazyPage(<MusicTrackPage />)} />
                <Route path="/discover/browse/:kind" element={lazyPage(<MusicBrowsePage />)} />
                <Route path="/album/:id" element={<CatalogRedirect kind="album" page={<AlbumPage />} />} />
                <Route path="/artist/:id" element={<CatalogRedirect kind="artist" page={<ArtistPage />} />} />
                <Route path="/playlist/:id" element={<PlaylistPage />} />
                <Route path="/folder/:id" element={<FolderPage />} />
                <Route path="/blend/:id" element={<BlendPage />} />
                <Route path="/genre/:id" element={<GenrePage />} />
                <Route path="/collection/tracks" element={<Liked />} />
                <Route path="/local" element={<LocalFiles />} />
                <Route path="/queue" element={<Queue />} />
                <Route path="/library" element={<LibraryPage />} />
                <Route path="/user/me" element={<ProfilePage />} />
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
      <VideoDock />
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
