/**
 * Music analysis, off the main thread: tempo, key, energy, and where the music
 * really starts, ends and fades out. Input is mono PCM at a low sample rate
 * (see analysis.ts); everything here is plain DSP, no libraries.
 */

export interface AnalysisResult {
  bpm: number
  /** 0–11: C, C#, D … B major; 12–23: the same roots, minor. */
  key: number
  /** 0–1: how clearly the key stood out (0 = a guess). */
  keyConf: number
  /** 0–1: loudness and drive of the song. */
  energy: number
  /** Seconds: first sound, last sound, and where the closing fade-out starts. */
  start: number
  end: number
  outro: number
  /** Average loudness of the song body (dB, RMS), to play songs equally loud. Missing in older analyses. */
  db?: number
}

// ---------- FFT (radix-2, in place) ----------

const ffts = new Map<number, (re: Float64Array, im: Float64Array) => void>()
function fft(n: number) {
  let f = ffts.get(n)
  if (f) return f
  const levels = Math.log2(n)
  const rev = new Uint32Array(n)
  for (let i = 0; i < n; i++) {
    let r = 0
    for (let j = 0, x = i; j < levels; j++, x >>= 1) r = (r << 1) | (x & 1)
    rev[i] = r
  }
  const cos = new Float64Array(n / 2)
  const sin = new Float64Array(n / 2)
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n)
    sin[i] = Math.sin((2 * Math.PI * i) / n)
  }
  f = (re, im) => {
    for (let i = 0; i < n; i++) {
      const j = rev[i]
      if (j > i) {
        let t = re[i]
        re[i] = re[j]
        re[j] = t
        t = im[i]
        im[i] = im[j]
        im[j] = t
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1
      const step = n / size
      for (let i = 0; i < n; i += size) {
        for (let j = 0; j < half; j++) {
          const a = i + j
          const b = a + half
          const k = j * step
          const tr = re[b] * cos[k] + im[b] * sin[k]
          const ti = im[b] * cos[k] - re[b] * sin[k]
          re[b] = re[a] - tr
          im[b] = im[a] - ti
          re[a] += tr
          im[a] += ti
        }
      }
    }
  }
  ffts.set(n, f)
  return f
}

const hann = (n: number) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)))

/** Magnitude spectra of frames of `x`, one callback per frame (bins 0..n/2). */
function stft(x: Float32Array, from: number, to: number, n: number, hop: number, each: (mag: Float64Array, frame: number) => void) {
  const w = hann(n)
  const run = fft(n)
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  const mag = new Float64Array(n / 2 + 1)
  let frame = 0
  for (let s = from; s + n <= to; s += hop, frame++) {
    for (let i = 0; i < n; i++) {
      re[i] = x[s + i] * w[i]
      im[i] = 0
    }
    run(re, im)
    for (let k = 0; k <= n / 2; k++) mag[k] = Math.hypot(re[k], im[k])
    each(mag, frame)
  }
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))

function percentile(values: ArrayLike<number>, p: number) {
  const a = Array.from(values).sort((x, y) => x - y)
  return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : 0
}

// ---------- loudness: start, end, outro, energy ----------

function loudness(x: Float32Array, sr: number) {
  const hop = 256
  const win = 512
  const n = Math.max(0, Math.floor((x.length - win) / hop) + 1)
  const db = new Float64Array(n)
  for (let f = 0; f < n; f++) {
    let sum = 0
    for (let i = f * hop, e = i + win; i < e; i++) sum += x[i] * x[i]
    db[f] = 10 * Math.log10(sum / win + 1e-12)
  }
  const fps = sr / hop
  const peak = percentile(db, 0.95)
  const floor = Math.max(peak - 38, -70)
  let first = 0
  while (first < n && db[first] < floor) first++
  let last = n - 1
  while (last > first && db[last] < floor) last--
  const start = Math.max(0, first / fps - 0.05)
  const end = Math.min(x.length / sr, (last * hop + win) / sr)

  // A centred 2-second average, to find where the closing fade-out begins.
  const half = Math.round(fps)
  const prefix = new Float64Array(n + 1)
  for (let f = 0; f < n; f++) prefix[f + 1] = prefix[f] + db[f]
  const smooth = new Float64Array(n)
  for (let f = 0; f < n; f++) {
    const lo = Math.max(0, f - half)
    const hi = Math.min(n, f + half + 1)
    smooth[f] = (prefix[hi] - prefix[lo]) / (hi - lo)
  }
  const body = smooth.slice(first, last + 1)
  const typical = percentile(body, 0.5)
  let o = last
  while (o > first && smooth[o] < typical - 4) o--
  const outro = clamp(o / fps, Math.max(start, end - 30), end)

  // Energy: average loudness of the song body, -28 dB (soft) to -9 dB (loud).
  let lin = 0
  for (let f = first; f <= last; f++) lin += 10 ** (db[f] / 10)
  const bodyDb = 10 * Math.log10(lin / Math.max(1, last - first + 1) + 1e-12)
  return { start, end, outro, bodyDb, loud: clamp((bodyDb + 28) / 19) }
}

// ---------- tempo ----------

function tempo(x: Float32Array, sr: number, from: number, to: number) {
  // At most 150 s from the middle of the song: plenty for a steady estimate.
  const maxLen = Math.floor(sr * 150)
  if (to - from > maxLen) {
    const mid = (from + to) >> 1
    from = mid - (maxLen >> 1)
    to = from + maxLen
  }
  const n = 512
  const hop = 128
  const fps = sr / hop
  const top = Math.floor((4000 / sr) * n)
  const flux: number[] = []
  let prev: Float64Array | null = null
  stft(x, from, to, n, hop, (mag) => {
    const cur = new Float64Array(top)
    let f = 0
    for (let k = 1; k < top; k++) {
      cur[k] = Math.log1p(100 * mag[k])
      if (prev) f += Math.max(0, cur[k] - prev[k])
    }
    flux.push(f)
    prev = cur
  })
  // Onsets stand out from their surroundings: subtract a local average.
  const m = flux.length
  const w = Math.round(fps * 0.5)
  const onset = new Float64Array(m)
  let acc = 0
  for (let i = 0; i < m; i++) {
    acc += flux[i]
    if (i >= w) acc -= flux[i - w]
    onset[i] = Math.max(0, flux[i] - acc / Math.min(i + 1, w))
  }
  const rate = onset.reduce((s, v) => s + v, 0) / Math.max(1, m)

  const lagOf = (bpm: number) => (60 * fps) / bpm
  const minLag = Math.floor(lagOf(200))
  const maxLag = Math.ceil(lagOf(60))
  const acf = new Float64Array(maxLag * 4 + 2)
  for (let l = minLag; l < acf.length && l < m; l++) {
    let s = 0
    for (let i = 0; i + l < m; i++) s += onset[i] * onset[i + l]
    acf[l] = s / (m - l)
  }
  let best = minLag
  let bestScore = -Infinity
  for (let l = minLag; l <= maxLag; l++) {
    const bpm = (60 * fps) / l
    // Most pop songs sit around 90–130 BPM: favour that octave, and reward lags whose multiples also line up.
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.8) ** 2)
    const score = (acf[l] + 0.5 * (acf[2 * l] ?? 0) + 0.25 * (acf[4 * l] ?? 0)) * prior
    if (score > bestScore) {
      bestScore = score
      best = l
    }
  }
  // Parabolic interpolation around the peak for sub-frame precision.
  const a = acf[best - 1] ?? acf[best]
  const b = acf[best]
  const c = acf[best + 1] ?? acf[best]
  const shift = a - 2 * b + c !== 0 ? (0.5 * (a - c)) / (a - 2 * b + c) : 0
  let bpm = (60 * fps) / (best + clamp(shift, -0.5, 0.5))
  while (bpm < 70) bpm *= 2
  while (bpm > 180) bpm /= 2
  return { bpm: Math.round(bpm), rate }
}

// ---------- key ----------

// Krumhansl–Kessler key profiles.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

function correlation(x: number[], y: number[]) {
  const mx = x.reduce((s, v) => s + v, 0) / x.length
  const my = y.reduce((s, v) => s + v, 0) / y.length
  let num = 0
  let dx = 0
  let dy = 0
  for (let i = 0; i < x.length; i++) {
    num += (x[i] - mx) * (y[i] - my)
    dx += (x[i] - mx) ** 2
    dy += (y[i] - my) ** 2
  }
  return num / Math.sqrt(dx * dy || 1)
}

function key(x: Float32Array, sr: number, from: number, to: number) {
  const n = 4096
  // Notes from G2 (~98 Hz) to B6 (~1976 Hz). Each note's level is the average over its own bins,
  // so low notes (few bins each) and high notes (many) weigh the same.
  const LO = 43
  const HI = 95
  const noteOf = new Int16Array(n / 2 + 1).fill(-1)
  const count = new Float64Array(HI + 1)
  for (let k = 1; k <= n / 2; k++) {
    const m = Math.round(12 * Math.log2((k * sr) / n / 440) + 69)
    if (m < LO || m > HI) continue
    noteOf[k] = m
    count[m]++
  }
  const chroma = new Array(12).fill(0)
  const level = new Float64Array(HI + 1)
  stft(x, from, to, n, n, (mag) => {
    level.fill(0)
    for (let k = 1; k <= n / 2; k++) if (noteOf[k] >= 0) level[noteOf[k]] += mag[k] * mag[k]
    const frame = new Array(12).fill(0)
    let total = 0
    for (let m = LO; m <= HI; m++) {
      if (!count[m]) continue
      const v = Math.sqrt(level[m] / count[m])
      // Keep what stands above the neighbouring notes (tones), not broadband noise (drums, breath).
      let around = 0
      let c = 0
      for (let j = Math.max(LO, m - 6); j <= Math.min(HI, m + 6); j++) {
        if (j === m || !count[j]) continue
        around += Math.sqrt(level[j] / count[j])
        c++
      }
      const tone = Math.max(0, v - (c ? around / c : 0))
      frame[m % 12] += tone
      total += tone
    }
    if (total <= 0) return
    // Each frame counts the same: a loud chorus doesn't drown out the verses.
    for (let i = 0; i < 12; i++) chroma[i] += frame[i] / total
  })
  const scores: number[] = []
  for (let r = 0; r < 12; r++)
    scores.push(
      correlation(
        chroma,
        MAJOR.map((_, i) => MAJOR[(i - r + 12) % 12]),
      ),
    )
  for (let r = 0; r < 12; r++)
    scores.push(
      correlation(
        chroma,
        MINOR.map((_, i) => MINOR[(i - r + 12) % 12]),
      ),
    )
  const order = scores.map((v, i) => [v, i]).sort((p, q) => q[0] - p[0])
  return { key: order[0][1], keyConf: clamp((order[0][0] - order[1][0]) * 8) }
}

export function analyse(x: Float32Array, sr: number): AnalysisResult {
  const { start, end, outro, bodyDb, loud } = loudness(x, sr)
  const from = Math.floor(start * sr)
  const to = Math.max(from + 1, Math.floor(end * sr))
  const t = tempo(x, sr, from, to)
  const k = key(x, sr, from, to)
  // Energy: mostly loudness, plus how busy the rhythm is.
  const drive = clamp(t.rate / 6)
  const r2 = (v: number) => Math.round(v * 100) / 100
  return {
    bpm: t.bpm,
    key: k.key,
    keyConf: r2(k.keyConf),
    energy: r2(0.75 * loud + 0.25 * drive),
    start: r2(start),
    end: r2(end),
    outro: r2(outro),
    db: Math.round(bodyDb * 10) / 10,
  }
}

// Only inside the worker (not when imported elsewhere, e.g. by tests).
if (typeof window === 'undefined' && typeof self !== 'undefined')
  self.onmessage = (e: MessageEvent<{ id: number; samples: Float32Array; sr: number }>) => {
    const { id, samples, sr } = e.data
    try {
      postMessage({ id, result: analyse(samples, sr) })
    } catch (err) {
      postMessage({ id, error: String(err) })
    }
  }
