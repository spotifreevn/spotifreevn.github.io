// Spotifree for Windows: an Electron shell around the web app.
const { app, BrowserWindow, Menu, session, shell } = require('electron')
const path = require('node:path')

const DEV_URL = process.env.SPOTIFREE_DEV_URL // set by scripts/dev-desktop.mjs

// Only one Spotifree window; a second launch focuses the first.
if (!app.requestSingleInstanceLock()) {
  app.quit()
}

let win = null

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 820,
    minHeight: 560,
    title: 'Spotifree',
    backgroundColor: '#0c0a09',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    // Native window buttons drawn over the app, on a clear background so the wallpaper behind
    // the glass (Kính lỏng) runs right up to the window's edge.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#d8cec4', height: 32 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Keep timers at full speed in the background, so crossfades stay smooth when minimised.
      backgroundThrottling: false,
    },
  })

  Menu.setApplicationMenu(null)
  win.once('ready-to-show', () => win.show())

  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    const allowed = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file:')
    if (!allowed) {
      e.preventDefault()
      if (/^https?:/.test(url)) shell.openExternal(url)
    }
  })

  if (DEV_URL) {
    win.loadURL(DEV_URL)
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist-desktop', 'index.html'))
  }
}

app.on('second-instance', () => {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
})

app.whenReady().then(() => {
  // The app is loaded from disk, which sends no Referer; YouTube's embedded
  // player needs one to identify the site it is embedded in.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube.com/*', 'https://www.youtube-nocookie.com/*'] },
    (details, callback) => {
      details.requestHeaders.Referer ??= 'https://spotifreevn.github.io/'
      callback({ requestHeaders: details.requestHeaders })
    },
  )
  createWindow()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
})
