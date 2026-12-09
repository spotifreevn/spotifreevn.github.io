import { splitNames } from './names'
import { supabase, type DbArtist } from './supabase'
import { viError } from './errors'

/** Studio helpers shared by the forms and the bulk import. */

const ext = (f: File) => f.name.split('.').pop()?.toLowerCase() || 'bin'

// Files never change once uploaded (each gets a new name), so browsers and the CDN may keep them for a
// year: listening again on the same device doesn't download them again (Supabase's free bandwidth is limited).
export async function uploadFile(bucket: 'audio' | 'images', file: File) {
  const path = `${new Date().getFullYear()}/${crypto.randomUUID()}.${ext(file)}`
  const { error } = await supabase!.storage
    .from(bucket)
    .upload(path, file, { contentType: file.type, upsert: false, cacheControl: '31536000' })
  if (error) throw new Error(`Không tải được "${file.name}": ${viError(error.message)}`)
  return { path, url: supabase!.storage.from(bucket).getPublicUrl(path).data.publicUrl }
}

/** The artist with this name (capital letters don't matter), or null. */
export async function findArtist(name: string) {
  const like = name.replace(/[\\%_]/g, (c) => '\\' + c)
  const { data } = await supabase!.from('artists').select('*').ilike('name', like).limit(1).maybeSingle()
  return data as DbArtist | null
}

/** The artist (singer, group or band) with this name, created if it doesn't exist yet. */
export async function ensureArtist(name: string): Promise<string> {
  const found = await findArtist(name)
  if (found) return found.id
  const made = await supabase!.from('artists').insert({ name }).select('id').single()
  if (made.error)
    throw new Error(
      /column "kind"/.test(made.error.message)
        ? 'Cơ sở dữ liệu chưa cập nhật: chạy đoạn SQL bỏ cột "kind" trong Supabase (SQL Editor) rồi thử lại.'
        : `Không tạo được nghệ sĩ "${name}": ${viError(made.error.message)}`,
    )
  return made.data.id
}

/**
 * Who a release belongs to. Several artists ("Wala, Thắng, Kế Phúc") are each
 * created if new, and the release is saved under that combined name: the app
 * then lists it in every one of their discographies.
 */
export async function ensureReleaseOwner(input: string) {
  const names = splitNames(input)
  if (names.length <= 1) return ensureArtist(names[0] ?? input.trim())
  for (const n of names) await ensureArtist(n)
  return ensureArtist(names.join(', '))
}

/** Length of an audio file in seconds, read from the file itself. */
export function audioDuration(file: File) {
  return new Promise<number | null>((resolve) => {
    const a = new Audio()
    const url = URL.createObjectURL(file)
    a.preload = 'metadata'
    a.onloadedmetadata = () => {
      resolve(isFinite(a.duration) ? Math.round(a.duration) : null)
      URL.revokeObjectURL(url)
    }
    a.onerror = () => resolve(null)
    a.src = url
  })
}
