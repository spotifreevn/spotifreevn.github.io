import { t } from '../lib/i18n'
import { Trash2, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { PlayButton } from '../components/Buttons'
import { LOCAL_CONTEXT } from '../components/contexts'
import { LocalCover } from '../components/Cover'
import { ActionBar, Dot, PageHeader } from '../components/PageHeader'
import { TrackList } from '../components/TrackList'
import { addLocalFiles, removeLocalTrack } from '../lib/localFiles'
import { useContextState, usePlayer } from '../store/player'
import { useTrackStore } from '../store/tracks'
import { toast } from '../store/ui'

const COLOR = '#5b3a74'

export default function LocalFiles() {
  const local = useTrackStore((s) => s.local)
  const { playing } = useContextState('local', 'local')
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const rows = useMemo(() => local.map((track) => ({ track, addedAt: track.addedAt })), [local])

  const add = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    try {
      const n = await addLocalFiles([...files])
      toast(n ? t('Đã thêm {0} bài hát', n) : t('Không có tệp âm thanh hợp lệ'))
    } catch {
      toast(t('Không lưu được tệp. Trình duyệt có thể đã hết dung lượng.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="relative min-h-full pb-10"
      onDragOver={(e) => {
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        add(e.dataTransfer.files)
      }}
    >
      <PageHeader
        color={COLOR}
        kind={t('Danh sách phát')}
        title={t('Tệp cục bộ')}
        cover={<LocalCover className="h-full w-full" />}
        meta={
          <>
            <span>{t('Nhạc trên máy tính của bạn, lưu ngay trong trình duyệt')}</span>
            <Dot />
            <span>{t('{0} bài hát', local.length)}</span>
          </>
        }
      />
      <ActionBar color={COLOR}>
        {local.length > 0 && (
          <PlayButton
            size="lg"
            playing={playing}
            onClick={() =>
              usePlayer.getState().playContextOrToggle(
                local.map((tk) => tk.id),
                LOCAL_CONTEXT,
              )
            }
          />
        )}
        <button
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="flex items-center gap-2 rounded-full border border-white/40 px-5 py-2 text-sm font-bold transition hover:scale-105 hover:border-white disabled:opacity-50"
        >
          <Upload size={16} /> {busy ? t('Đang thêm…') : t('Thêm tệp nhạc')}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="audio/*"
          multiple
          hidden
          onChange={(e) => {
            add(e.target.files)
            e.target.value = ''
          }}
        />
      </ActionBar>

      {local.length > 0 ? (
        <>
          <TrackList rows={rows} context={LOCAL_CONTEXT} showAddedAt showAlbum={false} />
          <div className="mt-6 px-6">
            <h3 className="mb-2 text-sm font-bold text-subdued">{t('Quản lý tệp')}</h3>
            <div className="flex flex-wrap gap-2">
              {local.map((tk) => (
                <button
                  key={tk.id}
                  onClick={() => removeLocalTrack(tk.id).then(() => toast(t('Đã xóa {0}', tk.title)))}
                  className="flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs hover:bg-white/20"
                  title={t('Xóa tệp này khỏi Spotifree')}
                >
                  <Trash2 size={12} /> {tk.title}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : (
        <div className="mx-6 mt-4 rounded-lg border-2 border-dashed border-white/20 p-12 text-center">
          <Upload size={40} className="mx-auto text-subdued" />
          <h2 className="mt-4 text-2xl font-bold">{t('Kéo thả tệp nhạc vào đây')}</h2>
          <p className="mt-2 text-subdued">
            {t('Hỗ trợ MP3, M4A, WAV, OGG, FLAC… Đặt tên tệp dạng "Nghệ sĩ - Tên bài.mp3" để hiện đúng nghệ sĩ.')}
          </p>
        </div>
      )}

      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-lg border-4 border-accent bg-black/60 text-2xl font-bold">
          {t('Thả để thêm vào Tệp cục bộ')}
        </div>
      )}
    </div>
  )
}
