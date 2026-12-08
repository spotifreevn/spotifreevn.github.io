import { Pause, Play } from 'lucide-react'
import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { genreById, tracksByArtist } from '../data/catalog'
import { useCoverColor } from '../lib/color'
import { t } from '../lib/i18n'
import { useContextState, usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import type { Artist, PlayContext } from '../types'
import { Cover } from './Cover'

/** How long each artist stays in the spotlight before the next one. */
const TURN_MS = 9000

const motionOff = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * "Sân khấu": the home page's spotlight. A few artists take turns on stage: their photo in an
 * arch, a record sliding out from behind it while they play, their name drifting huge behind
 * everything, and their best songs one click away. The little faces choose who is on stage;
 * the ring round the current one shows when the next comes on. Hovering, keyboard focus or
 * playing the artist holds the stage still.
 */
export function ArtistStage({ artists, index, onIndex }: { artists: Artist[]; index: number; onIndex: (i: number) => void }) {
  const artist = artists[index] ?? artists[0]
  const ctx: PlayContext = { type: 'artist', id: artist.id, name: artist.name }
  const { playing, active } = useContextState('artist', artist.id)
  const playContext = usePlayer((s) => s.playContext)
  const playContextOrToggle = usePlayer((s) => s.playContextOrToggle)
  const color = useCoverColor(artist.cover)
  const reduce = useSettings((s) => s.reduceMotion) || motionOff()
  const [held, setHeld] = useState(false)

  const all = tracksByArtist(artist.id)
  const ids = all.map((tk) => tk.id)
  const best = [...all].sort((a, b) => (b.plays ?? 0) - (a.plays ?? 0)).slice(0, 3)
  const genre = genreById[artist.genre]?.name
  const auto = artists.length > 1 && !reduce
  const still = held || active

  const go = (i: number) => onIndex((i + artists.length) % artists.length)

  return (
    <section
      aria-roledescription={t('Sân khấu nghệ sĩ')}
      aria-label={t('Nghệ sĩ nổi bật')}
      className="stage @container lg-wash-card grain relative isolate overflow-hidden rounded-[28px] ring-1 ring-white/[0.07]"
      data-still={still || undefined}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHeld(false)}
      style={{
        background: `radial-gradient(120% 140% at 85% 20%, color-mix(in srgb, ${color} 70%, var(--color-canvas)), var(--color-canvas) 70%)`,
        ['--wash' as string]: color,
        ['--stage' as string]: color,
      }}
    >
      <div className="stage-light" aria-hidden />
      {/* The name, huge and outlined, drifting behind everything. */}
      <div
        className="stage-marquee pointer-events-none absolute inset-x-0 top-1/2 -z-10 -translate-y-1/2"
        aria-hidden
        key={`m-${artist.id}`}
      >
        <div className="stage-marquee-track">
          {[0, 1].map((half) => (
            <span key={half} className="stage-marquee-text">
              {Array.from({ length: 4 }, () => artist.name).join('  ·  ')}
              {'  ·  '}
            </span>
          ))}
        </div>
      </div>

      <div className="stage-grid">
        {/* ---- who is on: one face per artist, the ring counting down to the next ---- */}
        {artists.length > 1 && (
          <div className="stage-faces flex gap-2.5" role="tablist" aria-label={t('Chọn nghệ sĩ')}>
            {artists.map((a, i) => (
              <button
                key={a.id}
                role="tab"
                aria-selected={i === index}
                aria-label={a.name}
                title={a.name}
                onClick={() => go(i)}
                className={`relative h-9 w-9 shrink-0 rounded-full transition ${i === index ? 'scale-110' : 'opacity-55 hover:opacity-100'}`}
              >
                <Cover spec={a.cover} round className="h-full w-full" />
                {i === index && auto && (
                  <svg viewBox="0 0 40 40" className="absolute -inset-[3px] h-[calc(100%+6px)] w-[calc(100%+6px)] -rotate-90" aria-hidden>
                    <circle cx="20" cy="20" r="18.5" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="2" />
                    <circle
                      key={artist.id}
                      cx="20"
                      cy="20"
                      r="18.5"
                      fill="none"
                      stroke="var(--color-accent)"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      pathLength={100}
                      className="stage-ring"
                      style={{ animationDuration: `${TURN_MS}ms` } as CSSProperties}
                      onAnimationEnd={() => go(index + 1)}
                    />
                  </svg>
                )}
                {i === index && !auto && <span className="absolute -inset-[3px] rounded-full ring-2 ring-accent" aria-hidden />}
              </button>
            ))}
          </div>
        )}

        {/* ---- the name ---- */}
        <div key={artist.id} className="stage-top stage-in min-w-0">
          <div className="flex w-fit items-center gap-2 rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold tracking-[0.16em] whitespace-nowrap text-white/85 uppercase backdrop-blur">
            <span className={`bg-brand h-1.5 w-1.5 shrink-0 rounded-full ${playing ? 'stage-live' : ''}`} />
            {playing ? t('Đang phát trên sân khấu') : t('Nghệ sĩ nổi bật')}
          </div>
          <Link to={`/artist/${artist.id}`} className="mt-3 block w-fit max-w-full">
            <h2 className="line-clamp-2 text-[34px] leading-[1.25] font-black tracking-[-0.01em] text-balance title-shadow hover:underline @lg:text-5xl @2xl:text-6xl @4xl:text-7xl">
              {artist.name}
            </h2>
          </Link>
          <p className="mt-1.5 text-sm text-white/75 @2xl:text-base">{[genre, t('{0} bài hát', all.length)].filter(Boolean).join(' • ')}</p>
        </div>

        {/* ---- play ---- */}
        <div className="stage-actions flex flex-wrap items-center gap-3">
          <button
            onClick={() => playContextOrToggle(ids, ctx)}
            className="bg-brand flex items-center gap-2 rounded-full py-3 pr-6 pl-5 text-sm font-bold whitespace-nowrap text-on-accent shadow-glow transition hover:scale-[1.04] hover:brightness-110 active:scale-95"
          >
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            {playing ? t('Tạm dừng') : t('Phát ngay')}
          </button>
          <Link
            to={`/artist/${artist.id}`}
            className="rounded-full bg-white/10 px-6 py-3 text-sm font-bold whitespace-nowrap ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20"
          >
            {t('Xem nghệ sĩ')}
          </Link>
        </div>

        {/* ---- their best songs, one click each ---- */}
        {best.length > 0 && (
          <ol
            key={`s-${artist.id}`}
            className="stage-songs grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2"
            aria-label={t('Bài nổi bật')}
          >
            {best.map((tk, i) => (
              <li
                key={tk.id}
                className={`stage-in min-w-0 ${i === 2 ? 'hidden @2xl:block' : ''}`}
                style={{ animationDelay: `${120 + i * 70}ms` }}
              >
                <button
                  onClick={() => playContext(ids, ids.indexOf(tk.id), ctx)}
                  className="group flex w-full min-w-0 items-center gap-3 rounded-2xl bg-black/25 p-2 pr-3 text-left ring-1 ring-white/[0.08] backdrop-blur transition hover:bg-black/40 hover:ring-white/20"
                >
                  <span className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl">
                    <Cover spec={tk.cover} className="h-full w-full" />
                    <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition group-hover:opacity-100">
                      <Play size={16} fill="currentColor" />
                    </span>
                  </span>
                  <span className="w-5 shrink-0 text-xs font-bold text-white/45 tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                  <span className="min-w-0 truncate text-sm font-semibold">{tk.title}</span>
                </button>
              </li>
            ))}
          </ol>
        )}

        {/* ---- the arch ---- */}
        <div className="stage-arch-cell flex">
          <div className="stage-arch relative" data-playing={playing || undefined}>
            {best[0] && (
              <div className="stage-disc" aria-hidden>
                <div className="stage-disc-spin">
                  <Cover spec={best[0].cover} round className="h-[36%] w-[36%]" />
                </div>
              </div>
            )}
            <div className="stage-arch-rim" aria-hidden />
            <Link
              to={`/artist/${artist.id}`}
              key={artist.id}
              aria-label={artist.name}
              tabIndex={-1}
              className="stage-photo relative block h-full w-full overflow-hidden rounded-t-full rounded-b-[26px] ring-1 ring-white/15"
            >
              <Cover spec={artist.cover} eager className="h-full w-full" />
              <span className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  )
}
