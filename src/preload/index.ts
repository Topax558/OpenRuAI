import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { OpenRuAiApi } from '../shared/api'
import type { AppSettings, TunnelState } from '../shared/types'

const api: OpenRuAiApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (settings: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', settings),
  getState: () => ipcRenderer.invoke('tunnel:get-state'),
  toggleTunnel: () => ipcRenderer.invoke('tunnel:toggle'),
  onState: (callback) => {
    const listener = (_event: IpcRendererEvent, state: TunnelState): void => callback(state)
    ipcRenderer.on('tunnel:state', listener)
    return () => ipcRenderer.removeListener('tunnel:state', listener)
  },
  getPaths: () => ipcRenderer.invoke('app:paths'),
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  openEngineFolder: () => ipcRenderer.invoke('app:open-engine-folder'),
  openDataFolder: () => ipcRenderer.invoke('app:open-data-folder'),
  selectExecutable: () => ipcRenderer.invoke('dialog:select-executable'),
  openDonation: () => ipcRenderer.invoke('app:open-donation'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
}

contextBridge.exposeInMainWorld('openruai', api)
