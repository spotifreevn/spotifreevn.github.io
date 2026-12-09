import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Content-Security-Policy for the built site and the Windows app. Only the app's own code may run
 * (no scripts from other sites, no inline scripts), so a song title or profile name that sneaks HTML
 * in can't execute anything, and the page can only talk to Spotifree's own database (Supabase) and
 * LRCLIB (lyrics), plus what Studio looks songs and artists up in (Apple; artist photos from Spotify and
 * YouTube, looked up by the Supabase function artist-info), and the Spotify catalog through the function spotify, whose songs play in Spotify's embed (frame-src) or, for listeners signed in with Spotify Premium, through Spotify's Web Playback SDK (sdk.scdn.co, api/accounts.spotify.com). GitHub Pages can't send headers, so it goes in a <meta> tag; that is also why
 * framing is blocked in main.tsx rather than with frame-ancestors.
 * Skipped by `vite dev`, whose hot reload needs inline scripts.
 */
function csp(supabaseUrl: string): Plugin {
  const db = supabaseUrl.replace(/\/+$/, '') || 'https://*.supabase.co'
  const policy = [
    "default-src 'self'",
    // Spotify's Web Playback SDK (loaded only for listeners who sign in to Spotify).
    "script-src 'self' https://sdk.scdn.co",
    // The analysis worker is built into the page and started from a blob: address.
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    // Covers: Supabase storage, Jamendo, Google profile pictures, pictures picked on the device.
    "img-src 'self' data: blob: https:",
    `media-src 'self' blob: ${db} https://*.jamendo.com https://*.scdn.co https://*.spotifycdn.com`,
    `connect-src 'self' blob: data: ${db} ${db.replace(/^https:/, 'wss:')} https://lrclib.net https://itunes.apple.com https://*.mzstatic.com https://*.jamendo.com https://i.scdn.co https://yt3.googleusercontent.com https://yt3.ggpht.com https://accounts.spotify.com https://api.spotify.com https://*.spotify.com wss://*.spotify.com https://*.scdn.co https://*.spotifycdn.com`,
    // Spotify's official embed player, and the Web Playback SDK's own frame (it plays the protected audio).
    'frame-src https://open.spotify.com https://sdk.scdn.co',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'spotifree-csp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
      { tag: 'meta', attrs: { name: 'referrer', content: 'strict-origin-when-cross-origin' }, injectTo: 'head-prepend' },
    ],
  }
}

// `--mode desktop` builds for the Windows app, which loads files from disk,
// so asset paths must be relative. BASE_PATH serves the web app from a
// sub-folder, e.g. BASE_PATH=/spotifree/ for GitHub Pages.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    base: mode === 'desktop' ? './' : (process.env.BASE_PATH ?? '/'),
    plugins: [react(), tailwindcss(), csp(env.VITE_SUPABASE_URL ?? '')],
    build: {
      outDir: mode === 'desktop' ? 'dist-desktop' : 'dist',
    },
  }
})
