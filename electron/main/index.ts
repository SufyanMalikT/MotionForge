import { app, BrowserWindow, ipcMain } from 'electron'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { IPC_CHANNELS } from '../../shared/types'

let mainWindow: BrowserWindow | null = null

function getDevelopmentRendererUrl(): string | undefined {
  const configuredUrl = process.env.ELECTRON_RENDERER_URL
  if (app.isPackaged || !configuredUrl) {
    return undefined
  }

  const url = new URL(configuredUrl)
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.port !== '5173' ||
    url.pathname !== '/'
  ) {
    throw new Error('The development renderer URL must use the configured local Vite server.')
  }

  return url.href
}

const rendererUrl = getDevelopmentRendererUrl()
const rendererHtmlPath = resolve(__dirname, '../renderer/index.html')
const rendererFileUrl = pathToFileURL(rendererHtmlPath).href

function isTrustedRendererUrl(url: string): boolean {
  if (rendererUrl) {
    try {
      const candidate = new URL(url)
      const trusted = new URL(rendererUrl)
      return candidate.origin === trusted.origin && candidate.pathname === trusted.pathname
    } catch {
      return false
    }
  }

  try {
    return new URL(url).href === rendererFileUrl
  } catch {
    return false
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.getAppVersion, (event, ...args: unknown[]) => {
    const senderFrame = event.senderFrame
    if (
      !mainWindow ||
      mainWindow.isDestroyed() ||
      event.sender !== mainWindow.webContents ||
      !senderFrame ||
      senderFrame !== mainWindow.webContents.mainFrame ||
      !isTrustedRendererUrl(senderFrame.url)
    ) {
      throw new Error('Rejected IPC request from an untrusted renderer.')
    }

    if (args.length !== 0) {
      throw new Error('Unexpected payload for app version request.')
    }

    return app.getVersion()
  })
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 800,
    minHeight: 560,
    title: 'MotionForge',
    webPreferences: {
      preload: resolve(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow = window

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url)) {
      event.preventDefault()
    }
  })

  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null
    }
  })

  const loadPromise = rendererUrl
    ? window.loadURL(rendererUrl)
    : window.loadFile(rendererHtmlPath)
  void loadPromise.catch((error: unknown) => {
    console.error('Failed to load the local renderer:', error)
    window.destroy()
  })
}

registerIpcHandlers()

void app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
}).catch((error: unknown) => {
  console.error('Failed to start MotionForge:', error)
  app.quit()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
