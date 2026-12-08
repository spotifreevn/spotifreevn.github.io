// Lists Vietnamese texts that have no English in src/i18n/en.ts, and English entries whose {0} {1}…
// don't match the Vietnamese. Run: node scripts/check-i18n.mjs  (exits 1 when something is missing)
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const src = join(root, 'src')
const VI = /[àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵđ]/i
// Files whose plain strings are shown through t(x) somewhere else.
const DATA = ['data/catalog.ts', 'data/updates.ts', 'lib/errors.ts', 'components/contexts.tsx']

const ESC = { n: '\n', t: '\t', r: '\r' }
const unquote = (_q, body) =>
  body.replace(/\\(u\{[0-9a-f]+\}|u[0-9a-f]{4}|.)/gi, (_, c) =>
    c[0] === 'u' && c.length > 1 ? String.fromCodePoint(parseInt(c.replace(/[u{}]/g, ''), 16)) : (ESC[c] ?? c),
  )
const STRING = /(["'`])((?:\\.|(?!\1)[^\\])*)\1/g

function stripComments(code) {
  // Only comments that start a line: "image/*" or "https://" inside strings must stay.
  return code.replace(/^\s*\/\*[\s\S]*?\*\//gm, '').replace(/^\s*\/\/.*$/gm, '')
}

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))
const wanted = new Map()
for (const file of walk(src).filter((f) => /\.tsx?$/.test(f) && !f.includes(join('src', 'i18n')))) {
  const rel = relative(src, file).split('\\').join('/')
  const code = stripComments(readFileSync(file, 'utf8'))
  for (const m of code.matchAll(/\bt\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) if (!m[2].includes('${')) wanted.set(unquote(m[1], m[2]), rel)
  if (DATA.includes(rel))
    for (const m of code.matchAll(STRING)) {
      const text = unquote(m[1], m[2])
      if (VI.test(text) && !text.includes('${') && !/(section|id):\s*$/.test(code.slice(Math.max(0, m.index - 12), m.index)))
        wanted.set(text, rel)
    }
}
wanted.set('Đĩa đơn', 'album type')
for (const f of ['setup.sql', 'stats.sql', 'features.sql', 'security.sql', 'gifts.sql']) {
  const sql = readFileSync(join(root, 'supabase', f), 'utf8')
  for (const m of sql.matchAll(/raise exception '((?:[^']|'')+)'/g))
    if (VI.test(m[1])) wanted.set(m[1].replace(/''/g, "'"), 'supabase/' + f)
}

const { EN } = await import(new URL('../src/i18n/en.ts', import.meta.url))
const holes = (s) =>
  [...s.matchAll(/\{\d+\}/g)]
    .map((m) => m[0])
    .sort()
    .join()
let problems = 0
for (const [vi, where] of wanted)
  if (!(vi in EN)) {
    problems++
    console.log(`thiếu  ${where}: ${vi}`)
  }
for (const [vi, en] of Object.entries(EN))
  for (const part of en.split('|'))
    if (holes(part) !== holes(vi)) {
      problems++
      console.log(`lệch {n}  ${vi}  →  ${en}`)
    }
console.log(problems ? `${problems} chỗ cần sửa` : `Đủ bản dịch cho ${wanted.size} câu`)
process.exit(problems ? 1 : 0)
