/**
 * Giao diện Kính lỏng, the live part:
 *
 * 1. Lenses. Every `.lens` or `.glass-btn` element bends what is behind it near
 *    its edges, like a thick piece of glass. Each one gets its own SVG filter: a
 *    displacement map drawn for its exact size and corner radius, used through
 *    `backdrop-filter: url(#…)`. Only Chromium (Chrome, Edge, the Windows app)
 *    can do this; elsewhere the glass is simply frosted.
 * 2. Light. The pointer (or finger) position is shared as --lx / --ly, so the
 *    rims and highlights of the glass catch the light where it is.
 */

const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
/** Chromium on a desktop or Android (Chrome on iPhone is Safari inside, it can't). */
export const canRefract = /Chrome\/|Edg\//.test(ua) && !/CriOS|EdgiOS|FxiOS|iPhone|iPad/.test(ua)

const SELECTOR = '.lens, .glass-btn'
/** Everything whose rim or highlight follows the pointer's light. */
const LIT = '.panel, .lens, .glass-btn, [data-reach], [data-scrolling]'
const SVG_NS = 'http://www.w3.org/2000/svg'

interface Lens {
  filter: SVGFilterElement
  image: SVGFEImageElement
  map: SVGFEDisplacementMapElement
  ro: ResizeObserver
  key: string
  timer?: ReturnType<typeof setTimeout>
}

const lenses = new Map<HTMLElement, Lens>()
const maps = new Map<string, string>()
let defs: SVGSVGElement | null = null
let next = 0

/**
 * The displacement map: neutral grey in the middle; within `bezel` px of the
 * edge, each pixel points inward, more strongly towards the rim, so the edge
 * shows what is a little further inside: the bend of a convex lens.
 */
function lensMap(w: number, h: number, r: number, bezel: number) {
  const key = `${w}x${h}r${r}b${bezel}`
  const hit = maps.get(key)
  if (hit) return hit
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const img = ctx.createImageData(w, h)
  const d = img.data
  const hw = w / 2
  const hh = h / 2
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const px = i + 0.5 - hw
      const py = j + 0.5 - hh
      // Signed distance to the rounded rectangle (negative inside).
      const ox = Math.abs(px) - (hw - r)
      const oy = Math.abs(py) - (hh - r)
      const sdf = Math.hypot(Math.max(ox, 0), Math.max(oy, 0)) + Math.min(Math.max(ox, oy), 0) - r
      const depth = -sdf
      let nx = 0
      let ny = 0
      let k = 0
      if (depth > 0 && depth < bezel) {
        if (ox > 0 && oy > 0) {
          const len = Math.hypot(ox, oy)
          nx = (ox / len) * Math.sign(px)
          ny = (oy / len) * Math.sign(py)
        } else if (ox > oy) nx = Math.sign(px)
        else ny = Math.sign(py)
        const t = 1 - depth / bezel
        k = t * t
      }
      const o = (j * w + i) * 4
      d[o] = Math.round(128 - nx * k * 127)
      d[o + 1] = Math.round(128 - ny * k * 127)
      d[o + 2] = 128
      d[o + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  const url = canvas.toDataURL()
  if (maps.size > 60) maps.clear()
  maps.set(key, url)
  return url
}

function ensureDefs() {
  if (defs?.isConnected) return defs
  defs = document.createElementNS(SVG_NS, 'svg')
  defs.setAttribute('width', '0')
  defs.setAttribute('height', '0')
  defs.setAttribute('aria-hidden', 'true')
  defs.style.position = 'absolute'
  defs.style.pointerEvents = 'none'
  document.body.appendChild(defs)
  return defs
}

function update(el: HTMLElement, lens: Lens) {
  const w = Math.min(1600, Math.round(el.offsetWidth))
  const h = Math.min(400, Math.round(el.offsetHeight))
  if (w < 8 || h < 8) return
  const radius = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2)
  const bezel = Math.max(6, Math.min(Number(el.dataset.bezel) || 18, h / 2.2, w / 2.2))
  const key = `${w}x${h}r${radius}b${bezel}`
  if (key === lens.key) return
  lens.key = key
  lens.image.setAttribute('width', String(w))
  lens.image.setAttribute('height', String(h))
  // Drawn at half size (the bend is smooth, the filter stretches it back): a quarter of the work.
  lens.image.setAttribute('href', lensMap(Math.ceil(w / 2), Math.ceil(h / 2), Math.round(radius / 2), Math.round(bezel / 2)))
  lens.map.setAttribute('scale', String(Math.round(bezel * 1.7)))
}

function attach(el: HTMLElement) {
  if (lenses.has(el)) return
  const id = `lg-lens-${++next}`
  const filter = document.createElementNS(SVG_NS, 'filter')
  filter.id = id
  filter.setAttribute('color-interpolation-filters', 'sRGB')
  const image = document.createElementNS(SVG_NS, 'feImage')
  image.setAttribute('x', '0')
  image.setAttribute('y', '0')
  image.setAttribute('preserveAspectRatio', 'none')
  image.setAttribute('result', 'map')
  const map = document.createElementNS(SVG_NS, 'feDisplacementMap')
  map.setAttribute('in', 'SourceGraphic')
  map.setAttribute('in2', 'map')
  map.setAttribute('xChannelSelector', 'R')
  map.setAttribute('yChannelSelector', 'G')
  filter.append(image, map)
  ensureDefs().appendChild(filter)
  // The first map right away; after that, only once a resize has settled (a window going full
  // screen resizes every lens at once: redrawing the maps mid-resize would make it stutter).
  const onResize = () => {
    clearTimeout(lens.timer)
    if (!lens.key) return update(el, lens)
    lens.timer = setTimeout(settle, 180)
  }
  // While the page is full screen (the full-screen player covers it), wait until it leaves.
  const settle = () => {
    if (document.fullscreenElement) lens.timer = setTimeout(settle, 400)
    else update(el, lens)
  }
  const lens: Lens = { filter, image, map, ro: new ResizeObserver(onResize), key: '' }
  lenses.set(el, lens)
  lens.ro.observe(el)
  el.style.setProperty('--lens', `url(#${id})`)
}

function detach(el: HTMLElement) {
  const lens = lenses.get(el)
  if (!lens) return
  lens.ro.disconnect()
  clearTimeout(lens.timer)
  lens.filter.remove()
  lenses.delete(el)
}

let queued = false
function scan() {
  queued = false
  for (const el of lenses.keys()) if (!el.isConnected) detach(el)
  document.querySelectorAll<HTMLElement>(SELECTOR).forEach(attach)
}

let started = false
/** Start the lenses and the pointer light (once, at boot). */
export function startLiquidGlass() {
  if (started || typeof document === 'undefined') return
  started = true
  const root = document.documentElement

  if (canRefract) {
    root.dataset.lens = ''
    new MutationObserver(() => {
      if (queued) return
      queued = true
      requestAnimationFrame(scan)
    }).observe(document.body, { childList: true, subtree: true })
    scan()
  }

  let frame = 0
  let x = 0
  let y = 0
  // The mouse, or a finger on a phone: the glass catches the light where you touch.
  const onPointer = (e: PointerEvent) => {
    if (root.dataset.theme !== 'liquid') return
    x = e.clientX
    y = e.clientY
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      // On each piece of glass, not the page: see --lx in index.css.
      for (const el of document.querySelectorAll<HTMLElement>(LIT)) {
        el.style.setProperty('--lx', `${x}px`)
        el.style.setProperty('--ly', `${y}px`)
      }
    })
  }
  window.addEventListener('pointermove', onPointer, { passive: true })
  window.addEventListener('pointerdown', onPointer, { passive: true })
}
