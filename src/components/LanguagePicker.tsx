import { useId, useState } from 'react'
import { LANGS, setLang, t, useLang, type Lang } from '../lib/i18n'
import { ContextMenu } from './ContextMenu'

/** Flags drawn as pictures: Windows doesn't show flag emoji. */
export function Flag({ lang, className = 'h-4 w-6' }: { lang: Lang; className?: string }) {
  const id = useId()
  const box = `${className} shrink-0 overflow-hidden rounded-[3px] ring-1 ring-white/20`
  if (lang === 'vi')
    return (
      <svg viewBox="0 0 30 20" className={box} aria-hidden preserveAspectRatio="xMidYMid slice">
        <rect width="30" height="20" fill="#da251d" />
        {/* Star centred on the flag (15, 10), radius 6, as in the official design. */}
        <polygon points="15,4 11.47,14.85 20.71,8.15 9.29,8.15 18.53,14.85" fill="#ff0" />
      </svg>
    )
  if (lang === 'en-US') {
    const stars = []
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < (r % 2 ? 5 : 6); c++)
        stars.push(<circle key={`${r}-${c}`} cx={1 + c * 2 + (r % 2)} cy={0.9 + r * 1.15} r="0.38" fill="#fff" />)
    return (
      <svg viewBox="0 0 30 20" className={box} aria-hidden preserveAspectRatio="xMidYMid slice">
        <rect width="30" height="20" fill="#fff" />
        {Array.from({ length: 7 }, (_, i) => (
          <rect key={i} y={(i * 2 * 20) / 13} width="30" height={20 / 13} fill="#b31942" />
        ))}
        <rect width="12" height={(7 * 20) / 13} fill="#0a3161" />
        {stars}
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 60 30" className={box} aria-hidden preserveAspectRatio="xMidYMid slice">
      <clipPath id={`${id}t`}>
        <path d="M30 15h30v15zv15H0zH0V0zV0h30z" />
      </clipPath>
      <rect width="60" height="30" fill="#012169" />
      <path d="M0 0l60 30m0-30L0 30" stroke="#fff" strokeWidth="6" />
      <path d="M0 0l60 30m0-30L0 30" clipPath={`url(#${id}t)`} stroke="#c8102e" strokeWidth="4" />
      <path d="M30 0v30M0 15h60" stroke="#fff" strokeWidth="10" />
      <path d="M30 0v30M0 15h60" stroke="#c8102e" strokeWidth="6" />
    </svg>
  )
}

/** The flag button in the top bar: Tiếng Việt, English (US), English (UK). */
export function LanguageButton() {
  const lang = useLang((s) => s.lang)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const current = LANGS.find((l) => l.id === lang) ?? LANGS[0]
  return (
    <>
      <button
        aria-label={t('Ngôn ngữ: {0}', current.name)}
        title={t('Ngôn ngữ: {0}', current.name)}
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setMenu({ x: r.right - 220, y: r.bottom + 8 })
        }}
        className="glass-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-black/40 text-white transition hover:scale-105 hover:bg-black/60"
      >
        <Flag lang={lang} className="h-[15px] w-[22px]" />
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          title={t('Ngôn ngữ')}
          items={LANGS.map((l) => ({
            label: l.name,
            icon: <Flag lang={l.id} />,
            checked: l.id === lang,
            onSelect: () => setLang(l.id),
          }))}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  )
}

/** Just the three flags in a row, for the welcome panel a first-time visitor sees before anything else. */
export function LanguageFlags() {
  const lang = useLang((s) => s.lang)
  return (
    <div role="group" aria-label={t('Ngôn ngữ')} className="flex gap-1">
      {LANGS.map((l) => (
        <button
          key={l.id}
          aria-label={l.name}
          title={l.name}
          aria-pressed={l.id === lang}
          onClick={() => setLang(l.id)}
          className={`flex h-9 w-11 items-center justify-center rounded-xl transition ${
            l.id === lang ? 'bg-white/15 ring-1 ring-white/30' : 'opacity-60 hover:bg-white/[0.07] hover:opacity-100'
          }`}
        >
          <Flag lang={l.id} className="h-[15px] w-[22px]" />
        </button>
      ))}
    </div>
  )
}

/** Three flag buttons side by side, for settings panels. */
export function LanguageChoices() {
  const lang = useLang((s) => s.lang)
  return (
    <div role="radiogroup" aria-label={t('Ngôn ngữ')} className="grid gap-1.5">
      {LANGS.map((l) => (
        <button
          key={l.id}
          role="radio"
          aria-checked={l.id === lang}
          onClick={() => setLang(l.id)}
          className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
            l.id === lang ? 'bg-white/15 ring-1 ring-white/25' : 'hover:bg-white/[0.07]'
          }`}
        >
          <Flag lang={l.id} />
          {l.name}
        </button>
      ))}
    </div>
  )
}
