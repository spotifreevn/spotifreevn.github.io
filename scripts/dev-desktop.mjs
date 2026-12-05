// Runs the Vite dev server and opens it in the Electron window (with hot reload).
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const electronPath = require('electron') // path to electron.exe (downloaded on first use)

const server = await createServer()
await server.listen()
const url = server.resolvedUrls.local[0]
console.log(`Vite: ${url}`)

const child = spawn(electronPath, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, SPOTIFREE_DEV_URL: url },
})

child.on('close', async (code) => {
  await server.close()
  process.exit(code ?? 0)
})
