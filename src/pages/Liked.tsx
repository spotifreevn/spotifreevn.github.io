import { useMemo } from 'react'
import { Link } from 'react-router'
import { PlayButton } from '../components/Buttons'
import { LIKED_CONTEXT } from '../components/contexts'
import { LikedCover } from '../components/Cover'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { useLibrary } from '../store/library'
import { useContextState, usePlayer } from '../store/player'
import { getTrack, useTrackStore } from '../store/tracks'
import { t } from '../lib/i18n'

const COLOR = '#1b5e50'

export default function Liked() {
  const liked = useLibrary((s) => s.liked)
  const local = useTrackStore((s) => s.local)
  const { playing } = useContextState('liked', 'liked')

  const rows = useMemo(
    () =>
      liked.flatMap((e) => {
        const track = getTrack(e.id)
        return track ? [{ track, addedAt: e.addedAt }] : []
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liked, local],
  )

  return (
    <div className="pb-10">
      <PageHeader
        color={COLOR}
        kind={t('Danh sách phát')}
        title={t('Bài hát đã thích')}
        cover={<LikedCover className="h-full w-full" />}
        meta={
          <>
            <span className="font-bold text-white">{t('Bạn')}</span>
            <Dot />
            <span>{t('{0} bài hát', rows.length)}</span>
          </>
        }
      />
      <ActionBar color={COLOR}>
        {rows.length > 0 && (
          <PlayButton
            size="lg"
            playing={playing}
            onClick={() =>
              usePlayer.getState().playContextOrToggle(
                rows.map((r) => r.track.id),
                LIKED_CONTEXT,
              )
            }
          />
        )}
      </ActionBar>
      {rows.length > 0 ? (
        <TrackList rows={rows} context={LIKED_CONTEXT} showAddedAt defaultOrder={t('Thứ tự đã thích')} />
      ) : (
        <div className="mt-6 flex flex-col items-center text-center">
          <h2 className="text-3xl font-bold">{t('Bài hát bạn thích sẽ xuất hiện ở đây')}</h2>
          <p className="mt-3 text-subdued">{t('Lưu bài hát bằng cách nhấn vào biểu tượng trái tim.')}</p>
          <Link to="/search" className="mt-8 rounded-full bg-white px-8 py-3 font-bold text-black transition hover:scale-105">
            {t('Tìm bài hát')}
          </Link>
        </div>
      )}
    </div>
  )
}
