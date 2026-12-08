import { ChevronRight, Settings2, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { canSetVolume } from '../lib/platform'
import { CROSSFADE_DEFAULT, CROSSFADE_STEPS, useSettings, type TextSize, type Theme } from '../store/settings'
import { t } from '../lib/i18n'
import { LanguageChoices } from './LanguagePicker'
import { EqualizerSettings } from './Equalizer'

const sizes = (): { id: TextSize; label: string; sample: string }[] => [
  { id: 'small', label: t('Nhỏ'), sample: 'text-[13px]' },
  { id: 'normal', label: t('Vừa'), sample: 'text-[15px]' },
  { id: 'large', label: t('Lớn'), sample: 'text-[17px]' },
  { id: 'xlarge', label: t('Rất lớn'), sample: 'text-[19px]' },
]

const themes = (): { id: Theme; label: string; hint: string }[] => [
  { id: 'liquid', label: t('Kính lỏng'), hint: t('Trong suốt, bóng bẩy') },
  { id: 'classic', label: t('Cổ điển'), hint: t('Tối, gọn gàng') },
]

const shortcuts = (): [string, string][] => [
  ['Space', t('Phát / tạm dừng')],
  ['Ctrl + → / ←', t('Bài tiếp / bài trước')],
  ['Ctrl + ↑ / ↓', t('Tăng / giảm âm lượng')],
  ['Shift + → / ←', t('Tua tới / lùi 5 giây')],
  [t('/ hoặc Ctrl + K'), t('Tìm kiếm')],
  ['?', t('Mở bảng này')],
]

/** Settings button in the top bar: quick settings (playback, display) and the shortcut list. */
export function DisplaySettingsButton() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input, textarea, [contenteditable]')
      if (e.key === 'Escape') setOpen(false)
      if (e.key === '?' && !typing) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [])

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        aria-label={t('Cài đặt nhanh')}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t('Cài đặt nhanh (?)')}
        onClick={() => setOpen(!open)}
        className={`flex h-10 w-10 items-center justify-center rounded-full transition ${
          open ? 'bg-white text-black' : 'glass-btn bg-black/40 text-white hover:bg-black/60'
        }`}
      >
        <Settings2 size={19} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t('Cài đặt nhanh')}
          className="liquid-pop fixed inset-x-3 top-16 z-50 max-h-[calc(100dvh/var(--zoom)-10rem)] overflow-y-auto overscroll-contain rounded-3xl [scrollbar-gutter:stable_both-edges] bg-elevated p-5 shadow-[0_24px_60px_-10px_rgba(0,0,0,0.8)] ring-1 ring-white/10 md:absolute md:inset-x-auto md:top-12 md:right-0 md:max-h-[calc(100dvh/var(--zoom)-13rem)] md:w-[380px]"
        >
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-extrabold tracking-tight">{t('Cài đặt nhanh')}</h2>
            <button
              aria-label={t('Đóng')}
              onClick={() => setOpen(false)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-subdued hover:bg-white/10 hover:text-white"
            >
              <X size={18} />
            </button>
          </div>

          <div className="mb-1 text-xs font-bold tracking-[0.14em] text-subdued uppercase">{t('Phát nhạc')}</div>
          <PlaybackControls />
          <div className="mt-5 mb-3 text-xs font-bold tracking-[0.14em] text-subdued uppercase">{t('Hiển thị')}</div>
          <DisplayControls />
          <div className="mt-5 mb-2 text-xs font-bold tracking-[0.14em] text-subdued uppercase">{t('Ngôn ngữ')}</div>
          <LanguageChoices />
          <div className="mt-5 mb-2 text-xs font-bold tracking-[0.14em] text-subdued uppercase">{t('Phím tắt')}</div>
          <ShortcutList />
          <Link
            to="/settings"
            onClick={() => setOpen(false)}
            className="mt-5 flex h-11 items-center justify-between rounded-2xl bg-white/[0.06] px-4 text-sm font-bold transition hover:bg-white/[0.1]"
          >
            {t('Tất cả cài đặt')}
            <ChevronRight size={18} className="text-subdued" />
          </Link>
        </div>
      )}
    </div>
  )
}

export function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-2xl py-2.5 text-left"
    >
      <span>
        <span className="block text-sm font-bold">{label}</span>
        <span className="block text-xs text-subdued">{hint}</span>
      </span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-accent' : 'bg-white/20'}`} aria-hidden>
        <span
          className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </span>
    </button>
  )
}

/** Text size, contrast and motion: in the top-bar popover and on the Settings page. */
export function DisplayControls() {
  const { theme, textSize, highContrast, reduceMotion, reduceTransparency, set } = useSettings()
  return (
    <>
      <div className="mb-2 text-sm font-bold">{t('Giao diện')}</div>
      <div role="radiogroup" aria-label={t('Giao diện')} className="mb-5 grid grid-cols-2 gap-1.5 rounded-2xl bg-black/30 p-1.5">
        {themes().map((tk) => (
          <button
            key={tk.id}
            role="radio"
            aria-checked={theme === tk.id}
            onClick={() => set({ theme: tk.id })}
            className={`flex items-center gap-2.5 rounded-xl p-2 text-left transition ${
              theme === tk.id ? 'bg-white text-black' : 'text-white/85 hover:bg-white/10'
            }`}
          >
            <span className={`theme-swatch-${tk.id} h-9 w-9 shrink-0 rounded-lg`} aria-hidden />
            <span className="min-w-0">
              <span className="block text-sm font-bold">{tk.label}</span>
              <span className={`block truncate text-[11px] ${theme === tk.id ? 'text-black/60' : 'text-subdued'}`}>{tk.hint}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="mb-2 text-sm font-bold">{t('Cỡ chữ')}</div>
      <div role="radiogroup" aria-label={t('Cỡ chữ')} className="mb-5 grid grid-cols-4 gap-1.5 rounded-2xl bg-black/30 p-1.5">
        {sizes().map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={textSize === s.id}
            onClick={() => set({ textSize: s.id })}
            className={`flex flex-col items-center gap-0.5 rounded-xl py-2 transition ${
              textSize === s.id ? 'bg-white text-black' : 'text-white/85 hover:bg-white/10'
            }`}
          >
            <span className={`font-extrabold ${s.sample}`}>Aa</span>
            <span className="text-[11px] font-semibold">{s.label}</span>
          </button>
        ))}
      </div>

      <Toggle
        label={t('Tương phản cao')}
        hint={t('Chữ phụ sáng hơn, viền rõ hơn')}
        checked={highContrast}
        onChange={(v) => set({ highContrast: v })}
      />
      <Toggle
        label={t('Giảm hiệu ứng chuyển động')}
        hint={t('Tắt các hiệu ứng trượt, phóng to')}
        checked={reduceMotion}
        onChange={(v) => set({ reduceMotion: v })}
      />
      {theme === 'liquid' && (
        <Toggle
          label={t('Giảm độ trong suốt')}
          hint={t('Khung đặc thay cho kính trong, chữ rõ hơn')}
          checked={reduceTransparency}
          onChange={(v) => set({ reduceTransparency: v })}
        />
      )}
    </>
  )
}

export function ShortcutList() {
  return (
    <dl className="space-y-1.5 text-sm">
      {shortcuts().map(([keys, action]) => (
        <div key={keys} className="flex items-center justify-between gap-3">
          <dt className="text-subdued">{action}</dt>
          <dd>
            <kbd className="rounded-md bg-white/10 px-2 py-0.5 font-sans text-xs font-semibold">{keys}</kbd>
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Phát nhạc: Tự động phát, then Chuyển tiếp bài hát (in the quick settings and on the Cài đặt page). */
export function PlaybackControls() {
  const { autoplay, smartMix, normalize, explicit, set } = useSettings()
  return (
    <>
      <Toggle
        label={t('Tự động phát')}
        hint={t('Hết danh sách thì tự phát tiếp các bài tương tự, nhạc không bị dừng')}
        checked={autoplay}
        onChange={(v) => set({ autoplay: v })}
      />
      <Toggle
        label={t('Hòa trộn thông minh')}
        hint={
          canSetVolume
            ? t('Chọn bài hợp tông, cùng nhịp và hợp gu bạn để phát tiếp; hòa trộn đúng lúc bài hát kết thúc, bỏ qua khoảng lặng.')
            : t('Chọn bài hợp tông, cùng nhịp và hợp gu bạn để phát tiếp.')
        }
        checked={smartMix}
        onChange={(v) => set({ smartMix: v })}
      />
      {canSetVolume && (
        <Toggle
          label={t('Cân bằng âm lượng')}
          hint={t('Bài thu âm to được giảm bớt cho đều với các bài khác, không phải chỉnh âm lượng mỗi khi đổi bài.')}
          checked={normalize}
          onChange={(v) => set({ normalize: v })}
        />
      )}
      <Toggle
        label={t('Cho phép nội dung nhạy cảm')}
        hint={t('Tắt để bỏ qua các bài có nhãn E (lời lẽ thô tục, nội dung người lớn).')}
        checked={explicit}
        onChange={(v) => set({ explicit: v })}
      />
      <TransitionSettings />
      <EqualizerSettings />
    </>
  )
}

/** Cài đặt → Phát nhạc → Chuyển tiếp bài hát: crossfade on/off and length, plus gapless. */
function TransitionSettings() {
  const { crossfadeOn, crossfade, gapless, set } = useSettings()
  const step = Math.max(0, CROSSFADE_STEPS.indexOf(crossfade))
  const isDefault = crossfadeOn && crossfade === CROSSFADE_DEFAULT && gapless
  if (!canSetVolume)
    return (
      <div className="mt-4 border-t border-white/[0.06] pt-4">
        <div className="text-sm font-bold">{t('Chuyển tiếp bài hát')}</div>
        <p className="mt-0.5 text-xs leading-snug text-subdued">
          {t(
            'iPhone và iPad không cho ứng dụng web chỉnh âm lượng từng bài, nên chưa hòa trộn được hai bài. Nhạc vẫn tự chuyển bài như thường.',
          )}
        </p>
      </div>
    )
  return (
    <div className="mt-4 border-t border-white/[0.06] pt-3">
      <Toggle
        label={t('Chuyển tiếp bài hát')}
        hint={t('Tự động hòa trộn âm thanh giữa hai bài hát để mang lại trải nghiệm nghe nhạc liền mạch.')}
        checked={crossfadeOn}
        onChange={(v) => set({ crossfadeOn: v })}
      />
      <div className={`px-1 pb-1 transition-opacity ${crossfadeOn ? '' : 'pointer-events-none opacity-40'}`} aria-disabled={!crossfadeOn}>
        <div className="mt-1 flex items-center gap-3">
          <span className="w-9 text-xs font-semibold text-subdued tabular-nums">{t('1 giây')}</span>
          <input
            type="range"
            aria-label={t('Thời gian chuyển tiếp')}
            aria-valuetext={t('{0} giây', crossfade)}
            min={0}
            max={CROSSFADE_STEPS.length - 1}
            step={1}
            value={step}
            disabled={!crossfadeOn}
            onChange={(e) => set({ crossfade: CROSSFADE_STEPS[Number(e.target.value)] })}
            className="range brand flex-1"
            style={{ '--val': `${(step / (CROSSFADE_STEPS.length - 1)) * 100}%` } as CSSProperties}
          />
          <span className="w-12 text-right text-xs font-semibold text-subdued tabular-nums">{t('12 giây')}</span>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-sm">
            {t('Hòa trộn trong')} <b className="text-accent tabular-nums">{t('{0} giây', crossfade)}</b>
          </span>
          <button
            type="button"
            disabled={isDefault}
            onClick={() => set({ crossfadeOn: true, crossfade: CROSSFADE_DEFAULT, gapless: true })}
            className="rounded-full px-3 py-1.5 text-xs font-bold text-white/80 ring-1 ring-white/15 transition enabled:hover:bg-white/[0.08] enabled:hover:text-white disabled:opacity-40"
          >
            {t('Khôi phục mặc định')}
          </button>
        </div>
      </div>
      <Toggle
        label={t('Phát liền mạch (gapless)')}
        hint={
          crossfadeOn
            ? t('Dùng khi bài quá ngắn để hòa trộn: bài sau vào ngay, không có khoảng lặng.')
            : t('Bài sau được tải sẵn và vào ngay khi bài trước hết, không có khoảng lặng, không chồng tiếng.')
        }
        checked={gapless}
        onChange={(v) => set({ gapless: v })}
      />
    </div>
  )
}
