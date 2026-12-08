import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  HeartHandshake,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  MailCheck,
  MonitorSmartphone,
  UserRound,
} from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Logo } from '../components/Logo'
import { featuredArtists } from '../data/catalog'
import { supabase } from '../lib/supabase'
import { requestPasswordReset, signIn, signInWithGoogle, signUp, useAuth } from '../store/auth'
import { toast } from '../store/ui'
import type { Artist } from '../types'
import { viError } from '../lib/errors'
import { t } from '../lib/i18n'
import { LanguageButton } from '../components/LanguagePicker'

/** /login and /signup: member accounts, so a listener's library follows them to every device. */
export default function AuthPage() {
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  const signup = pathname.startsWith('/signup')
  /** Opened from the reset email's link: set a new password. */
  const reset = pathname.startsWith('/reset-password')
  const user = useAuth((s) => s.user)
  const back = (state as { from?: string } | null)?.from ?? '/'
  // Sent here by pressing play while signed out.
  const toListen = (state as { reason?: string } | null)?.reason === 'play'

  const [name, setName] = useState('')
  // Sent here from "Đăng nhập bằng Google" without an account: start with that email.
  const [email, setEmail] = useState(() => useAuth.getState().needSignup ?? '')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [checkEmail, setCheckEmail] = useState(false)
  const google = useAuth((s) => s.google)
  const oauthError = useAuth((s) => s.oauthError)
  const needSignup = useAuth((s) => s.needSignup)
  const [leaving, setLeaving] = useState(false)
  const [forgot, setForgot] = useState(false)
  const shownError = error || oauthError || ''

  const withGoogle = async () => {
    setLeaving(true)
    setError('')
    try {
      await signInWithGoogle(back, signup ? 'signup' : 'login')
    } catch (err) {
      setError(viError(err))
      setLeaving(false)
    }
  }

  // Artists with a photo, for the showcase (the catalog is loaded before the app draws).
  const faces = useMemo(() => featuredArtists.filter((a) => a.cover.image).slice(0, 12), [])

  // Signed in (now or already): back to where they came from.
  useEffect(() => {
    if (user && !reset) navigate(back, { replace: true })
  }, [user, back, navigate, reset])

  useEffect(() => {
    setError('')
    setForgot(false)
    document.title = (reset ? t('Đặt mật khẩu mới') : signup ? t('Đăng ký') : t('Đăng nhập')) + ' – Spotifree'
    return () => {
      document.title = t('Spotifree – Nghe nhạc miễn phí')
    }
  }, [signup, reset])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    useAuth.setState({ oauthError: null, needSignup: null })
    try {
      if (signup) {
        if (password.length < 8) throw new Error(t('Mật khẩu cần ít nhất 8 ký tự.'))
        const signedIn = await signUp(name, email, password)
        if (!signedIn) setCheckEmail(true)
      } else {
        await signIn(email, password)
      }
    } catch (err) {
      setError(viError(err))
    }
    setBusy(false)
  }

  const onPasswordKey = (e: KeyboardEvent<HTMLInputElement>) => setCapsLock(e.getModifierState('CapsLock'))

  return (
    <div className="scroll-area relative isolate h-full overflow-y-auto bg-canvas">
      <div className="aurora" aria-hidden />
      <div className="flex min-h-full gap-3 lg:p-3">
        <Showcase faces={faces} signup={signup} />

        <div className="flex min-h-full min-w-0 flex-1 flex-col px-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-8 sm:px-8">
          <div className="flex items-center justify-between">
            <Link to="/" aria-label={t('Về trang chủ Spotifree')} className="lg:invisible">
              <Logo />
            </Link>
            <div className="flex items-center gap-2">
              <LanguageButton />
              <Link
                to={back}
                className="flex h-10 items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold text-subdued transition hover:bg-white/[0.06] hover:text-white"
              >
                <ArrowLeft size={16} /> {t('Quay lại')}
              </Link>
            </div>
          </div>

          <main className="mx-auto my-auto w-full max-w-[400px] py-10">
            {!supabase ? (
              <>
                <h1 className="text-[28px] leading-tight font-black tracking-[-0.01em]">{t('Chưa mở tài khoản')}</h1>
                <p className="mt-2 text-subdued">{t('Spotifree chưa kết nối máy chủ tài khoản. Bạn vẫn nghe nhạc bình thường được.')}</p>
              </>
            ) : reset ? (
              <ResetPassword />
            ) : forgot ? (
              <ForgotPassword email={email} onEmail={setEmail} onBack={() => setForgot(false)} />
            ) : checkEmail ? (
              <div className="fade-up text-center">
                <span className="bg-brand mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] text-on-accent shadow-glow">
                  <MailCheck size={30} aria-hidden />
                </span>
                <h1 className="mt-6 text-[28px] leading-tight font-black tracking-[-0.01em]">{t('Kiểm tra email của bạn')}</h1>
                <p className="mt-3 text-[15px] leading-relaxed text-subdued">
                  {t('Spotifree đã gửi liên kết xác nhận tới')} <b className="text-white">{email.trim()}</b>
                  {t('. Bấm vào liên kết đó rồi quay lại đăng nhập.')}
                </p>
                <p className="mt-2 text-xs text-white/45">{t('Không thấy thư? Xem thử trong mục Thư rác (Spam).')}</p>
                <Link to="/login" state={state} className={primaryBtn + ' mt-8 w-full'}>
                  {t('Tới trang đăng nhập')} <ArrowRight size={18} />
                </Link>
              </div>
            ) : (
              <>
                <Faces faces={faces} />
                <ModeSwitch signup={signup} state={state} />

                <div key={signup ? 'up' : 'in'} className="fade-up">
                  <h1 className="mt-8 text-balance text-[30px] leading-[1.3] font-black tracking-[-0.01em] md:text-[34px]">
                    {signup
                      ? toListen
                        ? t('Đăng ký để bắt đầu nghe')
                        : t('Tạo tài khoản miễn phí')
                      : toListen
                        ? t('Đăng nhập để nghe nhạc')
                        : t('Chào mừng trở lại')}
                  </h1>
                  <p className="mt-2 text-[15px] leading-relaxed text-subdued">
                    {signup
                      ? t('Chỉ mất một phút. Bài hát đã thích và danh sách phát theo bạn tới mọi thiết bị.')
                      : t('Đăng nhập để mở thư viện và nghe tiếp những bài bạn yêu thích.')}
                  </p>

                  {signup && needSignup !== null && (
                    <p
                      role="status"
                      className="mt-6 flex items-start gap-2.5 rounded-2xl bg-accent/[0.1] px-4 py-3 text-sm leading-relaxed text-white/85 ring-1 ring-accent/25"
                    >
                      <UserRound size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                      <span>
                        {needSignup ? <b className="text-white">{needSignup}</b> : t('Tài khoản Google này')}{' '}
                        {t(
                          'chưa có tài khoản Spotifree. Đăng ký trước{0}, những lần sau mới đăng nhập bằng Google được.',
                          google ? t(' bằng nút bên dưới') : '',
                        )}
                      </span>
                    </p>
                  )}

                  {google && (
                    <>
                      <button
                        type="button"
                        onClick={() => void withGoogle()}
                        disabled={leaving || busy}
                        className={`${signup && needSignup !== null ? 'mt-4' : 'mt-7'} flex h-12 w-full items-center justify-center gap-3 rounded-full bg-white px-5 text-[15px] font-semibold text-[#1f1f1f] shadow-sm transition hover:bg-white/90 disabled:opacity-60`}
                      >
                        {leaving ? <Loader2 size={18} className="animate-spin" /> : <GoogleMark />}
                        {signup ? t('Đăng ký bằng Google') : t('Đăng nhập bằng Google')}
                      </button>
                      <div className="mt-6 flex items-center gap-3 text-xs font-semibold text-white/45" aria-hidden>
                        <span className="h-px flex-1 bg-white/10" />
                        {t('hoặc dùng email')}
                        <span className="h-px flex-1 bg-white/10" />
                      </div>
                    </>
                  )}

                  <form onSubmit={submit} className={google ? 'mt-5 space-y-4' : 'mt-7 space-y-4'}>
                    {signup && (
                      <Field label={t('Tên hiển thị')} icon={<UserRound size={18} />}>
                        <input
                          required
                          maxLength={40}
                          autoComplete="nickname"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className={inputCls}
                          placeholder={t('Tên bạn muốn hiện trên Spotifree')}
                        />
                      </Field>
                    )}
                    <Field label="Email" icon={<Mail size={18} />}>
                      <input
                        type="email"
                        required
                        autoComplete={signup ? 'email' : 'username'}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className={inputCls}
                        placeholder={t('ten@email.com')}
                      />
                    </Field>
                    <Field
                      label={t('Mật khẩu')}
                      icon={<Lock size={18} />}
                      after={
                        <button
                          type="button"
                          onClick={() => setShow(!show)}
                          aria-label={show ? t('Ẩn mật khẩu') : t('Hiện mật khẩu')}
                          aria-pressed={show}
                          className="absolute top-1/2 right-1.5 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-subdued transition hover:bg-white/[0.06] hover:text-white"
                        >
                          {show ? <EyeOff size={18} /> : <Eye size={18} />}
                        </button>
                      }
                    >
                      <input
                        type={show ? 'text' : 'password'}
                        required
                        minLength={signup ? 8 : undefined}
                        autoComplete={signup ? 'new-password' : 'current-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        onKeyUp={onPasswordKey}
                        onKeyDown={onPasswordKey}
                        onBlur={() => setCapsLock(false)}
                        className={inputCls + ' pr-12'}
                        placeholder={signup ? t('Ít nhất 8 ký tự') : t('Mật khẩu của bạn')}
                      />
                    </Field>
                    {capsLock && <p className="-mt-2 text-xs font-semibold text-accent">{t('Caps Lock đang bật')}</p>}
                    {!signup && (
                      <div className="-mt-1.5 flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setError('')
                            useAuth.setState({ oauthError: null })
                            setForgot(true)
                          }}
                          className="rounded-full px-1 py-0.5 text-sm font-semibold text-subdued underline-offset-4 hover:text-white hover:underline"
                        >
                          {t('Quên mật khẩu?')}
                        </button>
                      </div>
                    )}
                    {signup && password && <Strength password={password} />}

                    {shownError && (
                      <p
                        role="alert"
                        className="flex items-start gap-2.5 rounded-2xl bg-red-500/[0.12] px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/20"
                      >
                        <AlertCircle size={18} className="mt-px shrink-0" />
                        {shownError}
                      </p>
                    )}

                    <button disabled={busy} className={primaryBtn + ' w-full'}>
                      {busy ? <Loader2 size={18} className="animate-spin" /> : null}
                      {signup ? t('Tạo tài khoản') : t('Đăng nhập')}
                      {!busy && <ArrowRight size={18} />}
                    </button>
                  </form>

                  <p className="mt-6 text-center text-sm text-subdued">
                    {signup ? t('Đã có tài khoản? ') : t('Chưa có tài khoản? ')}
                    <Link
                      to={signup ? '/login' : '/signup'}
                      state={state}
                      replace
                      className="font-bold text-white underline-offset-4 hover:text-accent hover:underline"
                    >
                      {signup ? t('Đăng nhập') : t('Đăng ký miễn phí')}
                    </Link>
                  </p>
                </div>
              </>
            )}
          </main>

          <p className="text-center text-xs text-white/40">
            {t('Miễn phí · Phi lợi nhuận · Không bán dữ liệu ·{0}', ' ')}
            <Link to="/copyright" className="underline-offset-2 hover:text-white hover:underline">
              {t('Bản quyền')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}

/** "Quên mật khẩu": a reset email when Supabase can send one, otherwise a request to the admins. */
function ForgotPassword({ email, onEmail, onBack }: { email: string; onEmail: (v: string) => void; onBack: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<'mail' | 'admin' | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setDone(await requestPasswordReset(email))
    } catch (err) {
      setError(viError(err))
    }
    setBusy(false)
  }

  if (done)
    return (
      <div className="fade-up text-center">
        <span className="bg-brand mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] text-on-accent shadow-glow">
          {done === 'mail' ? <MailCheck size={30} aria-hidden /> : <KeyRound size={30} aria-hidden />}
        </span>
        <h1 className="mt-6 text-[28px] leading-[1.3] font-black tracking-[-0.01em]">
          {done === 'mail' ? t('Kiểm tra email của bạn') : t('Đã gửi yêu cầu')}
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-subdued">
          {done === 'mail' ? (
            <>
              {t('Nếu')} <b className="text-white">{email.trim()}</b>{' '}
              {t('có tài khoản Spotifree, bạn sẽ nhận được thư có liên kết đặt lại mật khẩu. Mở liên kết trên chính trình duyệt này.')}
            </>
          ) : (
            <>
              {t('Spotifree chưa gửi được email tự động, nên yêu cầu đã chuyển tới quản trị viên. Nếu{0}', ' ')}
              <b className="text-white">{email.trim()}</b> {t('có tài khoản, quản trị viên sẽ đặt mật khẩu mới và gửi tới email đó.')}
            </>
          )}
        </p>
        <button type="button" onClick={onBack} className={primaryBtn + ' mt-8 w-full'}>
          {t('Quay lại đăng nhập')} <ArrowRight size={18} />
        </button>
      </div>
    )

  return (
    <div className="fade-up">
      <h1 className="text-[30px] leading-[1.3] font-black tracking-[-0.01em]">{t('Quên mật khẩu')}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-subdued">
        {t('Nhập email bạn dùng để đăng nhập. Tài khoản Google thì không cần mật khẩu: dùng nút Đăng nhập bằng Google.')}
      </p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        <Field label="Email" icon={<Mail size={18} />}>
          <input
            type="email"
            required
            autoFocus
            autoComplete="username"
            value={email}
            onChange={(e) => onEmail(e.target.value)}
            className={inputCls}
            placeholder={t('ten@email.com')}
          />
        </Field>
        {error && (
          <p
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl bg-red-500/[0.12] px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/20"
          >
            <AlertCircle size={18} className="mt-px shrink-0" />
            {error}
          </p>
        )}
        <button disabled={busy} className={primaryBtn + ' w-full'}>
          {busy && <Loader2 size={18} className="animate-spin" />} {t('Gửi yêu cầu')}
        </button>
      </form>
      <button
        type="button"
        onClick={onBack}
        className="mx-auto mt-6 flex items-center gap-1.5 text-sm font-bold text-subdued hover:text-white"
      >
        <ArrowLeft size={16} /> {t('Quay lại đăng nhập')}
      </button>
    </div>
  )
}

/** The reset email's link signs in for this one purpose: choose the new password. */
function ResetPassword() {
  const ready = useAuth((s) => s.ready)
  const user = useAuth((s) => s.user)
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (password.length < 8) return setError(t('Mật khẩu cần ít nhất 8 ký tự.'))
    if (password !== again) return setError(t('Hai mật khẩu chưa khớp nhau.'))
    setBusy(true)
    const { error } = await supabase!.auth.updateUser({ password })
    setBusy(false)
    if (error)
      return setError(/different from the old/i.test(error.message) ? t('Mật khẩu mới phải khác mật khẩu cũ.') : viError(error.message))
    toast(t('Đã đặt mật khẩu mới'))
    navigate('/', { replace: true })
  }

  if (!ready)
    return (
      <div className="flex justify-center text-subdued">
        <Loader2 size={24} className="animate-spin" />
      </div>
    )
  if (!user)
    return (
      <div className="fade-up text-center">
        <h1 className="text-[28px] leading-[1.3] font-black tracking-[-0.01em]">{t('Liên kết đã hết hạn')}</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-subdued">
          {t('Liên kết đặt lại mật khẩu chỉ dùng được một lần, trên chính trình duyệt đã gửi yêu cầu. Gửi lại yêu cầu ở trang đăng nhập.')}
        </p>
        <Link to="/login" replace className={primaryBtn + ' mt-8 w-full'}>
          {t('Tới trang đăng nhập')} <ArrowRight size={18} />
        </Link>
      </div>
    )
  return (
    <div className="fade-up">
      <h1 className="text-[30px] leading-[1.3] font-black tracking-[-0.01em]">{t('Đặt mật khẩu mới')}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-subdued">
        {t('Cho tài khoản')} <b className="text-white">{user.email}</b>
        {t('. Ít nhất 8 ký tự.')}
      </p>
      <form onSubmit={submit} className="mt-7 space-y-4">
        <Field label={t('Mật khẩu mới')} icon={<Lock size={18} />}>
          <input
            type="password"
            required
            autoFocus
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label={t('Nhập lại mật khẩu mới')} icon={<Lock size={18} />}>
          <input
            type="password"
            required
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            className={inputCls}
          />
        </Field>
        {error && (
          <p
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl bg-red-500/[0.12] px-4 py-3 text-sm text-red-200 ring-1 ring-red-400/20"
          >
            <AlertCircle size={18} className="mt-px shrink-0" />
            {error}
          </p>
        )}
        <button disabled={busy} className={primaryBtn + ' w-full'}>
          {busy && <Loader2 size={18} className="animate-spin" />} {t('Lưu mật khẩu mới')}
        </button>
      </form>
    </div>
  )
}

/** Google's "G", as its sign-in button guidelines ask. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/** Phones and small windows (no showcase): a few artists' faces and names above the form. */
function Faces({ faces }: { faces: Artist[] }) {
  if (faces.length < 3) return null
  const shown = faces.slice(0, 4)
  return (
    <div className="mb-6 flex items-center gap-3 lg:hidden">
      <div className="flex -space-x-3">
        {shown.map((a) => (
          <img key={a.id} src={a.cover.image} alt="" className="h-10 w-10 rounded-full object-cover ring-[3px] ring-canvas" />
        ))}
      </div>
      <p className="min-w-0 text-[13px] leading-snug text-subdued">
        <b className="text-white">
          {shown
            .slice(0, 2)
            .map((a) => a.name)
            .join(', ')}
        </b>
        {t('{0}và nhiều nghệ sĩ khác đang chờ bạn', ' ')}
      </p>
    </div>
  )
}

/** Đăng nhập | Đăng ký, as one switch: the pill slides to the open one. */
function ModeSwitch({ signup, state }: { signup: boolean; state: unknown }) {
  const tab = (active: boolean) =>
    `relative z-10 flex h-11 flex-1 items-center justify-center rounded-full text-[15px] font-bold transition-colors ${
      active ? 'text-on-accent' : 'text-subdued hover:text-white'
    }`
  return (
    <nav aria-label={t('Đăng nhập hoặc đăng ký')} className="relative flex rounded-full bg-white/[0.05] p-1 ring-1 ring-white/[0.08]">
      <span
        aria-hidden
        className={`bg-brand absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full shadow-glow transition-transform duration-300 ease-[cubic-bezier(0.2,0.9,0.25,1)] ${
          signup ? 'translate-x-full' : ''
        }`}
      />
      <Link to="/login" state={state} replace aria-current={!signup ? 'page' : undefined} className={tab(!signup)}>
        {t('Đăng nhập')}
      </Link>
      <Link to="/signup" state={state} replace aria-current={signup ? 'page' : undefined} className={tab(signup)}>
        {t('Đăng ký')}
      </Link>
    </nav>
  )
}

/** Left half on large screens: real artists from the catalog drifting by, and what Spotifree is. */
function Showcase({ faces, signup }: { faces: Artist[]; signup: boolean }) {
  // Three columns of photos (repeated so the drift loops without a gap).
  const columns = [0, 1, 2].map((c) => {
    const list = faces.filter((_, i) => i % 3 === c)
    return list.length ? [...list, ...list, ...list] : []
  })
  return (
    <aside className="sticky top-3 hidden h-[calc(100dvh/var(--zoom)-1.5rem)] w-[46%] max-w-[680px] shrink-0 self-start overflow-hidden rounded-[var(--radius-panel)] bg-surface ring-1 ring-white/[0.06] lg:block">
      <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_20%_0%,color-mix(in_srgb,var(--color-accent)_28%,transparent),transparent_70%),radial-gradient(70%_60%_at_100%_100%,color-mix(in_srgb,var(--color-accent-2)_26%,transparent),transparent_70%)]" />

      {faces.length > 0 && (
        <div className="absolute inset-0 flex -rotate-[8deg] scale-125 gap-4 opacity-55" aria-hidden>
          {columns.map((col, c) => (
            <div key={c} className={`flex flex-1 flex-col gap-4 ${c === 1 ? 'auth-drift-down' : 'auth-drift-up'}`}>
              {col.map((a, i) => (
                <img key={i} src={a.cover.image} alt="" loading="lazy" className="aspect-square w-full rounded-[28px] object-cover" />
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,color-mix(in_srgb,var(--color-canvas)_55%,transparent)_0%,transparent_30%,color-mix(in_srgb,var(--color-canvas)_70%,transparent)_58%,var(--color-canvas)_100%)]" />

      <div className="relative flex h-full flex-col justify-between p-10 xl:p-12">
        <Link to="/" aria-label={t('Về trang chủ Spotifree')} className="self-start">
          <Logo />
        </Link>
        <div>
          <h2 className="text-[44px] leading-[1.3] font-black tracking-[-0.01em] xl:text-[56px]">
            {signup ? (
              <>
                {t('Nhạc Việt hay,')}
                <br />
                <span className="text-brand">{t('nghe miễn phí.')}</span>
              </>
            ) : (
              <>
                {t('Giai điệu của bạn')}
                <br />
                <span className="text-brand">{t('vẫn đang chờ.')}</span>
              </>
            )}
          </h2>
          <ul className="mt-7 flex flex-wrap gap-2">
            <Perk icon={<HeartHandshake size={15} />}>{t('Miễn phí, phi lợi nhuận')}</Perk>
            <Perk icon={<MonitorSmartphone size={15} />}>{t('Web và app Windows')}</Perk>
          </ul>
        </div>
      </div>
    </aside>
  )
}

function Perk({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-2 rounded-full bg-white/[0.08] px-3.5 py-2 text-sm font-semibold text-white/90 ring-1 ring-white/10 backdrop-blur-md">
      <span className="text-accent">{icon}</span>
      {children}
    </li>
  )
}

function Field({ label, icon, after, children }: { label: string; icon: ReactNode; after?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-bold text-white/85">{label}</span>
      <span className="group relative block">
        <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-white/40 transition group-focus-within:text-accent">
          {icon}
        </span>
        {children}
        {after}
      </span>
    </label>
  )
}

/** A quick look at how strong a new password is: length and variety of characters. */
function Strength({ password }: { password: string }) {
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length
  const score = password.length < 8 ? 0 : password.length >= 10 && kinds >= 3 ? 3 : password.length >= 8 && kinds >= 2 ? 2 : 1
  const [label, color] = (
    [
      [t('Quá ngắn'), 'bg-red-400'],
      [t('Tạm được'), 'bg-amber-400'],
      [t('Khá mạnh'), 'bg-accent'],
      [t('Rất mạnh'), 'bg-jade'],
    ] as const
  )[score]
  return (
    <div className="-mt-1 flex items-center gap-3" aria-live="polite">
      <div className="flex flex-1 gap-1.5">
        {[0, 1, 2].map((i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors ${i < Math.max(score, 1) ? color : 'bg-white/10'}`} />
        ))}
      </div>
      <span className="w-[68px] text-right text-xs font-semibold text-subdued">{label}</span>
    </div>
  )
}

const inputCls =
  'h-[52px] w-full rounded-2xl bg-white/[0.05] pr-4 pl-11 text-[15px] text-white ring-1 ring-white/10 outline-none transition placeholder:text-white/30 hover:ring-white/20 focus:bg-white/[0.07] focus:ring-2 focus:ring-accent'
const primaryBtn =
  'bg-brand flex h-[52px] items-center justify-center gap-2 rounded-full px-6 text-[15px] font-bold text-on-accent shadow-glow transition enabled:hover:brightness-110 enabled:active:scale-[0.98] hover:brightness-110 disabled:opacity-60'
