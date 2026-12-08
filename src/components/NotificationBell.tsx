import { Bell } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { useNotifications } from '../lib/notifications'
import { useGifts } from '../lib/gifts'
import { useAuth } from '../store/auth'
import { t } from '../lib/i18n'

/** Bell in the top bar (members): opens "Có gì mới", with the number of unread items. */
export function NotificationBell() {
  const user = useAuth((s) => s.user)
  const news = useNotifications().unread
  const gifts = useGifts((s) => s.items.filter((g) => !g.seen).length)
  const unread = news + gifts
  const { pathname } = useLocation()
  if (!user) return null
  const here = pathname === '/notifications'
  const label = unread ? t('Có gì mới ({0} tin chưa xem)', unread) : t('Có gì mới')
  return (
    <Link
      to="/notifications"
      aria-label={label}
      title={label}
      className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition hover:scale-105 ${
        here ? 'bg-white text-black' : 'glass-btn bg-black/40 text-white hover:bg-black/60'
      }`}
    >
      <Bell size={19} fill={here ? 'currentColor' : 'none'} className={unread && !here ? 'bell-ring' : ''} />
      {unread > 0 && !here && (
        <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-black text-on-accent ring-2 ring-canvas">
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </Link>
  )
}
