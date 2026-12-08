import { t } from '../lib/i18n'
import { artistNames } from '../components/ArtistLinks'
import { Pause, Play, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Cover } from '../components/Cover'
import { Equalizer } from '../components/TrackList'
import { JamStartButton } from '../components/Jam'
import { formatTime } from '../lib/format'
import { usePlayer, useProgress } from '../store/player'
import { useDuration, useTrack } from '../store/tracks'

export default function Queue() {
  const currentId = usePlayer((s) => s.currentId)
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const userQueue = usePlayer((s) => s.userQueue)
  const context = usePlayer((s) => s.context)
  const repeat = usePlayer((s) => s.repeat)
  const { jumpTo, playFromUserQueue, removeFromUserQueue, clearUserQueue } = usePlayer.getState()

  const upcoming = queue.slice(index + 1).map((id, i) => ({ id, queueIndex: index + 1 + i }))
  if (repeat === 'all') upcoming.push(...queue.slice(0, index + 1).map((id, i) => ({ id, queueIndex: i })))

  return (
    <div className="px-6 pt-20 pb-10">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t('Danh sách chờ')}</h1>
        {currentId && <JamStartButton />}
      </div>

      {!currentId ? (
        <div className="mt-20 text-center">
          <h2 className="text-2xl font-bold">{t('Thêm vào danh sách chờ')}</h2>
          <p className="mt-2 text-subdued">{t('Nhấn "Thêm vào hàng đợi" từ menu của bài hát để xem ở đây.')}</p>
          <Link to="/search" className="mt-6 inline-block rounded-full bg-white px-8 py-3 font-bold text-black hover:scale-105">
            {t('Tìm nội dung để phát')}
          </Link>
        </div>
      ) : (
        <>
          <Section title={t('Đang phát')}>
            <QueueRow id={currentId} n={1} current />
          </Section>

          {userQueue.length > 0 && (
            <Section
              title={t('Tiếp theo trong danh sách chờ')}
              action={
                <button onClick={clearUserQueue} className="text-sm font-bold text-subdued hover:text-white">
                  {t('Xóa danh sách chờ')}
                </button>
              }
            >
              {userQueue.map((id, i) => (
                <QueueRow
                  key={`${i}-${id}`}
                  id={id}
                  n={i + 2}
                  onPlay={() => playFromUserQueue(i)}
                  onRemove={() => removeFromUserQueue(i)}
                />
              ))}
            </Section>
          )}

          {upcoming.length > 0 && (
            <Section title={t('Tiếp theo từ: {0}', context?.name ?? '')}>
              {upcoming.map(({ id, queueIndex }, i) => (
                <QueueRow key={`${queueIndex}-${id}`} id={id} n={userQueue.length + i + 2} onPlay={() => jumpTo(queueIndex)} />
              ))}
            </Section>
          )}
        </>
      )}
    </div>
  )
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-8">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-bold text-subdued">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function QueueRow({
  id,
  n,
  current,
  onPlay,
  onRemove,
}: {
  id: string
  n: number
  current?: boolean
  onPlay?: () => void
  onRemove?: () => void
}) {
  const tk = useTrack(id)
  const duration = useDuration(id)
  const isPlaying = useProgress((s) => s.isPlaying)
  const toggle = usePlayer((s) => s.toggle)
  if (!tk) return null
  const play = current ? toggle : onPlay

  return (
    <div
      onDoubleClick={play}
      className="group grid h-14 grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)_80px] items-center gap-4 rounded-md px-4 hover:bg-white/10"
    >
      <div className="flex justify-end text-subdued tabular-nums">
        <span className="group-hover:hidden">{current && isPlaying ? <Equalizer /> : n}</span>
        <button className="hidden text-white group-hover:block" onClick={play} aria-label={t('Phát')}>
          {current && isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
      </div>
      <div className="flex min-w-0 items-center gap-3">
        <Cover spec={tk.cover} className="h-10 w-10" />
        <div className="min-w-0">
          <div className={`truncate ${current ? 'text-accent' : ''}`}>{tk.title}</div>
          <div className="truncate text-sm text-subdued">{artistNames(tk)}</div>
        </div>
      </div>
      <div className="truncate text-sm text-subdued">{tk.albumTitle ?? (tk.local ? t('Tệp cục bộ') : '')}</div>
      <div className="flex items-center justify-end gap-3 text-sm text-subdued tabular-nums">
        {formatTime(duration)}
        {onRemove && (
          <button
            onClick={onRemove}
            aria-label={t('Xóa khỏi danh sách chờ')}
            className="opacity-0 group-hover:opacity-100 hover:text-white"
          >
            <X size={16} />
          </button>
        )}
      </div>
    </div>
  )
}
