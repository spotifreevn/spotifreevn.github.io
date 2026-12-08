import type { CoverSpec } from '../types'
import { isEnglish, locale, t } from './i18n'

export function formatTime(sec?: number) {
  if (sec == null || !isFinite(sec)) return '-:--'
  const s = Math.floor(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function formatTotal(sec: number) {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h) return t('{0} giờ {1} phút', h, m)
  return t('{0} phút {1} giây', m, s % 60)
}

export function formatDate(ts: number) {
  const d = new Date(ts)
  if (isEnglish()) return d.toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
  return `${d.getDate()} thg ${d.getMonth() + 1}, ${d.getFullYear()}`
}

export function formatNumber(n: number) {
  return n.toLocaleString(locale())
}

export function hashString(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

export function coverFromString(s: string): CoverSpec {
  const h = hashString(s)
  return { hue: h % 360, hue2: (h >>> 9) % 360, shape: (h >>> 18) % 4 }
}

export function normalize(s: string) {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}

export function greeting() {
  const h = new Date().getHours()
  if (h < 12) return t('Chào buổi sáng')
  if (h < 18) return t('Chào buổi chiều')
  return t('Chào buổi tối')
}

/** "Hôm nay", "Hôm qua", "3 ngày trước", "2 tháng trước". */
export function timeAgo(date: string | number) {
  const tk = typeof date === 'number' ? date : Date.parse(date)
  const days = Math.floor((Date.now() - tk) / 864e5)
  if (days <= 0) return t('Hôm nay')
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' })
  if (days < 30) return rtf.format(-days, 'day')
  if (days < 365) return rtf.format(-Math.floor(days / 30), 'month')
  return rtf.format(-Math.floor(days / 365), 'year')
}
