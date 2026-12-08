import {
  Disc3,
  FolderClosed,
  LogOut,
  FolderInput,
  FolderPlus,
  ListMusic,
  ListPlus,
  Link2,
  Link2Off,
  Pencil,
  Radio,
  Pin,
  PinOff,
  Plus,
  Share2,
  Trash2,
  UserMinus,
  UserPlus,
  UserRound,
  Users,
} from 'lucide-react'
import { useCallback, useState } from 'react'
import { useNavigate, useLocation } from 'react-router'
import { copyText } from '../lib/clipboard'
import { deleteFolderUndoable, deletePlaylistUndoable } from '../lib/undo'
import { albumById, artistById } from '../data/catalog'
import { blendName, leaveBlend, mixBlend, useBlends } from '../store/blends'
import { useAuth } from '../store/auth'
import { folderOf, useLibrary } from '../store/library'
import { askToSignUp, playArtistSimilar, usePlayer } from '../store/player'
import { invitePath, loadSocial, sharedPath, sharePlaylist, socialError, unsharePlaylist, useSocial } from '../store/social'
import { supabase } from '../lib/supabase'
import { getTrack } from '../store/tracks'
import { toast, useUi } from '../store/ui'
import type { LibraryKey } from '../types'
import { artistNames } from './ArtistLinks'
import { BlendCover } from './BlendCover'
import { confirmDialog } from './ConfirmDialog'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { PlaylistCover } from './Cover'
import { viError } from '../lib/errors'

const SITE = 'https://spotifreevn.github.io'

/** A public link to a page (the Windows app runs from files, so it links to the website). */
export const pageLink = (path: string) =>
  location.protocol === 'file:' ? SITE + path : location.origin + import.meta.env.BASE_URL.replace(/\/$/, '') + path

/** Share a link: the phone's share sheet where there is one, otherwise copy it. */
export async function shareLink(url: string, title: string) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title, url })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  await copy(url, 'Đã sao chép liên kết')
}

const copy = async (text: string, done: string) => toast((await copyText(text)) ? done : 'Không sao chép được')

/** The tracks a library row plays, in order (missing ones skipped). */
export function libraryTrackIds(key: LibraryKey): string[] {
  const lib = useLibrary.getState()
  const [type, id] = splitKey(key)
  const ids =
    type === 'liked'
      ? lib.liked.map((l) => l.id)
      : type === 'playlist'
        ? (lib.playlists.find((p) => p.id === id)?.tracks.map((t) => t.id) ?? [])
        : type === 'album'
          ? (albumById[id]?.trackIds ?? [])
          : type === 'folder'
            ? (lib.folders.find((f) => f.id === id)?.playlistIds ?? []).flatMap(
                (pid) => lib.playlists.find((p) => p.id === pid)?.tracks.map((t) => t.id) ?? [],
              )
            : type === 'blend'
              ? (() => {
                  const b = useBlends.getState().list.find((x) => x.id === id)
                  return b ? mixBlend(b).map((t) => t.id) : []
                })()
              : type === 'collab'
                ? (useSocial.getState().collabs.find((c) => c.id === id)?.tracks ?? [])
                : []
  return ids.filter((x) => getTrack(x))
}

/** Run a sharing step: needs an account; errors become a toast. */
const sharing = (run: () => Promise<unknown>) => async () => {
  if (!useAuth.getState().user) return askToSignUp()
  try {
    await run()
  } catch (e) {
    toast(viError(e))
  }
}

/** "Chia sẻ" for your playlist: on your profile, by link, with collaborators. */
function shareItems(id: string, name: string): MenuItem[] {
  const row = useSocial.getState().shared[id]
  const link = async () => row ?? (await sharePlaylist(id))
  return [
    {
      label: row?.public ? 'Gỡ khỏi hồ sơ' : 'Đăng lên hồ sơ',
      icon: <UserRound size={18} />,
      onSelect: sharing(async () => {
        await sharePlaylist(id, { public: !row?.public })
        toast(
          row?.public
            ? 'Đã gỡ khỏi hồ sơ của bạn'
            : useSocial.getState().profile?.public
              ? 'Đã đăng lên hồ sơ của bạn'
              : 'Đã đăng lên hồ sơ. Bật "Hồ sơ công khai" ở trang Hồ sơ để người khác thấy.',
        )
      }),
    },
    {
      label: 'Sao chép liên kết',
      icon: <Link2 size={18} />,
      onSelect: sharing(async () => {
        const r = await link()
        await shareLink(pageLink(sharedPath(r.id)), name)
      }),
    },
    row?.collaborative
      ? {
          label: 'Sao chép lời mời cộng tác',
          icon: <Users size={18} />,
          onSelect: sharing(async () => {
            await copy(pageLink(invitePath(row)), 'Đã sao chép lời mời: ai mở liên kết này có thể cùng thêm bài')
          }),
        }
      : {
          label: 'Mời cộng tác',
          icon: <Users size={18} />,
          onSelect: sharing(async () => {
            const r = await sharePlaylist(id, { collaborative: true })
            await copy(pageLink(invitePath(r)), 'Đã sao chép lời mời: ai mở liên kết này có thể cùng thêm bài')
          }),
        },
    ...(row
      ? ([
          ...(row.collaborative
            ? [
                {
                  label: 'Tắt cộng tác',
                  icon: <UserMinus size={18} />,
                  onSelect: sharing(async () => {
                    await sharePlaylist(id, { collaborative: false })
                    toast('Đã tắt cộng tác: chỉ bạn thay đổi được danh sách này')
                  }),
                },
              ]
            : []),
          {
            label: 'Ngừng chia sẻ',
            icon: <Link2Off size={18} />,
            danger: true,
            onSelect: sharing(async () => {
              const ok = await confirmDialog({
                title: 'Ngừng chia sẻ?',
                message: (
                  <>
                    Liên kết tới <b className="text-white">{name}</b> sẽ không mở được nữa
                    {row.collaborative ? ' và người cộng tác không thêm bài được nữa' : ''}. Danh sách vẫn ở trong Thư viện của bạn.
                  </>
                ),
                confirmLabel: 'Ngừng chia sẻ',
              })
              if (!ok) return
              await unsharePlaylist(id)
              toast('Đã ngừng chia sẻ')
            }),
          },
        ] as MenuItem[])
      : []),
  ]
}

export const splitKey = (key: LibraryKey): [string, string] => {
  const i = key.indexOf(':')
  return i < 0 ? [key, key] : [key.slice(0, i), key.slice(i + 1)]
}

/**
 * Right-click menu for library rows (playlists, folders, albums, artists,
 * liked songs), like Spotify's. Returns a function to open it and the menu
 * element to render.
 */
export function useLibraryMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; key: LibraryKey } | null>(null)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const close = useCallback(() => setMenu(null), [])

  const open = useCallback((x: number, y: number, key: LibraryKey) => setMenu({ x, y, key }), [])

  const build = (key: LibraryKey): MenuItem[] => {
    const lib = useLibrary.getState()
    const [type, id] = splitKey(key)
    const pinned = lib.pinned.includes(key)
    const ids = libraryTrackIds(key)

    const queue: MenuItem = {
      label: 'Thêm vào danh sách chờ',
      icon: <ListPlus size={18} />,
      disabled: !ids.length,
      onSelect: () => {
        const p = usePlayer.getState()
        ids.forEach((t) => p.addToQueue(t))
        toast(`Đã thêm ${ids.length} bài vào danh sách chờ`)
      },
    }
    const pin = (what: string): MenuItem => ({
      label: `${pinned ? 'Bỏ ghim' : 'Ghim'} ${what}`,
      icon: pinned ? <PinOff size={18} /> : <Pin size={18} />,
      onSelect: () => toast(lib.togglePin(key) ? `Đã ghim ${what}` : `Đã bỏ ghim ${what}`),
    })
    const newFolder = (playlistId?: string) => {
      const f = useLibrary.getState().createFolder()
      if (playlistId) useLibrary.getState().moveToFolder(playlistId, f)
      navigate(`/folder/${f}`, { state: { rename: true } })
    }
    const addToOther = (label: string): MenuItem => ({
      label,
      icon: <Plus size={18} />,
      submenu: [
        {
          label: 'Danh sách phát mới',
          icon: <Plus size={18} />,
          onSelect: () => {
            const pid = useLibrary.getState().createPlaylist()
            useLibrary.getState().addManyToPlaylist(pid, ids)
            navigate(`/playlist/${pid}`)
          },
        },
        ...(lib.playlists.some((p) => p.id !== id) ? (['divider'] as MenuItem[]) : []),
        ...lib.playlists
          .filter((p) => p.id !== id)
          .map((p): MenuItem => ({
            label: p.name,
            icon: <ListMusic size={18} />,
            onSelect: () => {
              const n = useLibrary.getState().addManyToPlaylist(p.id, ids)
              toast(n ? `Đã thêm ${n} bài vào ${p.name}` : `Các bài này đã có trong ${p.name}`)
            },
          })),
      ],
    })

    if (type === 'liked') {
      return [queue, 'divider', addToOther('Thêm vào danh sách phát'), 'divider', pin('Bài hát đã thích')]
    }

    if (type === 'local') return [pin('Tệp cục bộ')]

    if (type === 'playlist') {
      const p = lib.playlists.find((x) => x.id === id)
      if (!p) return []
      const inFolder = folderOf(lib.folders, id)
      return [
        queue,
        'divider',
        {
          label: 'Sửa thông tin chi tiết',
          icon: <Pencil size={18} />,
          onSelect: () => useUi.setState({ editingPlaylistId: id }),
        },
        {
          label: 'Xóa',
          icon: <Trash2 size={18} />,
          danger: true,
          onSelect: async () => {
            const n = p.tracks.length
            const ok = await confirmDialog({
              title: 'Xóa danh sách phát?',
              message: (
                <>
                  <b className="text-white">{p.name}</b> sẽ bị xóa khỏi Thư viện của bạn.
                </>
              ),
              cover: <PlaylistCover playlist={p} className="h-full w-full" />,
              details: [`${n} bài hát`, ...(inFolder ? [`Trong thư mục ${inFolder.name}`] : []), ...(pinned ? ['Đang ghim'] : [])],
              confirmLabel: 'Xóa',
              note: 'Bạn có thể hoàn tác ngay sau khi xóa',
            })
            if (!ok) return
            const wasOpen = pathname === `/playlist/${id}`
            const undo = deletePlaylistUndoable(id)
            if (wasOpen) navigate('/')
            toast(`Đã xóa "${p.name}"`, {
              label: 'Hoàn tác',
              run: () => {
                undo()
                if (wasOpen) navigate(`/playlist/${id}`)
              },
            })
          },
        },
        'divider',
        {
          label: 'Tạo danh sách phát',
          icon: <ListMusic size={18} />,
          onSelect: () => navigate(`/playlist/${useLibrary.getState().createPlaylist(undefined, inFolder?.id)}`),
        },
        { label: 'Tạo thư mục', icon: <FolderPlus size={18} />, onSelect: () => newFolder() },
        'divider',
        pin('danh sách phát'),
        {
          label: 'Di chuyển sang thư mục',
          icon: <FolderInput size={18} />,
          submenu: [
            { label: 'Thư mục mới', icon: <FolderPlus size={18} />, onSelect: () => newFolder(id) },
            ...(lib.folders.length ? (['divider'] as MenuItem[]) : []),
            ...lib.folders.map((f): MenuItem => ({
              label: f.name,
              checked: inFolder?.id === f.id,
              onSelect: () => {
                useLibrary.getState().moveToFolder(id, f.id)
                toast(`Đã chuyển vào ${f.name}`)
              },
            })),
            ...(inFolder
              ? ([
                  'divider',
                  {
                    label: 'Xóa khỏi thư mục',
                    onSelect: () => {
                      useLibrary.getState().moveToFolder(id, null)
                      toast(`Đã đưa ra khỏi ${inFolder.name}`)
                    },
                  },
                ] as MenuItem[])
              : []),
          ],
        },
        addToOther('Thêm vào danh sách phát khác'),
        'divider',
        {
          label: 'Chia sẻ',
          icon: <Share2 size={18} />,
          submenu: [
            ...shareItems(id, p.name),
            'divider',
            {
              label: 'Sao chép danh sách bài hát',
              disabled: !ids.length,
              onSelect: () => {
                const lines = ids.map((t, i) => {
                  const tr = getTrack(t)!
                  return `${i + 1}. ${tr.title} – ${artistNames(tr)}`
                })
                void copy(`${p.name}\n${lines.join('\n')}`, 'Đã sao chép danh sách bài hát')
              },
            },
          ],
        },
      ]
    }

    if (type === 'collab') {
      const c = useSocial.getState().collabs.find((x) => x.id === id)
      if (!c) return []
      return [
        queue,
        'divider',
        {
          label: 'Sao chép liên kết',
          icon: <Link2 size={18} />,
          onSelect: () => void shareLink(pageLink(sharedPath(id)), c.name),
        },
        {
          label: 'Rời danh sách cộng tác',
          icon: <LogOut size={18} />,
          danger: true,
          onSelect: sharing(async () => {
            const { error } = await supabase!.rpc('leave_playlist', { pid: id })
            if (error) throw new Error(socialError(error.message))
            await loadSocial()
            if (pathname === sharedPath(id)) navigate('/')
            toast(`Đã rời "${c.name}"`)
          }),
        },
      ]
    }

    if (type === 'folder') {
      const f = lib.folders.find((x) => x.id === id)
      if (!f) return []
      return [
        queue,
        'divider',
        {
          label: 'Đổi tên',
          icon: <Pencil size={18} />,
          onSelect: () => navigate(`/folder/${id}`, { state: { rename: true } }),
        },
        {
          label: 'Xóa thư mục',
          icon: <Trash2 size={18} />,
          danger: true,
          onSelect: async () => {
            const ok = await confirmDialog({
              title: 'Xóa thư mục?',
              message: (
                <>
                  Thư mục <b className="text-white">{f.name}</b> sẽ bị xóa. Các danh sách phát bên trong vẫn ở lại Thư viện.
                </>
              ),
              cover: (
                <span className="flex h-full w-full items-center justify-center bg-white/[0.08] text-white/70">
                  <FolderClosed size={40} />
                </span>
              ),
              details: [`${f.playlistIds.length} danh sách phát`],
              confirmLabel: 'Xóa thư mục',
              note: 'Bạn có thể hoàn tác ngay sau khi xóa',
            })
            if (!ok) return
            const wasOpen = pathname === `/folder/${id}`
            const undo = deleteFolderUndoable(id)
            if (wasOpen) navigate('/')
            toast(`Đã xóa thư mục "${f.name}"`, {
              label: 'Hoàn tác',
              run: () => {
                undo()
                if (wasOpen) navigate(`/folder/${id}`)
              },
            })
          },
        },
        'divider',
        {
          label: 'Tạo danh sách phát trong thư mục',
          icon: <ListMusic size={18} />,
          onSelect: () => navigate(`/playlist/${useLibrary.getState().createPlaylist(undefined, id)}`),
        },
        pin('thư mục'),
      ]
    }

    if (type === 'album') {
      const a = albumById[id]
      if (!a) return []
      return [
        queue,
        'divider',
        {
          label: 'Xóa khỏi Thư viện',
          icon: <Trash2 size={18} />,
          onSelect: () => {
            useLibrary.getState().toggleSaveAlbum(id)
            toast('Đã xóa khỏi Thư viện')
          },
        },
        pin('album'),
        addToOther('Thêm vào danh sách phát'),
        'divider',
        { label: 'Chuyển tới nghệ sĩ', icon: <UserRound size={18} />, onSelect: () => navigate(`/artist/${a.artistId}`) },
        { label: 'Mở album', icon: <Disc3 size={18} />, onSelect: () => navigate(`/album/${id}`) },
        'divider',
        {
          label: 'Chia sẻ',
          icon: <Share2 size={18} />,
          submenu: [{ label: 'Sao chép liên kết album', onSelect: () => void copy(pageLink(`/album/${id}`), 'Đã sao chép liên kết') }],
        },
      ]
    }

    if (type === 'artist') {
      const a = artistById[id]
      if (!a) return []
      const following = useLibrary.getState().followedArtists.includes(id)
      return [
        {
          label: following ? 'Bỏ theo dõi' : 'Theo dõi',
          icon: following ? <UserMinus size={18} /> : <UserPlus size={18} />,
          onSelect: () => {
            useLibrary.getState().toggleFollow(id)
            toast(following ? `Đã bỏ theo dõi ${a.name}` : `Đã theo dõi ${a.name}`)
          },
        },
        ...(following ? [pin('nghệ sĩ')] : []),
        { label: 'Phát nhạc tương tự', icon: <Radio size={18} />, onSelect: () => playArtistSimilar(id, a.name) },
        'divider',
        {
          label: 'Chia sẻ',
          icon: <Share2 size={18} />,
          submenu: [{ label: 'Sao chép liên kết nghệ sĩ', onSelect: () => void copy(pageLink(`/artist/${id}`), 'Đã sao chép liên kết') }],
        },
      ]
    }
    if (type === 'blend') {
      const b = useBlends.getState().list.find((x) => x.id === id)
      if (!b) return []
      const mine = b.owner === useAuth.getState().user?.id
      return [
        queue,
        {
          label: 'Mời bạn bè',
          icon: <UserPlus size={18} />,
          onSelect: () => void copy(pageLink(`/blend/${id}`), 'Đã sao chép link mời. Gửi cho bạn bè để họ tham gia.'),
        },
        addToOther('Lưu thành danh sách phát'),
        pin('Giai điệu chung'),
        'divider',
        {
          label: mine ? 'Xóa Giai điệu chung' : 'Rời Giai điệu chung',
          icon: mine ? <Trash2 size={18} /> : <LogOut size={18} />,
          danger: true,
          onSelect: async () => {
            const ok = await confirmDialog({
              title: mine ? 'Xóa Giai điệu chung?' : 'Rời Giai điệu chung?',
              message: mine ? (
                <>
                  <b className="text-white">{blendName(b)}</b> sẽ bị xóa cho tất cả {b.members.length} thành viên. Không hoàn tác được.
                </>
              ) : (
                <>
                  Bạn sẽ rời <b className="text-white">{blendName(b)}</b>. Muốn quay lại thì nhờ bạn bè gửi lại link mời.
                </>
              ),
              cover: <BlendCover big names={b.members.map((m) => m.name)} className="h-full w-full [&_span]:text-2xl" />,
              details: [`${b.members.length} thành viên`],
              confirmLabel: mine ? 'Xóa cho mọi người' : 'Rời',
            })
            if (!ok) return
            leaveBlend(b).then(
              () => {
                toast(mine ? 'Đã xóa Giai điệu chung' : 'Đã rời Giai điệu chung')
                if (pathname === `/blend/${id}`) navigate('/')
              },
              (e: Error) => toast(viError(e)),
            )
          },
        },
      ]
    }
    return []
  }

  const element = menu ? <ContextMenu x={menu.x} y={menu.y} items={build(menu.key)} onClose={close} /> : null
  return { open, element }
}
