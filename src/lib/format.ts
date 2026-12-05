import type { CoverSpec } from '../types'

export function formatTime(sec?: number) {
  if (sec == null || !isFinite(sec)) return '-:--'
  const s = Math.floor(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function formatTotal(sec: number) {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h) return `${h} giờ ${m} phút`
  return `${m} phút ${s % 60} giây`
}

export function formatDate(ts: number) {
  const d = new Date(ts)
  return `${d.getDate()} thg ${d.getMonth() + 1}, ${d.getFullYear()}`
}

export function formatNumber(n: number) {
  return n.toLocaleString('vi-VN')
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

export function headerColorFor(spec: CoverSpec) {
  return `hsl(${spec.hue} 45% 32%)`
}

export function normalize(s: string) {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}

export function greeting() {
  const h = new Date().getHours()
  if (h < 12) return 'Chào buổi sáng'
  if (h < 18) return 'Chào buổi chiều'
  return 'Chào buổi tối'
}
