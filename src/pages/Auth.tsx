import { Eye, EyeOff, Loader2, MailCheck } from 'lucide-react'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { Logo } from '../components/Logo'
import { supabase } from '../lib/supabase'
import { signIn, signUp, useAuth } from '../store/auth'

/** /login and /signup: member accounts, so a listener's library follows them to every device. */
export default function AuthPage() {
  const { pathname, state } = useLocation()
  const navigate = useNavigate()
  const signup = pathname.startsWith('/signup')
  const user = useAuth((s) => s.user)
  const back = (state as { from?: string } | null)?.from ?? '/'
  // Sent here by pressing play while signed out.
  const toListen = (state as { reason?: string } | null)?.reason === 'play'

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [checkEmail, setCheckEmail] = useState(false)

  // Signed in (now or already): back to where they came from.
  useEffect(() => {
    if (user) navigate(back, { replace: true })
  }, [user, back, navigate])

  useEffect(() => {
    setError('')
    document.title = (signup ? 'Đăng ký' : 'Đăng nhập') + ' – Spotifree'
    return () => {
      document.title = 'Spotifree – Nghe nhạc miễn phí'
    }
  }, [signup])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (signup) {
        if (password.length < 6) throw new Error('Mật khẩu cần ít nhất 6 ký tự.')
        const signedIn = await signUp(name, email, password)
        if (!signedIn) setCheckEmail(true)
      } else {
        await signIn(email, password)
      }
    } catch (err) {
      setError((err as Error).message)
    }
    setBusy(false)
  }

  return (
    <div className="scroll-area relative isolate h-full overflow-y-auto bg-canvas">
      <div className="aurora" aria-hidden />
      <div className="mx-auto flex min-h-full max-w-md flex-col px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-10">
        <Link to="/" aria-label="Về trang chủ Spotifree" className="self-start">
          <Logo />
        </Link>

        <main className="my-auto pt-10">
          {!supabase ? (
            <Panel>
              <h1 className="text-2xl font-black tracking-tight">Chưa mở tài khoản</h1>
              <p className="mt-2 text-subdued">Spotifree chưa kết nối máy chủ tài khoản. Bạn vẫn nghe nhạc bình thường được.</p>
            </Panel>
          ) : checkEmail ? (
            <Panel>
              <MailCheck size={40} className="text-accent" aria-hidden />
              <h1 className="mt-4 text-2xl font-black tracking-tight">Kiểm tra email của bạn</h1>
              <p className="mt-2 text-subdued">
                Spotifree đã gửi liên kết xác nhận tới <b className="text-white">{email.trim()}</b>. Bấm vào liên kết đó rồi quay lại đăng
                nhập.
              </p>
              <Link to="/login" state={state} className={primaryBtn + ' mt-6 w-full'}>
                Tới trang đăng nhập
              </Link>
            </Panel>
          ) : (
            <Panel>
              <h1 className="text-[28px] leading-tight font-black tracking-tight md:text-[32px]">
                {signup
                  ? toListen
                    ? 'Đăng ký miễn phí để bắt đầu nghe'
                    : 'Đăng ký Spotifree'
                  : toListen
                    ? 'Đăng nhập để nghe nhạc'
                    : 'Đăng nhập vào Spotifree'}
              </h1>
              <p className="mt-2 mb-7 text-subdued">
                {signup
                  ? 'Chỉ thành viên mới nghe được nhạc trên Spotifree. Miễn phí, chỉ mất một phút: bài hát đã thích và danh sách phát được lưu vào tài khoản, mở trên máy nào cũng thấy.'
                  : 'Nghe nhạc và mở thư viện của bạn trên máy này.'}
              </p>

              <form onSubmit={submit}>
                {signup && (
                  <Field label="Tên hiển thị">
                    <input
                      required
                      maxLength={40}
                      autoComplete="nickname"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={inputCls}
                      placeholder="Tên bạn muốn hiện trên Spotifree"
                    />
                  </Field>
                )}
                <Field label="Email">
                  <input
                    type="email"
                    required
                    autoComplete={signup ? 'email' : 'username'}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputCls}
                    placeholder="ten@email.com"
                  />
                </Field>
                <Field label="Mật khẩu" hint={signup ? 'Ít nhất 6 ký tự.' : undefined}>
                  <div className="relative">
                    <input
                      type={show ? 'text' : 'password'}
                      required
                      minLength={signup ? 6 : undefined}
                      autoComplete={signup ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={inputCls + ' pr-12'}
                    />
                    <button
                      type="button"
                      onClick={() => setShow(!show)}
                      aria-label={show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      aria-pressed={show}
                      className="absolute top-1/2 right-2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-subdued hover:text-white"
                    >
                      {show ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </Field>

                {error && (
                  <p role="alert" className="mb-4 rounded-xl bg-red-500/15 px-3.5 py-2.5 text-sm text-red-200">
                    {error}
                  </p>
                )}

                <button disabled={busy} className={primaryBtn + ' mt-2 w-full'}>
                  {busy && <Loader2 size={18} className="animate-spin" />}
                  {signup ? 'Đăng ký' : 'Đăng nhập'}
                </button>
              </form>

              <div className="my-7 h-px bg-white/10" />
              <p className="text-center text-subdued">
                {signup ? 'Đã có tài khoản? ' : 'Chưa có tài khoản? '}
                <Link
                  to={signup ? '/login' : '/signup'}
                  state={state}
                  replace
                  className="font-bold text-white underline-offset-4 hover:text-accent hover:underline"
                >
                  {signup ? 'Đăng nhập' : 'Đăng ký Spotifree'}
                </Link>
              </p>
            </Panel>
          )}
        </main>
      </div>
    </div>
  )
}

function Panel({ children }: { children: ReactNode }) {
  return <div className="rounded-[28px] bg-surface/80 p-7 ring-1 ring-white/10 backdrop-blur-xl md:p-9">{children}</div>
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="mb-4 block">
      <span className="mb-1.5 block text-sm font-bold">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-xs text-subdued">{hint}</span>}
    </label>
  )
}

const inputCls =
  'h-12 w-full rounded-xl bg-elevated px-4 text-[15px] text-white ring-1 ring-white/10 outline-none transition placeholder:text-white/35 hover:ring-white/20 focus:ring-2 focus:ring-accent'
const primaryBtn =
  'bg-brand flex h-12 items-center justify-center gap-2 rounded-full px-6 font-bold text-on-accent transition enabled:hover:brightness-110 hover:brightness-110 disabled:opacity-60'
