import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DEFAULT_DOMAINS, MEDIA_DOMAINS, TELEGRAM_DOMAINS, type AppSettings } from '../shared/types'

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  subscriptionUrl: '',
  domains: [...DEFAULT_DOMAINS],
  processes: [],
  automationEnabled: false,
}

export class StorageService {
  readonly dataDirectory: string
  readonly configPath: string
  readonly logPath: string
  private settings: AppSettings = { ...DEFAULT_SETTINGS }
  private readonly settingsPath: string
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(dataDirectory: string) {
    this.dataDirectory = dataDirectory
    this.settingsPath = join(dataDirectory, 'settings.json')
    this.configPath = join(dataDirectory, 'sing-box.json')
    this.logPath = join(dataDirectory, 'sing-box.log')
  }

  async init(legacyDataDirectory?: string): Promise<void> {
    await mkdir(this.dataDirectory, { recursive: true })
    if (legacyDataDirectory && legacyDataDirectory !== this.dataDirectory) {
      try {
        await copyFile(join(legacyDataDirectory, 'settings.json'), this.settingsPath, constants.COPYFILE_EXCL)
      } catch (error) {
        if (!['ENOENT', 'EEXIST'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
      }
    }
    try {
      const stored = JSON.parse(await readFile(this.settingsPath, 'utf8')) as Partial<AppSettings>
      this.settings = this.normalizeSettings({ ...this.settings, ...stored })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        console.error('Не удалось прочитать settings.json:', error)
      }
    }
  }

  getSettings(): AppSettings {
    return structuredClone(this.settings)
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.settings = this.normalizeSettings({ ...this.settings, ...patch })
    const snapshot = this.getSettings()
    this.writeQueue = this.writeQueue.catch(() => undefined).then(async () => {
      const temporaryPath = `${this.settingsPath}.${randomUUID()}.tmp`
      await writeFile(temporaryPath, JSON.stringify(snapshot, null, 2), 'utf8')
      await rename(temporaryPath, this.settingsPath)
    })
    await this.writeQueue
    return snapshot
  }

  private normalizeSettings(settings: Partial<AppSettings>): AppSettings {
    return {
      theme: ['dark', 'light', 'system'].includes(settings.theme ?? '') ? settings.theme! : 'system',
      subscriptionUrl: typeof settings.subscriptionUrl === 'string' ? settings.subscriptionUrl.trim() : '',
      domains: normalizeDomains([
        ...(Array.isArray(settings.domains) ? settings.domains : DEFAULT_DOMAINS),
        ...MEDIA_DOMAINS,
        ...TELEGRAM_DOMAINS,
      ]),
      processes: normalizeProcesses(Array.isArray(settings.processes) ? settings.processes : []),
      automationEnabled: settings.automationEnabled === true,
    }
  }
}

export function normalizeDomains(values: string[]): string[] {
  const domains = new Set<string>()
  for (const raw of values.slice(0, 200)) {
    if (typeof raw !== 'string') continue
    let value = raw.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '')
    if (!value) continue
    try {
      if (!value.includes('://')) value = `http://${value}`
      const hostname = new URL(value).hostname.replace(/^\[|\]$/g, '')
      if (hostname) domains.add(hostname)
    } catch {
      continue
    }
  }
  return [...domains]
}

export function normalizeProcesses(values: string[]): string[] {
  const processes = new Map<string, string>()
  for (const raw of values.slice(0, 50)) {
    if (typeof raw !== 'string') continue
    let name = raw.trim().replace(/^.*[\\/]/, '')
    if (!name) continue
    if (!/\.(?:exe|com)$/i.test(name)) name += '.exe'
    if (!/^[\p{L}\p{N} ._()-]+\.(?:exe|com)$/iu.test(name)) continue
    const key = name.toLowerCase()
    if (!processes.has(key)) processes.set(key, name)
  }
  return [...processes.values()]
}
