import { create } from 'zustand'
import { EN } from '../i18n/en'

/**
 * Languages. Vietnamese is Spotifree's own language and the default; the code is written in it and the
 * Vietnamese text is the key. English (US / UK) comes from src/i18n/en.ts, UK spelling is derived from US.
 *
 * t('Đã thêm "{0}"', name): `{0}`, `{1}`… are filled in after translating. In en.ts, "one|many" picks
 * by the first number: '{0} song|{0} songs'.
 */
export type Lang = 'vi' | 'en-US' | 'en-GB'
export const LANGS: { id: Lang; name: string; short: string }[] = [
  { id: 'vi', name: 'Tiếng Việt', short: 'VI' },
  { id: 'en-US', name: 'English (US)', short: 'EN' },
  { id: 'en-GB', name: 'English (UK)', short: 'EN' },
]

const KEY = 'spotifree-lang'
const stored = (): Lang => {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'en-US' || v === 'en-GB' ? v : 'vi'
  } catch {
    return 'vi'
  }
}

export const useLang = create<{ lang: Lang }>(() => ({ lang: stored() }))
document.documentElement.lang = useLang.getState().lang === 'vi' ? 'vi' : useLang.getState().lang

export function setLang(lang: Lang) {
  try {
    localStorage.setItem(KEY, lang)
  } catch {
    /* private mode: just for this visit */
  }
  document.documentElement.lang = lang === 'vi' ? 'vi' : lang
  useLang.setState({ lang })
}

export const currentLang = () => useLang.getState().lang
export const isEnglish = () => currentLang() !== 'vi'
/** For dates and numbers: 'vi-VN', 'en-US' or 'en-GB'. */
export const locale = () => (currentLang() === 'vi' ? 'vi-VN' : currentLang())

// UK spelling of the words the English text uses.
const UK: [RegExp, string][] = [
  [/\bcolor/g, 'colour'],
  [/\bColor/g, 'Colour'],
  [/\bfavorite/g, 'favourite'],
  [/\bFavorite/g, 'Favourite'],
  [/\bcenter/g, 'centre'],
  [/\bCenter/g, 'Centre'],
  [
    /\b(personali|organi|recogni|customi|optimi|synchroni|visuali|summari|authori|minimi|maximi|randomi|categori|normali|prioriti)z/gi,
    '$1s',
  ],
  [/\banalyz/g, 'analys'],
  [/\bAnalyz/g, 'Analys'],
  [/\bcatalog\b/g, 'catalogue'],
  [/\bCatalog\b/g, 'Catalogue'],
  [/\bbehavior/g, 'behaviour'],
  [/\bgray/g, 'grey'],
  [/\bGray/g, 'Grey'],
  [/\b([Cc])anceled/g, '$1ancelled'],
  // The noun only: "Licensed under" stays.
  [/\b([Ll])icense\b/g, '$1icence'],
]
const british = (s: string) => UK.reduce((out, [re, to]) => out.replace(re, to), s)

const missing = new Set<string>()

/** The text in the chosen language. */
export function t(vi: string, ...args: (string | number)[]): string {
  const lang = currentLang()
  let s = vi
  if (lang !== 'vi') {
    const en = EN[vi]
    if (en === undefined) {
      if (import.meta.env.DEV && !missing.has(vi)) {
        missing.add(vi)
        console.warn('Chưa dịch:', vi)
      }
    } else {
      s = lang === 'en-GB' ? british(en) : en
      if (s.includes('|')) {
        const [one, many] = s.split('|')
        const n = args.find((a) => typeof a === 'number') ?? args[0]
        s = n === 1 || n === '1' ? one : many
      }
    }
  }
  return args.length ? s.replace(/\{(\d+)\}/g, (_m, i: string) => (args[+i] == null ? '' : String(args[+i]))) : s
}
