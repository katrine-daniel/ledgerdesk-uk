import { app, BrowserWindow, ipcMain, Menu, session, shell } from 'electron'
import { join } from 'node:path'
import { IPC_CHANNELS } from '@shared/ipc-contract'
import { bootstrap } from './bootstrap'
import { createRouter } from './ipc/router'
import type { Db } from './db/database'

// Allow tests to isolate their data with LEDGERDESK_USER_DATA.
if (process.env.LEDGERDESK_USER_DATA) app.setPath('userData', process.env.LEDGERDESK_USER_DATA)

let db: Db | null = null
const isDev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    title: 'LedgerDesk UK',
    backgroundColor: '#f1f5f9',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false
    }
  })
  win.once('ready-to-show', () => win.show())
  // Never let the renderer open new windows or navigate away; external links go to the browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault()
  })
  if (isDev) void win.loadURL(process.env.ELECTRON_RENDERER_URL!)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
  return win
}

function isTrustedSender(frameUrl: string | undefined): boolean {
  if (!frameUrl) return false
  if (frameUrl.startsWith('file://')) return true
  return isDev && frameUrl.startsWith(process.env.ELECTRON_RENDERER_URL!)
}

app.whenReady().then(async () => {
  const dbPath = join(app.getPath('userData'), 'ledgerdesk.db')
  db = await bootstrap(dbPath)
  const handle = createRouter(db, {
    name: 'LedgerDesk UK',
    version: app.getVersion(),
    databasePath: dbPath,
    electron: process.versions.electron,
    node: process.versions.node
  })
  for (const channel of IPC_CHANNELS) {
    ipcMain.handle(channel, async (event, payload) => {
      if (!isTrustedSender(event.senderFrame?.url)) {
        return { ok: false, error: { code: 'FORBIDDEN', message: 'Untrusted sender' } }
      }
      return handle(channel, payload)
    })
  }

  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false))
  Menu.setApplicationMenu(null)
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
}).catch((err) => {
  console.error('LedgerDesk failed to start', err)
  app.exit(1)
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  void db?.$disconnect()
})
