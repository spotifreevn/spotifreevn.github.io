// Builds public/deezer-bridge.html from scripts/deezer-bridge.src.js.
//
// Deezer's API answers browsers only as JSONP (a script from api.deezer.com), which the app's
// Content-Security-Policy rightly refuses. Studio runs those scripts in this page instead, inside an
// <iframe sandbox="allow-scripts">: an opaque origin with no access to the app's storage, session or
// pages, that may run only its own script (pinned by hash) and Deezer's, and only for the few read-only
// API paths Studio uses. Run `node scripts/build-deezer-bridge.mjs` after changing the script.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

// On one line: Git may turn line endings into CRLF on Windows, which would change the script and its hash.
const js = readFileSync(new URL('./deezer-bridge.src.js', import.meta.url), 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim())
  .join('')
const hash = createHash('sha256').update(js).digest('base64')
const csp = `default-src 'none'; script-src 'sha256-${hash}' https://api.deezer.com`
const html = `<!doctype html>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<meta name="referrer" content="no-referrer" />
<title>Spotifree Studio: Deezer</title>
<script>${js}</script>
`
writeFileSync(new URL('../public/deezer-bridge.html', import.meta.url), html)
console.log('public/deezer-bridge.html', `sha256-${hash}`)
