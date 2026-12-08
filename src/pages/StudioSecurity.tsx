import { KeyRound, Loader2, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { confirmDialog } from '../components/ConfirmDialog'
import { supabase } from '../lib/supabase'
import { signOut } from '../store/auth'
import { toast } from '../store/ui'
import { SmallButton } from './StudioLyricsSync'
import { viError } from '../lib/errors'

/**
 * Two-step sign-in (TOTP: Google Authenticator, Microsoft Authenticator, 1Password…) for the
 * Studio. Once an admin turns it on, the database only treats them as an admin after this
 * sign-in has passed the code (see is_admin() in supabase/security.sql), so a leaked password
 * alone can't change the music or anyone's account.
 */

type Level = 'aal1' | 'aal2' | null
export interface Assurance {
  current: Level
  next: Level
  refresh: () => Promise<void>
}

/** Where this sign-in stands: `next === 'aal2'` means 2FA is on for the account. */
export function useAssurance(): Assurance | null {
  const [state, setState] = useState<{ current: Level; next: Level } | null>(null)
  const refresh = useCallback(async () => {
    if (!supabase) return
    const token = (await supabase.auth.getSession()).data.session?.access_token
    // With the token, the factors are read from the server, so 2FA turned on from another
    // device counts here too (the saved copy of the account wouldn't know).
    const { data } = token ? await supabase.auth.mfa.getAuthenticatorAssuranceLevel(token) : { data: null }
    setState({ current: (data?.currentLevel as Level) ?? null, next: (data?.nextLevel as Level) ?? null })
  }, [])
  useEffect(() => {
    if (!supabase) return
    void refresh()
    // Calling Supabase inside the auth callback can deadlock it, so read on the next tick.
    const { data } = supabase.auth.onAuthStateChange(() => {
      setTimeout(() => void refresh(), 0)
    })
    return () => data.subscription.unsubscribe()
  }, [refresh])
  return state ? { ...state, refresh } : null
}

const CODE = /^\d{6}$/
const codeError = (message: string) =>
  /expired|invalid|incorrect/i.test(message)
    ? 'Mã không đúng hoặc đã hết hạn. Mã đổi mỗi 30 giây, hãy nhập mã đang hiện trên ứng dụng.'
    : /rate|too many/i.test(message)
      ? 'Thử sai quá nhiều lần. Đợi vài phút rồi thử lại.'
      : message

function CodeInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      inputMode="numeric"
      autoComplete="one-time-code"
      autoFocus={autoFocus}
      aria-label="Mã 6 số"
      placeholder="000000"
      className="w-44 rounded-xl bg-white/[0.06] px-4 py-3 text-center font-mono text-2xl tracking-[0.3em] ring-1 ring-white/15 outline-none placeholder:text-white/20 focus:ring-accent"
    />
  )
}

/** Shown instead of the Studio when the account has 2FA on and this sign-in hasn't passed it. */
export function MfaChallenge({ onDone }: { onDone: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase || !CODE.test(code)) return
    setBusy(true)
    setError('')
    const { data, error: listError } = await supabase.auth.mfa.listFactors()
    const factor = data?.totp[0]
    if (listError || !factor) {
      setError(listError ? viError(listError.message) : 'Không tìm thấy ứng dụng xác minh của tài khoản này.')
      setBusy(false)
      return
    }
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
    if (verifyError) {
      setError(codeError(verifyError.message))
      setCode('')
      setBusy(false)
      return
    }
    await onDone()
    setBusy(false)
  }

  return (
    <form onSubmit={submit} className="mx-auto mt-10 max-w-md rounded-3xl bg-surface p-7 ring-1 ring-white/10" aria-label="Xác minh 2 lớp">
      <span className="bg-brand flex h-12 w-12 items-center justify-center rounded-2xl text-on-accent">
        <ShieldCheck size={22} />
      </span>
      <h1 className="mt-4 text-xl leading-[1.25] font-black tracking-[-0.01em]">Nhập mã xác minh</h1>
      <p className="mt-2 text-sm leading-relaxed text-subdued">
        Tài khoản này đã bật xác minh 2 lớp. Mở ứng dụng xác minh trên điện thoại (Google Authenticator, Microsoft Authenticator…) và nhập
        mã 6 số của Spotifree.
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <CodeInput value={code} onChange={setCode} autoFocus />
        <button
          type="submit"
          disabled={busy || !CODE.test(code)}
          className="bg-brand flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold text-on-accent disabled:opacity-50"
        >
          {busy && <Loader2 size={16} className="animate-spin" />} Xác minh
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-300">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={() => void signOut()}
        className="mt-6 flex items-center gap-1.5 text-sm font-semibold text-subdued hover:text-white"
      >
        <LogOut size={15} /> Đăng xuất
      </button>
    </form>
  )
}

/** Reminder above the Studio while the admin account has no 2FA. */
export function MfaReminder({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-400/10 p-4 ring-1 ring-amber-300/30">
      <ShieldAlert size={20} className="shrink-0 text-amber-300" />
      <p className="min-w-0 flex-1 text-sm leading-relaxed text-amber-50/90">
        Tài khoản quản trị chưa bật <b>xác minh 2 lớp</b>. Nếu ai đó biết mật khẩu, họ có thể sửa thư viện nhạc và tài khoản người nghe.
      </p>
      <SmallButton onClick={onOpen}>Bật ngay</SmallButton>
    </div>
  )
}

type Setup = { id: string; qr: string; secret: string }

/** Supabase sends the QR as `data:image/svg+xml;utf-8,<svg…>` with the markup unescaped; escape it so every browser draws it. */
function qrSrc(qr: string) {
  const comma = qr.indexOf(',')
  const svg = qr.slice(comma + 1)
  return svg.trimStart().startsWith('<') ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : qr
}

/** Studio → Bảo mật: turn 2FA on or off, and check the database is enforcing it. */
export function SecurityPanel({ assurance }: { assurance: Assurance }) {
  const [factorId, setFactorId] = useState<string | null | undefined>(undefined)
  /** null = security.sql hasn't been run yet. */
  const [server, setServer] = useState<{ mfa_enforced: boolean } | null | undefined>(undefined)
  const [setup, setSetup] = useState<Setup | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!supabase) return
    const [{ data }, status] = await Promise.all([supabase.auth.mfa.listFactors(), supabase.rpc('security_status')])
    setFactorId(data?.totp[0]?.id ?? null)
    setServer(status.error ? null : (status.data as { mfa_enforced: boolean }))
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const start = async () => {
    if (!supabase) return
    setBusy(true)
    setError('')
    // A setup that was started and never finished blocks a new one: clear it first.
    const { data } = await supabase.auth.mfa.listFactors()
    for (const f of data?.all ?? []) if (f.status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: f.id })
    const { data: made, error: enrollError } = await supabase.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Spotifree Studio',
      issuer: 'Spotifree',
    })
    if (enrollError || !made) setError(enrollError ? viError(enrollError.message) : 'Không bắt đầu được.')
    else setSetup({ id: made.id, qr: qrSrc(made.totp.qr_code), secret: made.totp.secret })
    setBusy(false)
  }

  const finish = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase || !setup || !CODE.test(code)) return
    setBusy(true)
    setError('')
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.id, code })
    if (verifyError) {
      setError(codeError(verifyError.message))
      setCode('')
    } else {
      setSetup(null)
      setCode('')
      toast('Đã bật xác minh 2 lớp')
      await Promise.all([load(), assurance.refresh()])
    }
    setBusy(false)
  }

  const cancel = async () => {
    if (supabase && setup) await supabase.auth.mfa.unenroll({ factorId: setup.id })
    setSetup(null)
    setCode('')
    setError('')
  }

  const turnOff = async () => {
    if (!supabase || !factorId) return
    const ok = await confirmDialog({
      title: 'Tắt xác minh 2 lớp?',
      message:
        'Sau khi tắt, chỉ cần mật khẩu là vào được Studio. Ai biết mật khẩu của bạn sẽ sửa được thư viện nhạc và tài khoản người nghe.',
      confirmLabel: 'Tắt',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    const { error: offError } = await supabase.auth.mfa.unenroll({ factorId })
    if (offError) setError(viError(offError.message))
    else {
      await supabase.auth.refreshSession()
      toast('Đã tắt xác minh 2 lớp')
      await Promise.all([load(), assurance.refresh()])
    }
    setBusy(false)
  }

  return (
    <section className="rounded-3xl bg-surface/80 p-5 ring-1 ring-white/[0.08] md:p-6" aria-label="Bảo mật">
      <div className="flex flex-wrap items-start gap-4">
        <span className="bg-brand flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-on-accent">
          <ShieldCheck size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-[1.25] font-extrabold tracking-[-0.01em]">Xác minh 2 lớp</h2>
          <p className="mt-0.5 max-w-2xl text-sm leading-relaxed text-subdued">
            Mỗi lần đăng nhập Studio, ngoài mật khẩu bạn nhập thêm mã 6 số từ ứng dụng trên điện thoại. Lộ mật khẩu thì người khác vẫn không
            vào được vì không có điện thoại của bạn.
          </p>
        </div>
        {factorId !== undefined && (
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${factorId ? 'bg-jade/15 text-jade' : 'bg-amber-400/15 text-amber-300'}`}
          >
            {factorId ? 'Đang bật' : 'Chưa bật'}
          </span>
        )}
      </div>

      {server === null && (
        <p className="mt-4 rounded-2xl bg-amber-400/10 p-4 text-sm leading-relaxed text-amber-50/90 ring-1 ring-amber-300/30">
          Cơ sở dữ liệu chưa kiểm tra mã 2 lớp. Mở Supabase → SQL Editor, dán toàn bộ file{' '}
          <code className="rounded bg-white/10 px-1.5 py-0.5">supabase/security.sql</code> rồi bấm Run. Chưa chạy file này thì mã chỉ chặn ở
          giao diện Studio.
        </p>
      )}

      <div className="mt-5">
        {factorId === undefined ? (
          <Loader2 size={20} className="animate-spin text-subdued" />
        ) : setup ? (
          <form onSubmit={finish} className="grid gap-5 md:grid-cols-[auto_minmax(0,1fr)]">
            <img src={setup.qr} alt="Mã QR để thêm Spotifree vào ứng dụng xác minh" className="h-48 w-48 rounded-2xl bg-white p-2" />
            <div className="min-w-0 text-sm leading-relaxed">
              <ol className="list-decimal space-y-1.5 pl-5 text-white/85">
                <li>Cài Google Authenticator hoặc Microsoft Authenticator trên điện thoại.</li>
                <li>Trong ứng dụng, chọn thêm tài khoản → quét mã QR bên cạnh.</li>
                <li>Nhập mã 6 số ứng dụng hiện ra cho Spotifree.</li>
              </ol>
              <p className="mt-3 text-subdued">Không quét được? Nhập khóa này vào ứng dụng:</p>
              <code className="mt-1 block rounded-lg bg-white/[0.06] px-3 py-2 font-mono text-xs break-all select-all">{setup.secret}</code>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <CodeInput value={code} onChange={setCode} autoFocus />
                <button
                  type="submit"
                  disabled={busy || !CODE.test(code)}
                  className="bg-brand flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold text-on-accent disabled:opacity-50"
                >
                  {busy && <Loader2 size={16} className="animate-spin" />} Bật xác minh 2 lớp
                </button>
                <SmallButton onClick={() => void cancel()} disabled={busy}>
                  Hủy
                </SmallButton>
              </div>
            </div>
          </form>
        ) : factorId ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-sm leading-relaxed text-white/85">
              Lần đăng nhập Studio sau sẽ hỏi mã 6 số. Mất điện thoại: vào Supabase → SQL Editor và chạy lệnh khôi phục ghi ở đầu file{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5">supabase/security.sql</code>.
            </p>
            <SmallButton onClick={() => void turnOff()} disabled={busy}>
              Tắt xác minh 2 lớp
            </SmallButton>
          </div>
        ) : (
          <button
            onClick={() => void start()}
            disabled={busy}
            className="bg-brand flex items-center gap-2 rounded-full px-6 py-3 text-sm font-bold text-on-accent disabled:opacity-50"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <KeyRound size={16} />} Bật xác minh 2 lớp
          </button>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-300">
            {error}
          </p>
        )}
      </div>
    </section>
  )
}
