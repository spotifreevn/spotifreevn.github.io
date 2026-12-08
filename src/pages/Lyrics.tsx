import { MicVocal } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { artistNames } from '../components/ArtistLinks'
import { useCoverColor } from '../lib/color'
import { songUuid } from '../lib/lyrics'
import { usePlayer } from '../store/player'
import { SyncedLyrics, useLyrics } from '../components/LyricsView'
import { LyricsCardButton } from '../components/LyricsCard'
import { useTrack } from '../store/tracks'
import { useUi } from '../store/ui'
import { t } from '../lib/i18n'

/** "Lời bài hát": the playing song's lyrics, shown over the page; synced ones follow the song and a line jumps there. */
export default function LyricsPage() {
  const currentId = usePlayer((s) => s.currentId)
  const track = useTrack(currentId)
  const color = useCoverColor(track?.cover)
  const current = useLyrics(track)

  // The song moved on to one without lyrics: put the lyrics away (back to the page underneath), as if the
  // mic button had been pressed, rather than stay open on "no lyrics" with the button still lit.
  const shown = useRef(track?.id)
  useEffect(() => {
    if (!track || track.id === shown.current) return
    shown.current = track.id
    if (!track.hasLyrics) useUi.setState({ lyricsOpen: false })
  }, [track])

  return (
    <div
      className="min-h-full px-6 pt-20 pb-16 md:px-10"
      style={{ background: `linear-gradient(to bottom, color-mix(in srgb, ${color} 55%, transparent), transparent 70%)` }}
    >
      {!track ? (
        <Empty title={t('Chưa phát bài nào')} text={t('Chọn một bài hát, lời bài hát sẽ hiện ở đây.')} />
      ) : (
        <>
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="text-[13px] font-bold tracking-wide text-white/70 uppercase">{t('Lời bài hát')}</div>
              <h1 className="mt-1 text-2xl leading-[1.25] font-extrabold tracking-[-0.01em] md:text-3xl">{track.title}</h1>
              <div className="mt-1 text-white/70">{artistNames(track)}</div>
            </div>
            <LyricsCardButton track={track} lyrics={current?.lyrics} />
          </div>
          {!current ? (
            songUuid(track) && <div className="text-white/60">{t('Đang tải lời bài hát…')}</div>
          ) : current.error ? (
            <Empty title={t('Không tải được lời bài hát')} text={t('Kiểm tra kết nối mạng rồi thử lại.')} />
          ) : !current.lyrics || !current.lyrics.lines.length ? (
            <Empty
              title={t('Bài hát này chưa có lời')}
              text={track.local ? t('Bài từ máy bạn không có lời trong Spotifree.') : t('Lời bài hát sẽ được cập nhật sau…')}
            />
          ) : current.lyrics.synced ? (
            <SyncedLyrics lyrics={current.lyrics} />
          ) : (
            <div className="max-w-3xl space-y-1 text-2xl leading-[1.35] font-bold tracking-[-0.01em] text-white/90 md:text-[28px]">
              {current.lyrics.lines.map((l, i) => (l.text ? <p key={i}>{l.text}</p> : <div key={i} className="h-6" aria-hidden />))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="mt-16 flex flex-col items-center text-center">
      <MicVocal size={44} className="text-white/50" />
      <h2 className="mt-4 text-xl leading-[1.25] font-bold">{title}</h2>
      <p className="mt-2 max-w-sm text-subdued">{text}</p>
    </div>
  )
}
