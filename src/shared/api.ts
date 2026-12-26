import type { AppPaths, AppSettings, TunnelState } from './types'

export interface OpenRuAiApi {
  getSettings: () => Promise<AppSettings>
  updateSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>
  getState: () => Promise<TunnelState>
  toggleTunnel: () => Promise<TunnelState>
  onState: (callback: (state: TunnelState) => void) => () => void
  getPaths: () => Promise<AppPaths>
  minimizeWindow: () => Promise<void>
  hideWindow: () => Promise<void>
  openEngineFolder: () => Promise<void>
  openDataFolder: () => Promise<void>
  openDonation: () => Promise<void>
  openExternal: (url: string) => Promise<void>
}
