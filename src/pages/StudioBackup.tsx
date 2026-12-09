import { Check, Database, Download, FileArchive, Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { ZipWriter, backupJson, loadBackup, mediaOf, saveFile, today, type Backup } from '../lib/backup'
import { Modal } from './StudioModal'

const mb = (bytes: number) => `${(bytes / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: bytes < 1e7 ? 1 : 0 })} MB`

const count = (b: Backup) =>
  `${b.tables.songs?.length ?? 0} bài hát, ${b.tables.albums?.length ?? 0} album, ${b.tables.artists?.length ?? 0} nghệ sĩ`

/** Studio header → "Tải bản sao lưu": the library (and optionally its files) saved to this computer. */
export function BackupButton() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2.5 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/10"
      >
        <Download size={15} /> Tải bản sao lưu
      </button>
      {open && <BackupDialog onClose={() => setOpen(false)} />}
    </>
  )
}

type State =
  | { step: 'idle' }
  | { step: 'data' }
  | { step: 'files'; i: number; n: number; bytes: number }
  | { step: 'done'; msg: string; warn?: string }
  | { step: 'error'; msg: string }

function BackupDialog({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<State>({ step: 'idle' })
  const stop = useRef(false)
  const busy = state.step === 'data' || state.step === 'files'

  const dataOnly = async () => {
    setState({ step: 'data' })
    try {
      const b = await loadBackup()
      const blob = backupJson(b)
      saveFile(blob, `spotifree-sao-luu-${today()}.json`)
      setState({ step: 'done', msg: `Đã tải ${count(b)} (${mb(blob.size)}).`, warn: skippedNote(b) })
    } catch (err) {
      setState({ step: 'error', msg: `Không tải được dữ liệu: ${(err as Error).message}` })
    }
  }

  const withFiles = async () => {
    stop.current = false
    setState({ step: 'data' })
    try {
      const b = await loadBackup()
      const files = mediaOf(b)
      const zip = new ZipWriter()
      zip.add('spotifree-du-lieu.json', new Uint8Array(await backupJson(b).arrayBuffer()))
      const failed: string[] = []
      let done = 0
      let bytes = 0
      setState({ step: 'files', i: 0, n: files.length, bytes: 0 })
      // A few at a time; each one is added as soon as it arrives.
      let next = 0
      const worker = async () => {
        while (next < files.length && !stop.current) {
          const f = files[next++]
          try {
            const res = await fetch(f.url)
            if (!res.ok) throw new Error(String(res.status))
            const data = new Uint8Array(await res.arrayBuffer())
            zip.add(f.name, data)
            bytes += data.length
          } catch {
            failed.push(f.name)
          }
          setState({ step: 'files', i: ++done, n: files.length, bytes })
        }
      }
      await Promise.all(Array.from({ length: 4 }, worker))
      if (stop.current) {
        setState({ step: 'idle' })
        return
      }
      if (failed.length) zip.add('khong-tai-duoc.txt', new TextEncoder().encode(failed.join('\n')))
      const blob = zip.finish()
      saveFile(blob, `spotifree-sao-luu-${today()}.zip`)
      setState({
        step: 'done',
        msg: `Đã tải ${count(b)} cùng ${files.length - failed.length} file nhạc và ảnh (${mb(blob.size)}).`,
        warn: [failed.length ? `${failed.length} file không tải được (danh sách trong khong-tai-duoc.txt).` : '', skippedNote(b)]
          .filter(Boolean)
          .join(' '),
      })
    } catch (err) {
      setState({ step: 'error', msg: (err as Error).message })
    }
  }

  const option =
    'flex w-full items-start gap-3.5 rounded-2xl bg-white/[0.04] p-4 text-left ring-1 ring-white/10 transition hover:bg-white/[0.07] hover:ring-white/20 disabled:opacity-50'
  return (
    <Modal title="Tải bản sao lưu" onClose={() => !busy && onClose()}>
      <p className="text-sm leading-relaxed text-subdued">
        Lưu một bản thư viện nhạc về máy này, phòng khi Supabase bị tạm dừng hay mất dữ liệu. Chỉ đọc, không thay đổi gì trên Supabase.
      </p>
      <div className="mt-5 space-y-3">
        <button type="button" disabled={busy} onClick={() => void dataOnly()} className={option}>
          <Database size={22} className="mt-0.5 shrink-0 text-accent" />
          <span>
            <span className="block font-bold">Chỉ dữ liệu (.json)</span>
            <span className="mt-0.5 block text-[13px] leading-relaxed text-subdued">
              Nghệ sĩ, album, bài hát, thể loại, lời bài hát, lượt nghe. File nhẹ, tải trong vài giây.
            </span>
          </span>
        </button>
        <button type="button" disabled={busy} onClick={() => void withFiles()} className={option}>
          <FileArchive size={22} className="mt-0.5 shrink-0 text-accent" />
          <span>
            <span className="block font-bold">Dữ liệu và file nhạc, ảnh (.zip)</span>
            <span className="mt-0.5 block text-[13px] leading-relaxed text-subdued">
              Đầy đủ nhất: thêm file nhạc của mọi bài, ảnh bìa và ảnh nghệ sĩ. File lớn (mỗi bài vài MB), tính vào băng thông miễn phí 5
              GB/tháng của Supabase, nên chỉ thỉnh thoảng mới tải. Dùng máy tính, không dùng điện thoại.
            </span>
          </span>
        </button>
      </div>

      {state.step !== 'idle' && (
        <div className="mt-5 rounded-2xl bg-white/[0.03] p-4 text-sm ring-1 ring-white/[0.08]" role="status">
          {state.step === 'data' && (
            <p className="flex items-center gap-2">
              <Loader2 size={15} className="animate-spin text-accent" /> Đang đọc dữ liệu…
            </p>
          )}
          {state.step === 'files' && (
            <>
              <div className="flex items-center gap-2">
                <Loader2 size={15} className="animate-spin text-accent" />
                <span className="min-w-0 flex-1">
                  Đang tải file {state.i}/{state.n} · {mb(state.bytes)}
                </span>
                <button
                  type="button"
                  onClick={() => (stop.current = true)}
                  className="rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-white/15 hover:bg-white/10"
                >
                  Dừng
                </button>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="bg-brand h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${(state.i / Math.max(1, state.n)) * 100}%` }}
                />
              </div>
            </>
          )}
          {state.step === 'done' && (
            <>
              <p className="flex items-start gap-2 font-semibold text-jade">
                <Check size={16} className="mt-0.5 shrink-0" /> {state.msg}
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-subdued">
                File nằm trong thư mục Tải về (Downloads). Nên chép thêm sang Google Drive hoặc USB.
                {state.warn ? ` ${state.warn}` : ''}
              </p>
            </>
          )}
          {state.step === 'error' && <p className="text-red-300">{state.msg}</p>}
        </div>
      )}
    </Modal>
  )
}

const skippedNote = (b: Backup) => (b.skipped.length ? `Bỏ qua ${b.skipped.join(', ')} (chưa được tạo trên Supabase).` : '')
