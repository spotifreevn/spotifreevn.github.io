import { useEffect, useState } from 'react'
import { setSleepTimer, useSleep } from '../store/player'
import { toast } from '../store/ui'
import type { MenuItem } from './ContextMenu'
import { t } from '../lib/i18n'

const CHOICES = [5, 15, 30, 45, 60]

/** The "Hẹn giờ tắt nhạc" choices, for the player bar and the phone's full player. */
export function sleepMenu(): MenuItem[] {
  const { at, endOfSong } = useSleep.getState()
  const set = (m: number | 'end' | null, msg: string) => () => {
    setSleepTimer(m)
    toast(msg)
  }
  return [
    ...CHOICES.map((m): MenuItem => ({ label: t('{0} phút', m), onSelect: set(m, t('Nhạc sẽ dừng sau {0} phút', m)) })),
    { label: t('Khi hết bài này'), checked: endOfSong, onSelect: set('end', t('Nhạc sẽ dừng khi hết bài này')) },
    ...(at !== null || endOfSong ? (['divider', { label: t('Tắt hẹn giờ'), onSelect: set(null, t('Đã tắt hẹn giờ')) }] as MenuItem[]) : []),
  ]
}

/** "Hẹn giờ tắt nhạc", or how long until the music stops. */
export function useSleepLabel() {
  const at = useSleep((s) => s.at)
  const endOfSong = useSleep((s) => s.endOfSong)
  const [, tick] = useState(0)
  useEffect(() => {
    if (at === null) return
    const tk = setInterval(() => tick((n) => n + 1), 15_000)
    return () => clearInterval(tk)
  }, [at])
  if (endOfSong) return t('Hẹn giờ tắt nhạc: khi hết bài này')
  if (at === null) return t('Hẹn giờ tắt nhạc')
  return t('Hẹn giờ tắt nhạc: còn {0} phút', Math.max(1, Math.ceil((at - Date.now()) / 60_000)))
}
