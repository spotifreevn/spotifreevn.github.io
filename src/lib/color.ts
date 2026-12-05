import { useEffect, useState } from 'react'
import type { CoverSpec } from '../types'

/**
 * Dominant color of a cover, used to tint page headers and the player like
 * Spotify does. Jamendo artwork is served with CORS headers, so the image can
 * be read through a canvas. Results are cached per URL.
 */
const cache = new Map<string, string>()
const pending = new Map<string, Promise<string>>()

const fallback = (spec: CoverSpec) => `hsl(${spec.hue} 45% 32%)`

function extract(url: string): Promise<string> {
  const hit = cache.get(url)
  if (hit) return Promise.resolve(hit)
  const inflight = pending.get(url)
  if (inflight) return inflight

  const p = new Promise<string>((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      try {
        const size = 24
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(img, 0, 0, size, size)
        const { data } = ctx.getImageData(0, 0, size, size)

        // Weighted average that favors saturated, mid-brightness pixels,
        // so a colorful cover doesn't come out as muddy grey.
        let r = 0, g = 0, b = 0, total = 0
        for (let i = 0; i < data.length; i += 4) {
          const R = data[i], G = data[i + 1], B = data[i + 2]
          const max = Math.max(R, G, B), min = Math.min(R, G, B)
          const sat = max === 0 ? 0 : (max - min) / max
          const light = (max + min) / 510
          const w = 0.15 + sat * 2 * (1 - Math.abs(light - 0.5) * 1.6)
          r += R * w
          g += G * w
          b += B * w
          total += w
        }
        resolve(toBackground(r / total, g / total, b / total))
      } catch (e) {
        reject(e)
      }
    }
    img.onerror = reject
    img.src = url
  })
    .then((c) => {
      cache.set(url, c)
      return c
    })
    .finally(() => pending.delete(url))

  pending.set(url, p)
  return p
}

/** Keep the hue, but clamp lightness/saturation so white text stays readable. */
function toBackground(r: number, g: number, b: number) {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  let h = 0
  const l = (max + min) / 2
  const d = max - min
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
  }
  h = Math.round(h * 60 + 360) % 360
  const sat = Math.round(Math.min(0.65, s) * 100)
  const light = Math.round(Math.min(0.36, Math.max(0.2, l * 0.7)) * 100)
  return `hsl(${h} ${sat}% ${light}%)`
}

/** Background color for a cover; starts with a fallback and updates once the artwork is analyzed. */
export function useCoverColor(spec: CoverSpec | undefined) {
  const url = spec?.image
  const [color, setColor] = useState(() => (url && cache.get(url)) || (spec ? fallback(spec) : '#2a2a2a'))

  useEffect(() => {
    if (!spec) return
    if (!url) {
      setColor(fallback(spec))
      return
    }
    let alive = true
    setColor(cache.get(url) ?? fallback(spec))
    extract(url)
      .then((c) => alive && setColor(c))
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, spec?.hue])

  return color
}
