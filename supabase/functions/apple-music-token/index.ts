/**
 * Edge Function "apple-music-token": the MusicKit developer token for the web player.
 *
 * Apple's MusicKit on the Web needs a developer token in the browser: a JWT signed (ES256) with a
 * MusicKit private key (.p8) from the Apple Developer account. The key never leaves Supabase; only
 * the signed token does, valid for a limited time and only on Spotifree's own sites (`origin`).
 *
 * Secrets (Supabase → Edge Functions → Secrets), set by the developer, never committed:
 *   APPLE_MUSIC_TEAM_ID      Team ID (Apple Developer → Membership)
 *   APPLE_MUSIC_KEY_ID       Key ID of the MusicKit key
 *   APPLE_MUSIC_PRIVATE_KEY  The whole .p8 file ("-----BEGIN PRIVATE KEY----- …")
 *   APPLE_MUSIC_ORIGINS      Optional: allowed sites, comma separated (default below)
 *
 * GET or POST → { token, expiresAt } or 503 { error: 'not_configured' }.
 */

const DEFAULT_ORIGINS = ['https://spotifreevn.github.io', 'http://localhost:5173', 'http://localhost:4173']
/** Apple allows up to 6 months; a short life limits what a copied token is worth. */
const LIFETIME_S = 12 * 3600

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const reply = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', ...extra } })

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
const b64urlJson = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)))

/** The .p8 file (PKCS #8, PEM) as a signing key. Accepts the key pasted with literal "\n" too. */
async function importKey(pem: string) {
  const body = pem
    .replace(/\\n/g, '\n')
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
  return await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
}

/** ES256 JWT. WebCrypto's ECDSA signature is already r‖s (IEEE P1363), which is what JWS expects. */
export async function developerToken(teamId: string, keyId: string, pem: string, origins: string[], now = Math.floor(Date.now() / 1000)) {
  const header = { alg: 'ES256', kid: keyId, typ: 'JWT' }
  const claims = { iss: teamId, iat: now, exp: now + LIFETIME_S, origin: origins }
  const input = `${b64urlJson(header)}.${b64urlJson(claims)}`
  const key = await importKey(pem)
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(input)))
  return { token: `${input}.${b64url(sig)}`, expiresAt: (now + LIFETIME_S) * 1000 }
}

let cached: { token: string; expiresAt: number } | null = null

// Served on Supabase (Deno); imported by tests elsewhere, where it only exports developerToken.
if (typeof Deno !== 'undefined')
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
    if (req.method !== 'GET' && req.method !== 'POST') return reply(405, { error: 'method' })
    const teamId = Deno.env.get('APPLE_MUSIC_TEAM_ID')?.trim()
    const keyId = Deno.env.get('APPLE_MUSIC_KEY_ID')?.trim()
    const pem = Deno.env.get('APPLE_MUSIC_PRIVATE_KEY')
    if (!teamId || !keyId || !pem) return reply(503, { error: 'not_configured' })
    const origins = (Deno.env.get('APPLE_MUSIC_ORIGINS') ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    // A fresh token well before the old one runs out (browsers keep theirs up to an hour).
    if (!cached || cached.expiresAt - Date.now() < 2 * 3600_000) {
      try {
        cached = await developerToken(teamId, keyId, pem, origins.length ? origins : DEFAULT_ORIGINS)
      } catch (e) {
        return reply(500, { error: 'bad_key', message: `Khóa MusicKit không hợp lệ: ${e instanceof Error ? e.message : String(e)}` })
      }
    }
    return reply(200, cached, { 'Cache-Control': 'private, max-age=3600' })
  })
