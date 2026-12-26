import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { mkdir } from 'node:fs/promises'
import { basename } from 'node:path'
import { DONATION_URL } from '../shared/config'
import type { AppSettings } from '../shared/types'
import { TunnelController } from './controller'

export function registerIpcHandlers(controller: TunnelController): void {
  ipcMain.handle('settings:get', () => controller.getSettings())
  ipcMain.handle('settings:update', (_event, settings: Partial<AppSettings>) =>
    controller.updateSettings(settings),
  )
  ipcMain.handle('tunnel:get-state', () => controller.getState())
  ipcMain.handle('tunnel:toggle', () => controller.toggle())
  ipcMain.handle('app:paths', () => controller.getPaths())
  ipcMain.handle('window:minimize', (event) => BrowserWindow.fromWebContents(event.sender)?.minimize())
  ipcMain.handle('window:hide', (event) => BrowserWindow.fromWebContents(event.sender)?.hide())
  ipcMain.handle('app:open-engine-folder', async () => {
    const path = controller.getEngineDirectory()
    await mkdir(path, { recursive: true })
    await openPath(path)
  })
  ipcMain.handle('app:open-data-folder', () => openPath(controller.getPaths().dataDirectory))
  ipcMain.handle('dialog:select-executable', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window) return null
    const result = await dialog.showOpenDialog(window, {
      title: 'Выберите исполняемый файл',
      properties: ['openFile'],
      filters: [{ name: 'Исполняемые файлы', extensions: ['exe', 'com'] }],
    })
    return result.canceled || !result.filePaths[0] ? null : basename(result.filePaths[0])
  })
  ipcMain.handle('app:open-donation', () => shell.openExternal(DONATION_URL))
  ipcMain.handle('shell:open-external', async (_event, value: string) => {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Разрешены только HTTP(S)-ссылки.')
    await shell.openExternal(url.toString())
  })
}

async function openPath(path: string): Promise<void> {
  const error = await shell.openPath(path)
  if (error) throw new Error(error)
}
