/**
 * "Thẻ lời bài hát": draws the card (a picture, or the frames of a short video with the song) on a canvas.
 *
 * Four styles, each its own layout, not just a colour: Cổ điển (big words), Đĩa than (a record that turns
 * in the video), Tin nhắn (the lines arrive as chat bubbles) and Polaroid (the cover as a photo). A QR code
 * opens the song on Spotifree at the very line quoted.
 */
import qrcode from 'qrcode-generator'
import type { Track } from '../types'

export const FONT = '"Be Vietnam Pro", "Segoe UI", system-ui, sans-serif'
const SERIF = 'Georgia, "Times New Roman", serif'

export type Format = 'post' | 'square' | 'story'
export type Style = 'classic' | 'vinyl' | 'chat' | 'polaroid'
export const SIZES: Record<Format, [number, number]> = { post: [1080, 1350], square: [1080, 1080], story: [1080, 1920] }

export interface Palette {
  id: string
  name: string
  bg: (song: string) => [string, string]
  ink: string
  soft: string
  accent: string
  /** Chat bubbles. */
  bubble: string
  bubbleInk: string
}

export const PALETTES: Palette[] = [
  {
    id: 'song',
    name: 'Màu bài hát',
    bg: (c) => [mix(c, '#000', 0.2), mix(c, '#000', 0.74)],
    ink: '#fff',
    soft: 'rgba(255,255,255,0.7)',
    accent: '#ffc35a',
    bubble: 'rgba(255,255,255,0.15)',
    bubbleInk: '#fff',
  },
  {
    id: 'amber',
    name: 'Hổ phách',
    bg: () => ['#ffc35a', '#ff5f3a'],
    ink: '#1c120c',
    soft: 'rgba(28,18,12,0.7)',
    accent: '#1c120c',
    bubble: 'rgba(255,255,255,0.62)',
    bubbleInk: '#1c120c',
  },
  {
    id: 'son',
    name: 'Son',
    bg: () => ['#a3263a', '#3a0d16'],
    ink: '#fff',
    soft: 'rgba(255,255,255,0.7)',
    accent: '#ffc35a',
    bubble: 'rgba(255,255,255,0.13)',
    bubbleInk: '#fff',
  },
  {
    id: 'night',
    name: 'Đêm',
    bg: () => ['#262636', '#0d0d14'],
    ink: '#fff',
    soft: 'rgba(255,255,255,0.68)',
    accent: '#ffc35a',
    bubble: 'rgba(255,255,255,0.11)',
    bubbleInk: '#fff',
  },
  {
    id: 'paper',
    name: 'Giấy',
    bg: () => ['#f6ecdb', '#e7d8bd'],
    ink: '#231a12',
    soft: 'rgba(35,26,18,0.66)',
    accent: '#c2410c',
    bubble: '#fffaf1',
    bubbleInk: '#231a12',
  },
]

export interface CardLine {
  text: string
  /** Seconds into the song (synced lyrics). */
  time?: number
}

export interface CardInput {
  track: Track
  artists: string
  lines: CardLine[]
  style: Style
  palette: Palette
  songColor: string
  format: Format
  cover: HTMLImageElement | null
  /** Where the QR code leads (the song at the first line). */
  link: string
  /** When the last line ends (video). */
  end?: number
  labels: { scan: string; moment: string; singing: string }
}

/** Any CSS colour (the app's are hsl()) as #rrggbb: a canvas reads it back that way. */
let probe: CanvasRenderingContext2D | null = null
function toHex(c: string) {
  probe ??= document.createElement('canvas').getContext('2d')
  if (!probe) return '#28283a'
  probe.fillStyle = '#28283a'
  probe.fillStyle = c
  return String(probe.fillStyle)
}

/** Blend two colours (a little of `b` when `k` is small). */
export function mix(a: string, b: string, k: number) {
  const p = (c: string) => {
    const m = toHex(c).replace('#', '').match(/../g)
    return m && m.length >= 3 ? m.slice(0, 3).map((x) => parseInt(x, 16)) : [40, 40, 50]
  }
  const [x, y] = [p(a), p(b)]
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`
}

/** The cover, if its server lets it be drawn into a picture that can be saved (CORS). */
export function loadCover(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const out: string[] = []
  let line = ''
  for (const w of text.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w
    if (line && ctx.measureText(next).width > width) {
      out.push(line)
      line = w
    } else line = next
  }
  if (line) out.push(line)
  return out
}

/** The biggest size at which every line fits the box. */
function fit(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  font: (size: number) => string,
  width: number,
  height: number,
  max: number,
  min: number,
  lh: number,
  gapK: number,
) {
  let size = max
  for (; ; size -= 2) {
    ctx.font = font(size)
    const laid = lines.map((l) => wrap(ctx, l, width))
    const rows = laid.reduce((n, l) => n + l.length, 0)
    const h = rows * size * lh + Math.max(0, laid.length - 1) * size * gapK
    if (h <= height || size <= min) return { size, laid, h }
  }
}

function clip(ctx: CanvasRenderingContext2D, s: string, width: number) {
  if (ctx.measureText(s).width <= width) return s
  while (s.length > 1 && ctx.measureText(`${s}…`).width > width) s = s.slice(0, -1)
  return `${s.trimEnd()}…`
}

const qrCache = new Map<string, boolean[][]>()
function qrModules(text: string) {
  let m = qrCache.get(text)
  if (!m) {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    const n = q.getModuleCount()
    m = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)))
    qrCache.set(text, m)
  }
  return m
}

/** Which line is being sung, and how far into it (video). */
function timing(lines: CardLine[], now: number | undefined, end: number | undefined) {
  if (now === undefined) return { active: lines.length, progress: 1 }
  let active = -1
  lines.forEach((l, i) => l.time !== undefined && l.time <= now && (active = i))
  const from = lines[active]?.time ?? 0
  const to = lines[active + 1]?.time ?? end ?? from + 4
  return { active, progress: active < 0 ? 0 : Math.min(1, (now - from) / Math.max(0.5, to - from)) }
}

/** Seeded noise: the same grain on every frame. */
function grain(ctx: CanvasRenderingContext2D, W: number, H: number, light: boolean) {
  let s = 7
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
  ctx.fillStyle = light ? 'rgba(60,40,20,0.05)' : 'rgba(255,255,255,0.035)'
  for (let i = 0; i < 2600; i++) ctx.fillRect(rnd() * W, rnd() * H, 2, 2)
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath()
  ctx.moveTo(x, y + s * 0.3)
  ctx.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3)
  ctx.bezierCurveTo(x - s * 0.5, y + s * 0.6, x, y + s * 0.8, x, y + s)
  ctx.bezierCurveTo(x, y + s * 0.8, x + s * 0.5, y + s * 0.6, x + s * 0.5, y + s * 0.3)
  ctx.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3)
  ctx.fill()
}

function coverOr(ctx: CanvasRenderingContext2D, o: CardInput, x: number, y: number, w: number, h: number) {
  if (o.cover) {
    // Fill the box without stretching.
    const k = Math.max(w / o.cover.width, h / o.cover.height)
    const sw = w / k
    const sh = h / k
    ctx.drawImage(o.cover, (o.cover.width - sw) / 2, (o.cover.height - sh) / 2, sw, sh, x, y, w, h)
  } else {
    const g = ctx.createLinearGradient(x, y, x + w, y + h)
    g.addColorStop(0, mix(o.songColor, '#fff', 0.15))
    g.addColorStop(1, mix(o.songColor, '#000', 0.5))
    ctx.fillStyle = g
    ctx.fillRect(x, y, w, h)
  }
}

/**
 * Draw the card. `now` (seconds into the song) makes a video frame: the line being sung lights up, the record
 * turns, bubbles arrive. Without it, the finished picture.
 */
export function paint(canvas: HTMLCanvasElement, o: CardInput, now?: number, scale = 1) {
  const [W, H] = SIZES[o.format]
  if (canvas.width !== Math.round(W * scale) || canvas.height !== Math.round(H * scale)) {
    canvas.width = Math.round(W * scale)
    canvas.height = Math.round(H * scale)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const p = o.palette
  const light = p.ink !== '#fff'

  // ---- background ----
  const [c1, c2] = p.bg(o.songColor)
  const g = ctx.createLinearGradient(0, 0, W * 0.45, H)
  g.addColorStop(0, c1)
  g.addColorStop(1, c2)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W * 0.88, H * 0.06, 0, W * 0.88, H * 0.06, W * 0.85)
  glow.addColorStop(0, light ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.15)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  grain(ctx, W, H, light)

  const PAD = 84
  const story = o.format === 'story'
  const top = story ? 230 : PAD
  const footH = 150
  const bottom = H - (story ? 250 : PAD) - footH - 36
  const { active, progress } = timing(o.lines, now, o.end)
  const alpha = (i: number) => (now === undefined ? 1 : i < active ? 0.55 : i === active ? 1 : 0.3)
  const body = { ctx, o, W, H, PAD, top, bottom, now, active, progress, alpha, story }

  if (o.style === 'vinyl') vinyl(body)
  else if (o.style === 'chat') chat(body)
  else if (o.style === 'polaroid') polaroid(body)
  else classic(body)

  footer(ctx, o, W, H - (story ? 250 : PAD), PAD)
}

interface Body {
  ctx: CanvasRenderingContext2D
  o: CardInput
  W: number
  H: number
  PAD: number
  top: number
  bottom: number
  now?: number
  active: number
  progress: number
  alpha: (i: number) => number
  story: boolean
}

function songRow(b: Body, y: number, size: number) {
  const { ctx, o, PAD, W } = b
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(PAD, y, size, size, size * 0.17)
  ctx.clip()
  coverOr(ctx, o, PAD, y, size, size)
  ctx.restore()
  const x = PAD + size + 30
  ctx.fillStyle = o.palette.ink
  ctx.font = `800 46px ${FONT}`
  ctx.fillText(clip(ctx, o.track.title, W - x - PAD), x, y + size / 2 - 6)
  ctx.font = `600 34px ${FONT}`
  ctx.fillStyle = o.palette.soft
  ctx.fillText(clip(ctx, o.artists, W - x - PAD), x, y + size / 2 + 42)
}

/** Lines in a box, lit up one by one in a video. */
function block(b: Body, y0: number, y1: number, opt: { align: 'left' | 'center'; font: (s: number) => string; max: number; min: number }) {
  const { ctx, o, W, PAD } = b
  const width = W - 2 * PAD
  const { size, laid, h } = fit(
    ctx,
    o.lines.map((l) => l.text),
    opt.font,
    width,
    y1 - y0,
    opt.max,
    opt.min,
    1.26,
    0.4,
  )
  const lh = size * 1.26
  let y = y0 + Math.max(0, (y1 - y0 - h) / 2) + size * 0.98
  ctx.font = opt.font(size)
  ctx.textAlign = opt.align
  const x = opt.align === 'center' ? W / 2 : PAD
  laid.forEach((rows, i) => {
    ctx.globalAlpha = b.alpha(i)
    ctx.fillStyle = o.palette.ink
    for (const row of rows) {
      ctx.fillText(row, x, y)
      y += lh
    }
    // The line being sung: a bar that fills as it goes.
    if (b.now !== undefined && i === b.active) {
      ctx.globalAlpha = 0.9
      ctx.fillStyle = o.palette.accent
      const barW = Math.min(width, 260)
      const bx = opt.align === 'center' ? W / 2 - barW / 2 : PAD
      ctx.beginPath()
      ctx.roundRect(bx, y - lh + size * 0.42, barW * b.progress, 7, 4)
      ctx.fill()
    }
    y += size * 0.4
  })
  ctx.globalAlpha = 1
  ctx.textAlign = 'left'
}

function classic(b: Body) {
  const { ctx, o, top, bottom, PAD } = b
  const C = 132
  songRow(b, top, C)
  // A big quotation mark.
  ctx.fillStyle = o.palette.accent
  ctx.font = `900 220px ${SERIF}`
  ctx.globalAlpha = 0.95
  ctx.fillText('“', PAD - 10, top + C + 210)
  ctx.globalAlpha = 1
  block(b, top + C + 150, bottom, { align: 'left', font: (s) => `800 ${s}px ${FONT}`, max: b.story ? 96 : 88, min: 38 })
}

function vinyl(b: Body) {
  const { ctx, o, W, top, bottom, now } = b
  const R = b.story ? 330 : o.format === 'square' ? 190 : 235
  const cx = W / 2
  const cy = top + R
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = 60
  ctx.shadowOffsetY = 24
  ctx.fillStyle = '#121214'
  ctx.beginPath()
  ctx.arc(cx, cy, R, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  // Grooves.
  ctx.strokeStyle = 'rgba(255,255,255,0.055)'
  ctx.lineWidth = 2
  for (let r = R * 0.44; r < R * 0.97; r += 7) {
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  // Light on the vinyl (it stays put while the record turns).
  for (const a of typeof ctx.createConicGradient === 'function' ? [-0.9, 2.25] : []) {
    const sheen = ctx.createConicGradient(a, cx, cy)
    sheen.addColorStop(0, 'rgba(255,255,255,0)')
    sheen.addColorStop(0.06, 'rgba(255,255,255,0.13)')
    sheen.addColorStop(0.13, 'rgba(255,255,255,0)')
    sheen.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = sheen
    ctx.beginPath()
    ctx.arc(cx, cy, R * 0.98, 0, Math.PI * 2)
    ctx.fill()
  }
  // The label: the cover, turning at 33⅓.
  const L = R * 0.4
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(((now ?? 0) * Math.PI * 2 * 33.3) / 60)
  ctx.beginPath()
  ctx.arc(0, 0, L, 0, Math.PI * 2)
  ctx.clip()
  coverOr(ctx, o, -L, -L, L * 2, L * 2)
  ctx.restore()
  ctx.fillStyle = mix(o.palette.bg(o.songColor)[1], '#000', 0.3)
  ctx.beginPath()
  ctx.arc(cx, cy, 10, 0, Math.PI * 2)
  ctx.fill()

  const ty = cy + R + 78
  ctx.textAlign = 'center'
  ctx.fillStyle = o.palette.ink
  ctx.font = `800 48px ${FONT}`
  ctx.fillText(clip(ctx, o.track.title, W - 2 * b.PAD), cx, ty)
  ctx.font = `600 32px ${FONT}`
  ctx.fillStyle = o.palette.soft
  ctx.fillText(clip(ctx, o.artists, W - 2 * b.PAD), cx, ty + 48)
  ctx.textAlign = 'left'
  block(b, ty + 90, bottom, { align: 'center', font: (s) => `800 ${s}px ${FONT}`, max: b.story ? 80 : 66, min: 32 })
}

function chat(b: Body) {
  const { ctx, o, W, PAD, top, bottom, now } = b
  const p = o.palette
  // ---- header: the artist "typing" ----
  const A = 96
  ctx.save()
  ctx.beginPath()
  ctx.arc(PAD + A / 2, top + A / 2, A / 2, 0, Math.PI * 2)
  ctx.clip()
  coverOr(ctx, o, PAD, top, A, A)
  ctx.restore()
  ctx.fillStyle = '#3ddc84'
  ctx.beginPath()
  ctx.arc(PAD + A - 12, top + A - 12, 13, 0, Math.PI * 2)
  ctx.fill()
  const hx = PAD + A + 28
  ctx.fillStyle = p.ink
  ctx.font = `800 42px ${FONT}`
  ctx.fillText(clip(ctx, o.artists, W - hx - PAD), hx, top + 44)
  ctx.fillStyle = p.soft
  ctx.font = `600 30px ${FONT}`
  ctx.fillText(clip(ctx, `${o.labels.singing} • ${o.track.title}`, W - hx - PAD), hx, top + 86)
  ctx.fillStyle = p.ink
  ctx.globalAlpha = 0.12
  ctx.fillRect(PAD, top + A + 34, W - 2 * PAD, 2)
  ctx.globalAlpha = 1

  // ---- bubbles ----
  const y0 = top + A + 80
  const maxW = W - 2 * PAD - 90
  const padX = 38
  const padY = 26
  const gap = 20
  const shown = now === undefined ? o.lines.length : b.active + 1
  const texts = o.lines.map((l) => l.text)
  let size = b.story ? 66 : o.format === 'square' ? 52 : 60
  let laid: string[][] = []
  for (; size >= 28; size -= 2) {
    ctx.font = `600 ${size}px ${FONT}`
    laid = texts.map((t) => wrap(ctx, t, maxW - 2 * padX))
    const h = laid.reduce((n, rows) => n + rows.length * size * 1.3 + 2 * padY, 0) + gap * (laid.length - 1) + 90
    if (h <= bottom - y0) break
  }
  const lh = size * 1.3
  // Like a chat: the newest message sits at the bottom and pushes the others up.
  const next = o.lines[shown]
  const typing = now !== undefined && shown < o.lines.length && (next?.time === undefined || next.time - now < 1.6)
  const stack =
    laid.slice(0, shown).reduce((n, rows) => n + rows.length * lh + 2 * padY + gap, 0) + (typing ? 78 + gap : 0) - gap + 40
  let y = Math.max(y0, bottom - stack)
  ctx.font = `600 ${size}px ${FONT}`
  laid.forEach((rows, i) => {
    if (i >= shown) return
    const w = Math.max(...rows.map((r) => ctx.measureText(r).width)) + 2 * padX
    const h = rows.length * lh + 2 * padY
    // A bubble "pops" in when its line starts.
    const age = now !== undefined && o.lines[i].time !== undefined ? now - o.lines[i].time! : 9
    const k = Math.min(1, Math.max(0, age / 0.22))
    const s = 0.86 + 0.14 * k
    ctx.save()
    ctx.globalAlpha = k
    ctx.translate(PAD, y + h)
    ctx.scale(s, s)
    ctx.translate(-PAD, -(y + h))
    if (light(p)) {
      ctx.shadowColor = 'rgba(60,40,20,0.14)'
      ctx.shadowBlur = 24
      ctx.shadowOffsetY = 8
    }
    ctx.fillStyle = p.bubble
    ctx.beginPath()
    ctx.roundRect(PAD, y, w, h, [40, 40, 40, 12])
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = p.bubbleInk
    rows.forEach((r, j) => ctx.fillText(r, PAD + padX, y + padY + size * 0.98 + j * lh))
    // A heart on the last bubble.
    if (i === texts.length - 1 && (now === undefined || age > 1.2)) {
      ctx.fillStyle = p.bubble === '#fffaf1' ? '#fff' : mix(p.bg(o.songColor)[0], '#fff', 0.1)
      ctx.beginPath()
      ctx.arc(PAD + w - 14, y + h + 4, 30, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ff4d6d'
      heart(ctx, PAD + w - 14, y + h - 10, 30)
    }
    ctx.restore()
    y += h + gap
  })
  // "…" while the next line is about to come.
  if (typing) {
    const w = 140
    const h = 78
    ctx.fillStyle = p.bubble
    ctx.beginPath()
    ctx.roundRect(PAD, y, w, h, [40, 40, 40, 12])
    ctx.fill()
    for (let d = 0; d < 3; d++) {
      const bounce = Math.sin(now * 9 - d * 0.9) * 0.5 + 0.5
      ctx.fillStyle = p.bubbleInk
      ctx.globalAlpha = 0.35 + 0.5 * bounce
      ctx.beginPath()
      ctx.arc(PAD + 40 + d * 30, y + h / 2 - bounce * 6, 9, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
}

const light = (p: Palette) => p.ink !== '#fff'

function polaroid(b: Body) {
  const { ctx, o, W, top, bottom } = b
  const F = b.story ? 660 : o.format === 'square' ? 400 : 500
  const m = F * 0.065
  const photo = F - 2 * m
  const FH = m + photo + F * 0.2
  const fx = W / 2 - F / 2
  ctx.save()
  ctx.translate(W / 2, top + FH / 2)
  ctx.rotate(-0.055)
  ctx.translate(-W / 2, -(top + FH / 2))
  ctx.shadowColor = 'rgba(0,0,0,0.42)'
  ctx.shadowBlur = 50
  ctx.shadowOffsetY = 22
  ctx.fillStyle = '#fbf8f1'
  ctx.fillRect(fx, top, F, FH)
  ctx.shadowColor = 'transparent'
  coverOr(ctx, o, fx + m, top + m, photo, photo)
  ctx.fillStyle = '#2a2420'
  ctx.textAlign = 'center'
  ctx.font = `italic 700 ${Math.round(F * 0.068)}px ${SERIF}`
  ctx.fillText(clip(ctx, o.track.title, F - 2 * m), W / 2, top + m + photo + F * 0.125)
  // A strip of tape.
  ctx.fillStyle = 'rgba(255,255,255,0.5)'
  ctx.translate(W / 2, top)
  ctx.rotate(0.08)
  ctx.fillRect(-F * 0.18, -26, F * 0.36, 58)
  ctx.restore()
  ctx.textAlign = 'left'

  const y0 = top + FH + 70
  const by = bottom - 50
  block(b, y0, by, { align: 'center', font: (s) => `italic 700 ${s}px ${SERIF}`, max: b.story ? 76 : 64, min: 30 })
  ctx.textAlign = 'center'
  ctx.fillStyle = o.palette.soft
  ctx.font = `italic 500 34px ${SERIF}`
  ctx.fillText(clip(ctx, `— ${o.artists}`, W - 2 * b.PAD), W / 2, bottom)
  ctx.textAlign = 'left'
}

/** Spotifree at the bottom left; the QR code to the song at the bottom right. */
function footer(ctx: CanvasRenderingContext2D, o: CardInput, W: number, base: number, PAD: number) {
  const p = o.palette
  const Q = 150
  // ---- QR ----
  const mods = qrModules(o.link)
  const n = mods.length
  const qx = W - PAD - Q
  const qy = base - Q
  ctx.fillStyle = '#fff'
  ctx.beginPath()
  ctx.roundRect(qx - 12, qy - 12, Q + 24, Q + 24, 22)
  ctx.fill()
  const cell = Q / n
  ctx.fillStyle = '#16151d'
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mods[r][c]) ctx.fillRect(qx + c * cell, qy + r * cell, cell + 0.4, cell + 0.4)
  ctx.textAlign = 'right'
  ctx.fillStyle = p.ink
  ctx.font = `700 26px ${FONT}`
  ctx.fillText(o.labels.scan, qx - 36, base - 44)
  ctx.fillStyle = p.soft
  ctx.font = `600 24px ${FONT}`
  ctx.fillText(o.labels.moment, qx - 36, base - 10)
  ctx.textAlign = 'left'

  // ---- Spotifree ----
  const M = 56
  ctx.save()
  ctx.translate(PAD, base - M + 4)
  const tile = ctx.createLinearGradient(0, 0, M, M)
  tile.addColorStop(0.05, '#ffc35a')
  tile.addColorStop(0.95, '#ff5f3a')
  ctx.fillStyle = tile
  ctx.beginPath()
  ctx.roundRect(0, 0, M, M, M * 0.31)
  ctx.fill()
  ctx.scale(M / 32, M / 32)
  ctx.strokeStyle = '#1c120c'
  ctx.lineWidth = 3.4
  ctx.lineCap = 'round'
  ctx.stroke(new Path2D('M21.2 10.8A5.2 5.2 0 1 0 16 16a5.2 5.2 0 1 1-5.2 5.2'))
  ctx.restore()
  ctx.font = `800 44px ${FONT}`
  ctx.fillStyle = p.ink
  const wx = PAD + M + 18
  ctx.fillText('spoti', wx, base - 4)
  const fx = wx + ctx.measureText('spoti').width
  // "free" in the brand's amber → vermilion (in the ink on light cards, where it would fade).
  if (!light(p)) {
    const brand = ctx.createLinearGradient(fx, 0, fx + ctx.measureText('free').width, 0)
    brand.addColorStop(0, '#ffc35a')
    brand.addColorStop(1, '#ff5f3a')
    ctx.fillStyle = brand
  }
  ctx.fillText('free', fx, base - 4)
}

// ---------------------------------------------------------------- video

/** A video format this browser can record (MP4 first: Instagram, Facebook and Zalo all take it). */
export function videoType(): string | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement.prototype.captureStream !== 'function') return null
  const types = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ]
  return types.find((t) => MediaRecorder.isTypeSupported(t)) ?? null
}

/** Where the video starts and stops in the song: from just before the first line to the line after the last. */
export function videoRange(lines: CardLine[], after: number | undefined, duration: number) {
  const first = lines[0]?.time ?? 0
  const last = lines[lines.length - 1]?.time ?? first
  const from = Math.max(0, first - 0.8)
  let to = after ?? last + 5
  to = Math.min(to, from + 30, duration || Infinity)
  return { from, to: Math.max(to, from + 4) }
}

/**
 * Record the card with the song playing under it (silently: nothing comes out of the speakers). The words
 * light up as they're sung. Resolves with the video; rejects with an AbortError when cancelled.
 */
export async function recordCard(
  input: CardInput,
  src: string,
  from: number,
  to: number,
  onProgress: (k: number) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const mime = videoType()
  if (!mime) throw new Error('video')
  const canvas = document.createElement('canvas')
  const scale = 2 / 3
  paint(canvas, input, from, scale)
  const audio = new Audio()
  audio.crossOrigin = 'anonymous'
  audio.preload = 'auto'
  const ac = new AudioContext()
  try {
    audio.src = src
    await new Promise<void>((res, rej) => {
      audio.onloadedmetadata = () => res()
      audio.onerror = () => rej(new Error('audio'))
    })
    await new Promise<void>((res) => {
      audio.onseeked = () => res()
      audio.currentTime = from
    })
    const source = ac.createMediaElementSource(audio)
    const gain = ac.createGain()
    const dest = ac.createMediaStreamDestination()
    source.connect(gain).connect(dest)
    gain.gain.value = 0
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()])
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 160_000 })
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const stopped = new Promise<void>((res) => (rec.onstop = () => res()))
    await ac.resume()
    rec.start(250)
    await audio.play()
    await new Promise<void>((res) => {
      const tick = () => {
        const t = audio.currentTime
        if (signal.aborted || t >= to || audio.ended) return res()
        // Fade in and out, so it doesn't start or stop mid-note.
        gain.gain.value = Math.max(0, Math.min(1, (t - from) / 0.5, (to - t) / 0.7))
        paint(canvas, input, t, scale)
        onProgress((t - from) / (to - from))
        requestAnimationFrame(tick)
      }
      tick()
    })
    audio.pause()
    rec.stop()
    await stopped
    stream.getTracks().forEach((tr) => tr.stop())
    if (signal.aborted) throw new DOMException('cancelled', 'AbortError')
    return new Blob(chunks, { type: mime.split(';')[0] })
  } finally {
    audio.pause()
    audio.removeAttribute('src')
    void ac.close()
  }
}
