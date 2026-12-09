/**
 * Mã Spotifree: a song, album or artist as a row of bars that the app's own scanner reads with the camera
 * (or from a picture). Not a QR code: phone cameras don't read it, Spotifree does.
 *
 * What's in it (60 bits): the kind (2 bits), a version (2 bits, 0), the first 40 bits of the item's id
 * (enough to tell every song in the catalog apart: the catalog is in the app, so no server is asked) and
 * a CRC-16 to catch misreadings. The bits are mixed with a fixed pattern (so the bars look like a sound
 * wave, not a flat line), cut in 20 groups of 3 and each group drawn as a bar of one of 8 heights (in Gray
 * code: a bar read one step too short or too tall is one wrong bit). Three full-height bars (first,
 * middle, last) tell the scanner how tall "full" is, even when the code is seen at an angle.
 */
import { albumById, artistById, catalogTrackById } from '../data/catalog'

export type CodeKind = 'track' | 'album' | 'artist'
const KINDS: CodeKind[] = ['track', 'album', 'artist']

/** 23 bars: the full-height guides at 0, 11 and 22, the data in between. */
export const BARS = 23
const GUIDES = [0, 11, 22]
const DATA = Array.from({ length: BARS }, (_, i) => i).filter((i) => !GUIDES.includes(i))
/** The shortest bar, as a share of the full height. */
export const MIN_RATIO = 0.22

export interface CodeTarget {
  kind: CodeKind
  /** The first 10 hex digits of the item's uuid. */
  hex: string
}

/** What a catalog id ("db-…", "db-al-…", "db-ar-…") codes to; null for things without a code (your own files…). */
export function codeTarget(id: string): CodeTarget | null {
  const m = /^db-(al-|ar-)?([0-9a-f-]{36})$/i.exec(id)
  if (!m) return null
  const kind: CodeKind = m[1] === 'al-' ? 'album' : m[1] === 'ar-' ? 'artist' : 'track'
  return { kind, hex: m[2].replace(/-/g, '').slice(0, 10).toLowerCase() }
}

/** The catalog id for a scanned code, if that song/album/artist is (still) on Spotifree. */
export function resolveCode(c: CodeTarget): string | null {
  const ids = c.kind === 'track' ? Object.keys(catalogTrackById) : Object.keys(c.kind === 'album' ? albumById : artistById)
  const hits = ids.filter((id) => {
    const t = codeTarget(id)
    return t?.kind === c.kind && t.hex === c.hex
  })
  return hits.length === 1 ? hits[0] : null
}

/** The page of a catalog id. */
export const codePath = (kind: CodeKind, id: string) =>
  kind === 'track' ? `/track/${encodeURIComponent(id)}` : kind === 'album' ? `/album/${id}` : `/artist/${id}`

// ---- Bits ----

function crc16(bits: number[]) {
  let crc = 0xffff
  for (const b of bits) {
    const top = ((crc >> 15) & 1) ^ b
    crc = (crc << 1) & 0xffff
    if (top) crc ^= 0x1021
  }
  return crc
}

/** The fixed pattern the bits are mixed with (the same every time). */
const WHITEN = (() => {
  let x = 0x9e3779b9 >>> 0
  return Array.from({ length: 60 }, () => {
    x ^= x << 13
    x >>>= 0
    x ^= x >>> 17
    x ^= x << 5
    x >>>= 0
    return x & 1
  })
})()

const toBits = (n: number, len: number) => Array.from({ length: len }, (_, i) => (n >>> (len - 1 - i)) & 1)
const gray = (l: number) => l ^ (l >> 1)
const ungray = (g: number) => {
  let l = 0
  for (let x = g; x; x >>= 1) l ^= x
  return l
}

/** The height of each bar, 0 (shortest) to 7 (full). */
export function codeLevels(c: CodeTarget): number[] {
  const head = [...toBits(KINDS.indexOf(c.kind), 2), 0, 0, ...[...c.hex].flatMap((h) => toBits(parseInt(h, 16), 4))]
  const bits = [...head, ...toBits(crc16(head), 16)].map((b, i) => b ^ WHITEN[i])
  const levels = new Array<number>(BARS).fill(7)
  DATA.forEach((bar, k) => (levels[bar] = ungray((bits[k * 3] << 2) | (bits[k * 3 + 1] << 1) | bits[k * 3 + 2])))
  return levels
}

/** Bar levels read back into a code; null when they don't check out. */
function fromLevels(levels: number[]): CodeTarget | null {
  const bits = DATA.flatMap((bar) => toBits(gray(levels[bar]), 3)).map((b, i) => b ^ WHITEN[i])
  const head = bits.slice(0, 44)
  if (bits[2] || bits[3]) return null
  const kind = KINDS[(bits[0] << 1) | bits[1]]
  if (!kind) return null
  const crc = bits.slice(44).reduce((n, b) => (n << 1) | b, 0)
  if (crc !== crc16(head)) return null
  let hex = ''
  for (let i = 4; i < 44; i += 4) hex += ((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]).toString(16)
  return { kind, hex }
}

// ---- Drawing ----

/** Layout of the code, in its own units (an SVG viewBox). */
export const CODE_LAYOUT = { width: 586, height: 150, pad: 32, logo: 90, gap: 26, bar: 10, pitch: 18, full: 90 }

/** The bars as rectangles (x, y, width, height) in CODE_LAYOUT units. */
export function codeBars(levels: number[]) {
  const { pad, logo, gap, bar, pitch, full, height } = CODE_LAYOUT
  return levels.map((l, i) => {
    const h = full * (MIN_RATIO + ((1 - MIN_RATIO) * l) / 7)
    return { x: pad + logo + gap + i * pitch, y: (height - h) / 2, w: bar, h }
  })
}

/** The whole code as an SVG document: `bg` behind, `ink` for the logo and the bars. */
export function codeSvg(c: CodeTarget, { bg = 'url(#sfc-bg)', ink = '#17110c' }: { bg?: string; ink?: string } = {}) {
  const { width, height, pad, logo } = CODE_LAYOUT
  const bars = codeBars(codeLevels(c))
    .map((b) => `<rect x="${b.x}" y="${b.y.toFixed(2)}" width="${b.w}" height="${b.h.toFixed(2)}" rx="3" fill="${ink}"/>`)
    .join('')
  const ly = (height - logo) / 2
  const s = logo / 32
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">` +
    `<defs><linearGradient id="sfc-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffc35a"/><stop offset="1" stop-color="#ff7a45"/></linearGradient></defs>` +
    `<rect width="${width}" height="${height}" rx="24" fill="${bg}"/>` +
    `<rect x="${pad}" y="${ly}" width="${logo}" height="${logo}" rx="${logo * 0.31}" fill="${ink}"/>` +
    `<path transform="translate(${pad} ${ly}) scale(${s})" d="M21.2 10.8A5.2 5.2 0 1 0 16 16a5.2 5.2 0 1 1-5.2 5.2" fill="none" stroke="#ffb547" stroke-width="3.4" stroke-linecap="round"/>` +
    bars +
    `</svg>`
  )
}

// ---- Reading ----

interface Blob {
  n: number
  cx: number
  cy: number
  /** Length and width (from the spread of its pixels: the same at any angle). */
  len: number
  wid: number
}

/**
 * How to tell ink from background. `k`: compared with the area around, ink is at least this much darker
 * (or lighter); a higher k keeps only the cores of the bars (they run together when the picture is blurred).
 * Without k: one level for the whole picture.
 */
type Mode = { dark: boolean; k?: number }
const MODES: Mode[] = [
  { dark: true, k: 0.2 },
  { dark: false, k: 0.2 },
  { dark: true, k: 0.42 },
  { dark: false, k: 0.42 },
  { dark: true },
  { dark: false },
]

/** Light or dark marks on the other: per pixel, true where there's ink. */
function threshold(g: Uint8Array, w: number, h: number, { dark, k }: Mode): Uint8Array {
  const out = new Uint8Array(w * h)
  if (k !== undefined) {
    // Against the average of the area around (copes with shade and uneven light).
    const r = Math.max(8, Math.round(Math.min(w, h) / 8))
    const sum = new Float64Array((w + 1) * (h + 1))
    for (let y = 0; y < h; y++) {
      let row = 0
      for (let x = 0; x < w; x++) {
        row += g[y * w + x]
        sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row
      }
    }
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - r)
      const y1 = Math.min(h, y + r + 1)
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - r)
        const x1 = Math.min(w, x + r + 1)
        const mean =
          (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0))
        const v = g[y * w + x]
        // By ratio, not by a fixed step: a light card on a white table stays background at its edges.
        out[y * w + x] = dark ? (v < mean * (1 - k) - 4 ? 1 : 0) : 255 - v < (255 - mean) * (1 - k) - 4 ? 1 : 0
      }
    }
    return out
  }
  // One level for the whole picture (Otsu).
  const hist = new Array<number>(256).fill(0)
  for (const v of g) hist[v]++
  const total = g.length
  let sumAll = 0
  for (let i = 0; i < 256; i++) sumAll += i * hist[i]
  let best = 0
  let level = 128
  let wB = 0
  let sumB = 0
  for (let i = 0; i < 256; i++) {
    wB += hist[i]
    if (!wB || wB === total) continue
    sumB += i * hist[i]
    const mB = sumB / wB
    const mF = (sumAll - sumB) / (total - wB)
    const between = wB * (total - wB) * (mB - mF) ** 2
    if (between > best) {
      best = between
      level = i
    }
  }
  for (let i = 0; i < total; i++) out[i] = dark ? (g[i] <= level ? 1 : 0) : g[i] > level ? 1 : 0
  return out
}

/** The separate marks of a black-and-white picture, with their size and shape. */
function blobs(bin: Uint8Array, w: number, h: number): Blob[] {
  const label = new Int32Array(w * h)
  const parent: number[] = [0]
  const find = (a: number) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]]
    return a
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!bin[i]) continue
      const up = y ? label[i - w] : 0
      const left = x ? label[i - 1] : 0
      if (!up && !left) {
        parent.push(parent.length)
        label[i] = parent.length - 1
      } else if (up && left) {
        const a = find(up)
        const b = find(left)
        label[i] = Math.min(a, b)
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b)
      } else label[i] = up || left
    }
  const acc = new Map<number, number[]>()
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = label[y * w + x]
      if (!l) continue
      const r = find(l)
      let a = acc.get(r)
      if (!a) acc.set(r, (a = [0, 0, 0, 0, 0, 0]))
      a[0]++
      a[1] += x
      a[2] += y
      a[3] += x * x
      a[4] += y * y
      a[5] += x * y
    }
  const out: Blob[] = []
  for (const [n, sx, sy, sxx, syy, sxy] of acc.values()) {
    if (n < 6) continue
    const cx = sx / n
    const cy = sy / n
    const a = sxx / n - cx * cx + 1 / 12
    const c = syy / n - cy * cy + 1 / 12
    const b = sxy / n - cx * cy
    const mid = (a + c) / 2
    const spread = Math.sqrt(((a - c) / 2) ** 2 + b * b)
    out.push({ n, cx, cy, len: Math.sqrt(12 * (mid + spread)), wid: Math.sqrt(12 * Math.max(0, mid - spread)) })
  }
  return out
}

/** Rows of evenly spaced, equally wide marks on one line: maybe a code's bars. */
function rows(all: Blob[]): Blob[][] {
  const bars = all
    .filter((b) => b.wid >= 1 && b.len >= 2.5 && b.len / b.wid >= 0.9 && b.n / (b.len * b.wid) > 0.55)
    .sort((a, b) => a.cx - b.cx)
  const found: Blob[][] = []
  const used = new Set<Blob>()
  const like = (a: Blob, b: Blob) => a.wid / b.wid < 1.8 && b.wid / a.wid < 1.8
  const near = (from: Blob, dx: number, dy: number, list: Blob[]) => {
    const px = from.cx + dx
    const py = from.cy + dy
    const step = Math.hypot(dx, dy)
    let best: Blob | null = null
    let bestD = step * 0.3
    for (const b of list) {
      const d = Math.hypot(b.cx - px, b.cy - py)
      if (d < bestD && like(b, from)) {
        best = b
        bestD = d
      }
    }
    return best
  }
  for (let i = 0; i < bars.length && found.length < 40; i++) {
    const a = bars[i]
    if (used.has(a)) continue
    for (let j = i + 1; j < Math.min(bars.length, i + 8); j++) {
      const b = bars[j]
      const dx = b.cx - a.cx
      const dy = b.cy - a.cy
      const step = Math.hypot(dx, dy)
      if (!like(a, b) || step < a.wid * 1.2 || step > a.wid * 6 || Math.abs(dy) > dx) continue
      const chain = [a, b]
      let vx = dx
      let vy = dy
      for (let k = 0; k < BARS + 4; k++) {
        const next = near(chain[chain.length - 1], vx, vy, bars)
        if (!next || chain.includes(next)) break
        chain.push(next)
        vx = (next.cx - chain[0].cx) / (chain.length - 1)
        vy = (next.cy - chain[0].cy) / (chain.length - 1)
      }
      for (let k = 0; k < 4; k++) {
        const prev = near(chain[0], -vx, -vy, bars)
        if (!prev || chain.includes(prev)) break
        chain.unshift(prev)
      }
      if (chain.length >= BARS) {
        found.push(chain)
        chain.forEach((c) => used.add(c))
        break
      }
    }
  }
  return found
}

/** Read 23 bars (in order): the code, trying the likeliest readings of the bars in between two heights. */
function readBars(bars: Blob[]): CodeTarget | null {
  const g = GUIDES.map((i) => bars[i].len)
  const guide = (i: number) => (i <= 11 ? g[0] + ((g[1] - g[0]) * i) / 11 : g[1] + ((g[2] - g[1]) * (i - 11)) / 11)
  // The guides are the tallest bars: anything much taller isn't this code.
  if (bars.some((b, i) => b.len > guide(i) * 1.25)) return null
  if (Math.max(...g) > Math.min(...g) * 1.6) return null
  const est = DATA.map((i) => Math.max(-0.4, Math.min(7.4, ((bars[i].len / guide(i) - MIN_RATIO) / (1 - MIN_RATIO)) * 7)))
  const base = est.map((f) => Math.max(0, Math.min(7, Math.round(f))))
  // The bars closest to between two heights, and the other height they could be.
  const unsure = est
    .map((f, k) => ({ k, alt: f > base[k] ? base[k] + 1 : base[k] - 1, cost: 0.5 - Math.abs(f - base[k]) }))
    .filter((u) => u.alt >= 0 && u.alt <= 7)
    .sort((a, b) => a.cost - b.cost)
    .slice(0, 8)
  const tries = Array.from({ length: 1 << unsure.length }, (_, m) => m).sort((a, b) => {
    const c = (m: number) => unsure.reduce((s, u, i) => s + (m & (1 << i) ? 0.5 - u.cost : 0), 0)
    return c(a) - c(b)
  })
  for (const m of tries) {
    const levels = new Array<number>(BARS).fill(7)
    DATA.forEach((bar, k) => (levels[bar] = base[k]))
    unsure.forEach((u, i) => m & (1 << i) && (levels[DATA[u.k]] = u.alt))
    const c = fromLevels(levels)
    if (c) return c
  }
  return null
}

/** Each pixel averaged with its 8 neighbours. */
function smooth(g: Uint8Array, w: number, h: number) {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let sum = 0
      let n = 0
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const yy = y + dy
          const xx = x + dx
          if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue
          sum += g[yy * w + xx]
          n++
        }
      out[y * w + x] = sum / n
    }
  return out
}

/** Grey levels of a picture (RGBA, as from a canvas). */
export function toGray(data: Uint8ClampedArray, w: number, h: number) {
  const g = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) g[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8
  return g
}

/** Every Spotifree code found in a picture (grey levels, `w` × `h`). */
export function readCodes(gray: Uint8Array, w: number, h: number): CodeTarget[] {
  const out: CodeTarget[] = []
  // Smoothed first (camera grain would break the bars into specks), then as is (tiny codes, bars 2 px wide).
  for (const g of [smooth(gray, w, h), gray])
    for (const mode of MODES) {
      if (out.length) break
      for (const chain of rows(blobs(threshold(g, w, h, mode), w, h))) {
        for (let s = 0; s + BARS <= chain.length; s++) {
          const bars = chain.slice(s, s + BARS)
          // Upside down, the bars come in the other order.
          const c = readBars(bars) ?? readBars([...bars].reverse())
          if (c && !out.some((o) => o.kind === c.kind && o.hex === c.hex)) out.push(c)
        }
      }
    }
  return out
}
