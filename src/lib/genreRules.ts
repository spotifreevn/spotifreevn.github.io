/**
 * Free genre guessing: no AI service, no key, nothing to pay. A song's genres are worked out from what
 * Spotifree already knows about it (title, album, year, lyrics, the BPM/energy/key from "Phân tích âm
 * nhạc") and Apple Music's genre for it (the public iTunes Search API, used by Studio already).
 * Rules, not understanding: it can miss, so the admin's own choices always come first.
 */
import { fold } from './songMatch'

export interface SongFacts {
  title: string
  album?: string
  year?: number | null
  /** Whole lyrics, timings or not. */
  lyrics?: string
  analysis?: { bpm?: number; energy?: number; key?: number; keyConf?: number } | null
  /** Apple Music's genre name ("Hip-Hop/Rap", "R&B/Soul"…), '' when unknown. */
  itunes?: string
  /** Genres already chosen, main first. */
  current: string[]
  /** The main genres of the singer's other songs on Spotifree, most common first, and the singer's name. */
  artist?: { genres: string[]; name: string }
}

/** A genre to add and why (shown to the admin). */
export interface GenrePick {
  id: string
  why: string
}

/** Apple Music genre → ours (first match wins). Names are folded: "R&B/Soul" → "r b soul". */
const ITUNES: [RegExp, string[]][] = [
  [/\bk pop\b/, ['kpop']],
  [/\bhip hop\b|\brap\b/, ['rap', 'hiphop']],
  [/\br b\b|\bsoul\b/, ['rnb']],
  [/\bmetal\b/, ['metal']],
  [/\bpunk\b/, ['poppunk']],
  [/\bpop rock\b/, ['poprock']],
  [/\balternative\b|\bindie\b/, ['alternative']],
  [/\brock\b/, ['rock']],
  [/\bhouse\b/, ['house', 'dance']],
  [/\bdance\b|\belectronic\b|\belectronica\b|\bedm\b/, ['dance']],
  [/\bjazz\b|\bblues\b/, ['jazz']],
  [/\bfunk\b|\bdisco\b/, ['funk']],
  [/\bbossa\b/, ['bossanova']],
  [/\bsoundtrack\b/, ['ost']],
  [/\bsinger songwriter\b|\bfolk\b|\bacoustic\b/, ['acoustic']],
  [/\bchildren\b/, ['thieunhi']],
  [/\bchristmas\b|\bholiday\b/, ['giangsinh']],
  [/\bpop\b/, ['vpop']],
]

/** Words in the title (folded) that name the kind of recording. */
const TITLE: [RegExp, string[]][] = [
  [/\bvinahouse\b/, ['vinahouse', 'remix']],
  [/\bremix\b|\bmix\b/, ['remix']],
  [/\blo ?fi\b/, ['chill']],
  [/\bacoustic\b|\bunplugged\b/, ['acoustic']],
  [/\bcover\b/, ['cover']],
  [/\bpiano\b|\binstrumental\b|\bbeat\b|\bkhong loi\b|\bguitar\b/, ['khongloi']],
  [/\bost\b|\bnhac phim\b|\bsoundtrack\b/, ['ost']],
  [/\bsped up\b|\bspeed up\b|\btiktok\b/, ['tiktok']],
  [/\bphonk\b/, ['phonk']],
  [/\bdrill\b/, ['drill']],
  [/\bhouse\b/, ['house']],
]

// Phrases in the lyrics (folded, so "buồn" is "buon"). Words that fold into something common
// ("cưới"/"cười" → "cuoi", "gió"/"giờ" → "gio") are only used inside longer phrases.
const SAD = [
  'buon',
  'khoc',
  'nuoc mat',
  'chia tay',
  'co don',
  'dau long',
  'tan vo',
  'roi xa',
  'xa nhau',
  'mat nhau',
  'ly biet',
  'tiec nuoi',
  'that tinh',
  'day dut',
  'quen di',
  'bo roi',
  'le loi',
  'vo tan',
  'nhoi dau',
  'mot minh',
  'buong tay',
  'khong con',
]
const LOVE = ['yeu', 'thuong', 'nho em', 'nho anh', 'ben em', 'ben anh', 'trai tim', 'nguoi yeu', 'hen ho', 'om em', 'nam tay', 'cua nhau']
const HEAL = [
  'binh yen',
  'nhe nhang',
  'thanh than',
  'hy vong',
  'ngay mai',
  'mim cuoi',
  'bau troi',
  'nang mai',
  'vo tu',
  'mat troi',
  'an yen',
]
const TET = ['tet', 'giao thua', 'nam moi', 'li xi', 'phao hoa', 'mua xuan', 'banh chung', 'hoa mai', 'hoa dao']
const XMAS = ['giang sinh', 'noel', 'christmas', 'ong gia', 'dem thanh', 'tuyet roi']
const WEDDING = ['dam cuoi', 'co dau', 'chu re', 'le cuoi', 've chung mot nha', 'cuoi thoi', 'cuoi em', 'cuoi nhau', 'thiep hong']
const FAITH = ['nam mo', 'a di da', 'thien chua', 'duc me', 'chua gie su', 'ave maria', 'halleluia']
const ROAD = ['tren duong', 'chuyen di', 'lang thang', 'phuong xa', 'di choi', 'xa lo', 'ba lo', 'cung duong']
const PARTY = ['quay len', 'nhay len', 'bung no', 'cung ly', 'quay het minh', 'len san', 'tiec tung', 'can ly']

/** How many times these phrases appear. */
const hits = (text: string, phrases: string[]) => {
  const padded = ` ${text} `
  return phrases.reduce((n, p) => n + padded.split(` ${p} `).length - 1, 0)
}

/** Strip [mm:ss] timings and other bracketed tags. */
const plainLyrics = (s: string) => s.replace(/\[[^\]]*\]/g, ' ')

/** Genres to add, best first (none that are already chosen), at most 5. */
export function guessGenres(f: SongFacts): string[] {
  return guessGenresWhy(f).map((p) => p.id)
}

/** The same, each with the reason it was picked. */
export function guessGenresWhy(f: SongFacts): GenrePick[] {
  const picks: GenrePick[] = []
  let why = ''
  const add = (...ids: string[]) => ids.forEach((id) => picks.some((p) => p.id === id) || picks.push({ id, why }))
  const has = (id: string) => f.current.includes(id) || picks.some((p) => p.id === id)

  // 0. What the singer's other songs are: the best guess for the main genre.
  if (f.artist) {
    why = `Các bài khác của ${f.artist.name} thuộc thể loại này`
    add(...f.artist.genres)
  }

  // 1. Apple Music's genre.
  why = `Apple Music xếp bài này vào "${f.itunes}"`
  const it = fold(f.itunes ?? '')
  const first = it ? ITUNES.find(([re]) => re.test(it)) : undefined
  // Apple files most Vietnamese songs under "Pop": only worth adding when nothing more precise is known.
  const precise = [...f.current, ...picks.map((p) => p.id)].some((g) => g !== 'ballad' && g !== 'nhactre' && g !== 'vn')
  if (first && !(first[1][0] === 'vpop' && precise)) add(...first[1])
  // A rapper Apple files under R&B: melodic rap.
  if ((has('rap') || has('hiphop')) && /\br b\b|\bsoul\b/.test(it)) add('melodicrap')
  // A band Apple files under rock/alternative that's on Spotifree as indie stays indie (nothing to add);
  // an indie song Apple calls rock: also pop rock.
  if (has('indie') && /\brock\b/.test(it)) add('poprock')

  // 2. The title says what kind of recording it is.
  why = 'Theo tên bài hát'
  const title = fold(`${f.title} ${f.album ?? ''}`)
  for (const [re, ids] of TITLE) if (re.test(title)) add(...ids)

  // 3. Occasions and moods from the words.
  why = 'Theo lời bài hát'
  const words = fold(`${f.title} ${plainLyrics(f.lyrics ?? '')}`)
  const lyricsLen = words.split(' ').length
  const enough = lyricsLen > 60 // real lyrics, not just a title
  if (hits(words, TET) >= 3 && hits(words, ['tet', 'giao thua', 'nam moi', 'li xi']) >= 2) add('tet')
  if (hits(words, XMAS) >= 2 || hits(title, XMAS) >= 1) add('giangsinh')
  if (hits(words, WEDDING) >= 3 || hits(title, ['dam cuoi', 'cuoi thoi', 'co dau'])) add('cuoi')
  if (hits(words, FAITH) >= 2) add('thanhca')

  const a = f.analysis ?? null
  const energy = typeof a?.energy === 'number' ? a.energy : null
  const bpm = typeof a?.bpm === 'number' ? a.bpm : null
  const minor = typeof a?.key === 'number' && (a.keyConf ?? 0) >= 0.3 ? a.key >= 12 : null
  // Energy is loudness-based and runs high: on Spotifree, 0.67 is the quietest quarter, 0.84 the loudest quarter.
  const quiet = energy !== null && energy <= 0.67
  const loud = energy !== null && energy >= 0.86

  const sad = enough ? hits(words, SAD) : 0
  const love = enough ? hits(words, LOVE) : 0
  const heal = enough ? hits(words, HEAL) : 0
  const isSad = sad >= 4 || (sad >= 2 && minor === true && !loud)
  if (isSad) add('tamtrang')
  if (love >= 5 && love >= sad) add('tinhyeu')
  if (heal >= 3 && !isSad && !loud) add('chualanh')
  if (enough && hits(words, ROAD) >= 2) add('roadtrip')
  if (enough && hits(words, PARTY) >= 2) add('party')

  // 4. How it sounds.
  why = 'Theo nhịp và độ sôi động (Phân tích âm nhạc)'
  const instrumental = has('khongloi') || (!enough && /\bbeat\b|\binstrumental\b/.test(title))
  if (energy !== null) {
    if (loud && bpm !== null && bpm >= 115 && !isSad) add('vuive')
    if (loud && energy >= 0.9 && bpm !== null && bpm >= 120 && !isSad) add('party')
    if (loud && energy >= 0.9 && bpm !== null && bpm >= 125) add('workout')
    if (quiet && !has('rap')) add('chill')
    if (quiet && bpm !== null && bpm <= 95 && !isSad) add('ngungon')
    if (
      energy > 0.6 &&
      energy <= 0.76 &&
      !isSad &&
      ['indie', 'acoustic', 'jazz', 'bossanova', 'rnb', 'alternative'].some(has) &&
      !has('rock')
    )
      add('cafe')
    if (quiet && !isSad && (has('indie') || has('vpop') || has('ballad')) && bpm !== null && bpm <= 90) add('ballad')
  }
  why = 'Nhạc không lời'
  if (instrumental) add('hoctap')

  // 5. When it's from.
  const year = f.year ?? null
  why = `Phát hành năm ${year}`
  if (year && year >= 1995 && year <= 2012) add('8x9x')
  if (year && year >= 2019 && ['rap', 'hiphop', 'indie', 'rnb', 'melodicrap'].some(has)) add('genz')

  return picks.filter((p) => !f.current.includes(p.id)).slice(0, 5)
}
