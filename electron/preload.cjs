// Tells the web app it is running inside the Windows app (see src/lib/platform.ts).
const { contextBridge } = require('electron')

contextBridge.exposeInMainWorld('spotifree', {
  isElectron: true,
  platform: process.platform,
})
