import { Plus } from 'lucide-react'
import { useNavigate } from 'react-router'
import { LibraryList } from '../components/Sidebar'
import { useLibrary } from '../store/library'
import { t } from '../lib/i18n'

/** Library tab on phones (the sidebar is hidden there). */
export default function LibraryPage() {
  const navigate = useNavigate()
  const createPlaylist = useLibrary((s) => s.createPlaylist)
  return (
    <div className="flex min-h-full flex-col pt-16">
      <div className="flex items-center justify-between px-4 pb-2">
        <h1 className="text-2xl font-bold">{t('Thư viện')}</h1>
        <button
          aria-label={t('Tạo danh sách phát')}
          onClick={() => navigate(`/playlist/${createPlaylist()}`)}
          className="rounded-full p-2 hover:bg-white/10"
        >
          <Plus size={24} />
        </button>
      </div>
      <LibraryList expanded />
    </div>
  )
}
