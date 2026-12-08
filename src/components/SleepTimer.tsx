import { useEffect, useState } from 'react'
import { setSleepTimer, useSleep } from '../store/player'
import { toast } from '../store/ui'
import type { MenuItem } from './ContextMenu'

const CHOICES = [5, 15, 30, 45, 60]

/** The "Hẹn giờ tắt nhạc" choices, for the player bar and the phone's full player. */
export function sleepMenu(): MenuItem[] {
  const { at, endOfSong } = useSleep.getState()
  const set = (m: number | 'end' | null, msg: string) => () => {
    setSleepTimer(m)
    toast(msg)
  }
  return [
    ...CHOICES.map((m): MenuItem => ({ label: `${m} phút`, onSelect: set(m, `Nhạc sẽ dừng sau ${m} phút`) })),
    { label: 'Khi hết bài này', checked: endOfSong, onSelect: set('end', 'Nhạc sẽ dừng khi hết bài này') },
    ...(at !== null || endOfSong ? (['divider', { label: 'Tắt hẹn giờ', onSelect: set(null, 'Đã tắt hẹn giờ') }] as MenuItem[]) : []),
  ]
}

/** "Hẹn giờ tắt nhạc", or how long until the music stops. */
export function useSleepLabel() {
  const at = useSleep((s) => s.at)
  const endOfSong = useSleep((s) => s.endOfSong)
  const [, tick] = useState(0)
  useEffect(() => {
    if (at === null) return
    const t = setInterval(() => tick((n) => n + 1), 15_000)
    return () => clearInterval(t)
  }, [at])
  if (endOfSong) return 'Hẹn giờ tắt nhạc: khi hết bài này'
  if (at === null) return 'Hẹn giờ tắt nhạc'
  return `Hẹn giờ tắt nhạc: còn ${Math.max(1, Math.ceil((at - Date.now()) / 60_000))} phút`
}
