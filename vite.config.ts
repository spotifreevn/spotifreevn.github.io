import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Content-Security-Policy for the Windows app: its own code plus YouTube's
 * player API, the YouTube player frame, and audio/images from anywhere over HTTPS.
 */
const desktopCsp: Plugin = {
  name: 'spotifree-desktop-csp',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'self'; script-src 'self' https://www.youtube.com https://s.ytimg.com; frame-src https://www.youtube.com https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: https:; connect-src 'self' https:",
      },
      injectTo: 'head-prepend',
    },
  ],
}

// `--mode desktop` builds for the Windows app, which loads files from disk,
// so asset paths must be relative. BASE_PATH serves the web app from a
// sub-folder, e.g. BASE_PATH=/spotifree/ for GitHub Pages.
export default defineConfig(({ mode }) => ({
  base: mode === 'desktop' ? './' : (process.env.BASE_PATH ?? '/'),
  plugins: [react(), tailwindcss(), ...(mode === 'desktop' ? [desktopCsp] : [])],
  build: {
    outDir: mode === 'desktop' ? 'dist-desktop' : 'dist',
  },
}))
