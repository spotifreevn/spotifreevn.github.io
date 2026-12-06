/** "A, B, a" → ["A", "B"]: names separated by commas, without repeats. */
export function splitNames(s: string) {
  const seen = new Set<string>()
  return s
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()))
}

/** Join performer names like Spotify: "A, B & C". */
export function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`
}

// ---------- featured artists ("feat.") ----------
//
// Like on Spotify, a featured artist is named in the title: "1baihat (feat. Kế Phúc)".
// "với" / "with" is different: those artists are main artists of the release.

const FEAT_BRACKET = /\s*[([]\s*(?:feat\.?|ft\.?|featuring)\s+([^)\]]+)[)\]]/i
const FEAT_TAIL = /\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/i

/** A title split into its own name and the "feat." part: "1baihat (feat. Kế Phúc)" → "1baihat" + "Kế Phúc". */
export function splitFeat(title: string): { base: string; feat: string } {
  const m = title.match(FEAT_BRACKET) ?? title.match(FEAT_TAIL)
  if (!m || m.index === undefined) return { base: title.trim(), feat: '' }
  return { base: (title.slice(0, m.index) + title.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(), feat: m[1].trim() }
}

/** The names written in a "feat." part: "A, B & C" / "A và B" → ["A", "B", "C"]. */
export const featNames = (feat: string) => splitNames(feat.replace(/\s*&\s*|\s+và\s+/gi, ','))

/** Whether the title names this artist as featured (capitals ignored). */
export function isFeatured(title: string, name: string) {
  const n = name.trim().toLowerCase()
  return !!n && featNames(splitFeat(title).feat).some((x) => x.toLowerCase() === n)
}

/** "1baihat" + ["Kế Phúc"] → "1baihat (feat. Kế Phúc)"; any old "feat." part is replaced. */
export function withFeat(title: string, featured: string[]) {
  const { base } = splitFeat(title)
  return featured.length ? `${base} (feat. ${joinNames(featured)})` : base
}
