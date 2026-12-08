import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Track } from '../types'
import type { AnalysisResult } from './analysis.worker'
import AnalysisWorker from './analysis.worker?worker&inline'
import { t } from './i18n'

/**
 * Smart transitions, part 1: what each song sounds like. Tempo, key (on the
 * Camelot wheel DJs use for harmonic mixing), energy, and where the music really
 * starts, ends and fades out. Studio stores it with the song (songs.analysis);
 * players fill in songs that don't have it yet, on this device.
 */

export type SongAnalysis = AnalysisResult & { v: 1 }

/** Sample rate for analysis: enough for pitch up to ~2 kHz and for rhythm, and light to process. */
const SR = 11025

// ---------- analysing ----------

let worker: Worker | null = null
let nextId = 0
const waiting = new Map<number, { ok: (r: AnalysisResult) => void; fail: (e: Error) => void }>()
function getWorker() {
  if (worker) return worker
  worker = new AnalysisWorker()
  worker.onmessage = (e: MessageEvent<{ id: number; result?: AnalysisResult; error?: string }>) => {
    const w = waiting.get(e.data.id)
    waiting.delete(e.data.id)
    if (!w) return
    if (e.data.result) w.ok(e.data.result)
    else w.fail(new Error(e.data.error ?? t('Phân tích thất bại')))
  }
  return worker
}

/** Decode a song to mono PCM at SR. */
async function decode(data: ArrayBuffer) {
  const Offline =
    window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext
  let ctx: OfflineAudioContext
  try {
    ctx = new Offline(1, 1, SR)
  } catch {
    ctx = new Offline(1, 1, 44100) // older engines only take common rates
  }
  const buf = await ctx.decodeAudioData(data)
  const len = buf.length
  const mono = new Float32Array(len)
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c)
    for (let i = 0; i < len; i++) mono[i] += ch[i] / buf.numberOfChannels
  }
  if (buf.sampleRate === SR) return mono
  // Average down to SR (the decoder already low-passes, so this is enough for analysis).
  const ratio = buf.sampleRate / SR
  const out = new Float32Array(Math.floor(len / ratio))
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio)
    const b = Math.min(len, Math.floor((i + 1) * ratio))
    let s = 0
    for (let j = a; j < b; j++) s += mono[j]
    out[i] = s / Math.max(1, b - a)
  }
  return out
}

/** Analyse audio (a URL or the file itself). Throws if it can't be downloaded or decoded. */
export async function analyseAudio(source: string | Blob): Promise<SongAnalysis> {
  const data = typeof source === 'string' ? await (await fetch(source)).arrayBuffer() : await source.arrayBuffer()
  const samples = await decode(data)
  const result = await new Promise<AnalysisResult>((ok, fail) => {
    const id = ++nextId
    waiting.set(id, { ok, fail })
    getWorker().postMessage({ id, samples, sr: SR }, [samples.buffer])
  })
  return { v: 1, ...result }
}

// ---------- what's known, per song ----------

/** Songs analysed on this device (for songs Studio hasn't analysed yet). */
export const useAnalysisCache = create<{ byId: Record<string, SongAnalysis> }>()(
  persist(() => ({ byId: {} }), { name: 'spotifree-analysis' }),
)

export const isAnalysis = (a: unknown): a is SongAnalysis =>
  !!a && typeof a === 'object' && (a as SongAnalysis).v === 1 && typeof (a as SongAnalysis).bpm === 'number'

export function analysisOf(tk: Track | undefined): SongAnalysis | undefined {
  if (!tk) return undefined
  const stored = tk.analysis
  const here = useAnalysisCache.getState().byId[tk.id]
  // An analysis made here after an older stored one (without loudness) is the more complete.
  return stored?.db !== undefined ? stored : (here ?? stored)
}

/** Nothing known about the song yet, or only an older analysis without its loudness. */
export const needsAnalysis = (tk: Track | undefined) => !!tk?.src && analysisOf(tk)?.db === undefined

const busy = new Set<string>()
/** Analyse a song in the background if nothing is known about it yet (one at a time, never twice). */
export async function ensureAnalysis(tk: Track | undefined) {
  if (!tk?.src || !needsAnalysis(tk) || busy.has(tk.id) || busy.size) return
  busy.add(tk.id)
  try {
    const a = await analyseAudio(tk.src)
    useAnalysisCache.setState((s) => ({ byId: { ...s.byId, [tk.id]: a } }))
  } catch {
    // Not reachable or not decodable here: transitions just work without it.
  } finally {
    busy.delete(tk.id)
  }
}

// ---------- music theory ----------

const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

/** "Am", "F#", "Ebm" */
export const keyName = (key: number) => NOTES[key % 12] + (key >= 12 ? 'm' : '')

/** Position on the Camelot wheel: 1–12 and A (minor) or B (major). */
export function camelot(key: number) {
  const minor = key >= 12
  const root = key % 12
  const major = minor ? (root + 3) % 12 : root // a minor key shares its number with its relative major
  return { n: ((major * 7 + 7) % 12) + 1, minor }
}

export const camelotCode = (key: number) => {
  const c = camelot(key)
  return `${c.n}${c.minor ? 'A' : 'B'}`
}

/** 0–1: how well two keys blend (Camelot rules: same key, neighbours, relative major/minor…). */
export function harmonicMatch(a: number, b: number) {
  const x = camelot(a)
  const y = camelot(b)
  const step = (y.n - x.n + 12) % 12 // clockwise distance
  const dist = Math.min(step, 12 - step)
  if (x.minor === y.minor) {
    if (dist === 0) return 1
    if (dist === 1) return 0.9
    if (dist === 2) return 0.6 // "energy boost"
    if (step === 7) return 0.5 // a semitone up
    return 0.15
  }
  if (dist === 0) return 0.9 // relative major / minor
  if (dist === 1) return 0.55
  return 0.1
}

/** 0–1: how close two tempos are (half and double time count as close). */
export function tempoMatch(a: number, b: number) {
  const d = Math.min(...[1, 2, 0.5].map((r) => Math.abs(a * r - b) / b))
  if (d < 0.03) return 1
  if (d < 0.06) return 0.8
  if (d < 0.1) return 0.5
  if (d < 0.16) return 0.25
  return 0
}

/** 0–1: how smoothly song A can flow into song B. */
export function mixScore(a: SongAnalysis, b: SongAnalysis) {
  // When a key was hard to tell, lean on tempo and energy instead.
  const conf = Math.min(1, 0.4 + Math.min(a.keyConf, b.keyConf) * 1.5)
  const h = conf * harmonicMatch(a.key, b.key) + (1 - conf) * 0.5
  const tk = tempoMatch(a.bpm, b.bpm)
  const e = 1 - Math.abs(a.energy - b.energy)
  return 0.55 * h + 0.3 * tk + 0.15 * e
}

export interface MixInfo {
  from: SongAnalysis
  to: SongAnalysis
  /** "Cùng tông", "Hợp tông", "Đổi tông" */
  label: string
  score: number
}

export function describeMix(a: SongAnalysis | undefined, b: SongAnalysis | undefined): MixInfo | undefined {
  if (!a || !b) return undefined
  const h = harmonicMatch(a.key, b.key)
  const label = a.key === b.key ? t('Cùng tông') : h >= 0.55 ? t('Hợp tông') : t('Đổi tông')
  return { from: a, to: b, label, score: mixScore(a, b) }
}
