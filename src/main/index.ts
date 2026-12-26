import { app, BrowserWindow, dialog, Menu, nativeImage, Tray } from 'electron'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { TunnelController } from './controller'
import { registerIpcHandlers } from './ipc'
import { StorageService } from './storage'

app.setName('OpenRuAI')
app.setAppUserModelId('com.openruai.desktop')

const appDataDirectory = app.getPath('userData')
const installDirectory = dirname(app.getPath('exe'))
const portable = app.isPackaged && existsSync(join(installDirectory, 'settings-location.json'))
const dataDirectory = portable ? join(installDirectory, 'Data') : appDataDirectory
if (portable) {
  app.setPath('userData', dataDirectory)
  app.setPath('cache', join(dataDirectory, 'Cache'))
  app.setPath('crashDumps', join(dataDirectory, 'CrashDumps'))
  app.setPath('logs', join(dataDirectory, 'Logs'))
}

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let controller: TunnelController | undefined
let isQuitting = false
let quitStarted = false

if (!app.requestSingleInstanceLock()) app.quit()

function applicationIcon() {
  const path = app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'resources', 'icon.png')
  return nativeImage.createFromPath(path)
}

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 380,
    height: 680,
    minWidth: 380,
    maxWidth: 380,
    minHeight: 680,
    maxHeight: 680,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    title: 'OpenRuAI',
    icon: applicationIcon(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      mainWindow?.hide()
    }
  })
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    await mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    await mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function toggleWindow(): void {
  if (!mainWindow) {
    void createWindow()
    return
  }
  if (mainWindow.isVisible() && mainWindow.isFocused()) mainWindow.hide()
  else {
    mainWindow.show()
    mainWindow.focus()
  }
}

function createTray(): void {
  tray = new Tray(applicationIcon())
  tray.setToolTip('OpenRuAI — сплит-туннель для ИИ')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Показать / скрыть', click: toggleWindow },
    { type: 'separator' },
    { label: 'Выйти', click: () => void quitApplication() },
  ]))
  tray.on('click', toggleWindow)
}

async function quitApplication(): Promise<void> {
  if (quitStarted) return
  quitStarted = true
  isQuitting = true
  const forceQuit = setTimeout(() => app.exit(0), 10_000)
  forceQuit.unref()
  try {
    await controller?.shutdown()
  } catch (error) {
    console.error('Ошибка остановки sing-box при выходе:', error)
  } finally {
    clearTimeout(forceQuit)
    app.quit()
  }
}

app.on('second-instance', () => {
  mainWindow?.show()
  mainWindow?.focus()
})
app.on('window-all-closed', () => undefined)
app.on('before-quit', (event) => {
  if (!quitStarted) {
    event.preventDefault()
    void quitApplication()
  }
})

app.whenReady().then(async () => {
  try {
    const storage = new StorageService(dataDirectory)
    await storage.init(portable ? appDataDirectory : undefined)
    const enginePath = app.isPackaged
      ? join(process.resourcesPath, 'bin', 'sing-box.exe')
      : join(app.getAppPath(), 'resources', 'bin', 'sing-box.exe')
    controller = new TunnelController(storage, enginePath, (state) => {
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send('tunnel:state', state)
      }
    })
    registerIpcHandlers(controller)
    await controller.init()
    await createWindow()
    createTray()
  } catch (error) {
    console.error(error)
    dialog.showErrorBox('OpenRuAI', `Ошибка запуска: ${error instanceof Error ? error.message : String(error)}`)
    void quitApplication()
  }
})
