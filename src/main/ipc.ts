import { BrowserWindow, ipcMain, shell } from 'electron'
import { mkdir } from 'node:fs/promises'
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
