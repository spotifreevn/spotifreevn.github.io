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
