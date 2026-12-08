import { RefreshCw, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isElectron, isNativeApp } from '../lib/platform'
import { t } from '../lib/i18n'

/**
 * Spotifree is one page that keeps running the code it opened with, so a tab left
 * open (Studio especially) misses every update until it's reloaded. This checks
 * now and then whether a newer version is online and offers to reload. It never
 * reloads by itself: a half-filled Studio form or the music would be lost.
 */

/** The script this page started with, e.g. /assets/index-Byso1a0g.js. */
const running = () => document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.src
const CHECK_EVERY = 5 * 60_000

async function newerOnline(current: string) {
  // no-store and a fresh address: past the browser cache and any service worker, old or new (see sw.js).
  const res = await fetch(`${import.meta.env.BASE_URL}index.html?check=${Date.now()}`, { cache: 'no-store' })
  if (!res.ok) return false
  const src = (await res.text()).match(/src="([^"]*\/assets\/index-[^"]+\.js)"/)?.[1]
  return !!src && new URL(src, location.href).href !== current
}

export function UpdateBanner() {
  const [ready, setReady] = useState(false)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    const current = running()
    if (!import.meta.env.PROD || isElectron || isNativeApp || !current) return
    let found = false
    const check = () => {
      if (found || document.visibilityState !== 'visible' || !navigator.onLine) return
      newerOnline(current)
        .then((yes) => {
          if (yes && !found) {
            found = true
            setReady(true)
          }
        })
        .catch(() => {})
    }
    const timer = setInterval(check, CHECK_EVERY)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
    }
  }, [])

  // A part of the app loaded later (Studio, sign-in) was replaced by a newer build: reload once to get it.
  useEffect(() => {
    const onChunkError = (e: Event) => {
      const last = Number(sessionStorage.getItem('spotifree-chunk-reload') ?? 0)
      if (Date.now() - last < 60_000) return
      sessionStorage.setItem('spotifree-chunk-reload', String(Date.now()))
      e.preventDefault()
      location.reload()
    }
    window.addEventListener('vite:preloadError', onChunkError)
    return () => window.removeEventListener('vite:preloadError', onChunkError)
  }, [])

  if (!ready || hidden) return null
  return (
    <div
      role="status"
      className="fade-up fixed bottom-[calc(env(safe-area-inset-bottom)+6.5rem)] left-1/2 z-[60] flex w-[min(92vw,440px)] -translate-x-1/2 items-center gap-3 rounded-2xl bg-popover/95 p-2.5 pl-4 shadow-2xl ring-1 ring-white/10 backdrop-blur md:bottom-28"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
        <RefreshCw size={17} />
      </span>
      <span className="min-w-0 flex-1 text-sm leading-snug">
        <b className="block">{t('Spotifree vừa có bản mới')}</b>
        <span className="text-subdued">{t('Tải lại trang để dùng ngay.')}</span>
      </span>
      <button
        type="button"
        onClick={() => location.reload()}
        className="bg-brand shrink-0 rounded-full px-4 py-2 text-sm font-bold text-on-accent transition hover:brightness-110"
      >
        {t('Tải lại')}
      </button>
      <button
        type="button"
        aria-label={t('Để sau')}
        title={t('Để sau')}
        onClick={() => setHidden(true)}
        className="shrink-0 rounded-full p-1.5 text-subdued transition hover:bg-white/10 hover:text-white"
      >
        <X size={16} />
      </button>
    </div>
  )
}
