import { dirname } from 'node:path'
import type { AppPaths, AppSettings, TunnelState } from '../shared/types'
import { SUPPORTED_PROCESSES } from '../shared/types'
import { ProcessMonitor } from './automation'
import type { ProxyCandidate } from './subscriptionParser'
import { tcpTestProxy, urlTestProxy } from './proxyTester'
import { SingBoxService } from './singbox/service'
import { StorageService } from './storage'
import { SubscriptionService } from './subscription'

interface ConnectionAttempt {
  generation: number
  signal: AbortSignal
}

export class TunnelController {
  private state: TunnelState = {
    status: 'disconnected',
    error: null,
    pingMs: null,
    pingTcpMs: null,
    pingChecking: false,
    manualEnabled: false,
    automationActive: false,
    activeProcesses: [],
    runningProcesses: [],
    engineAvailable: false,
    statusDetail: '',
    gatewayName: '',
    gatewayCountry: '',
    gatewayCountryCode: '',
    gatewayLatencyMs: null,
  }
  private running = new Set<string>()
  private operation: Promise<unknown> = Promise.resolve()
  private healthTimer: NodeJS.Timeout | null = null
  private healthTask: Promise<void> | null = null
  private shuttingDown = false
  private activeLink = ''
  private activeCandidate: ProxyCandidate | null = null
  private connectionGeneration = 0
  private connectionAbort: AbortController | null = null
  private healthFailures = 0
  private readonly monitor: ProcessMonitor
  private readonly engine: SingBoxService
  private readonly subscriptions: SubscriptionService

  constructor(
    private readonly storage: StorageService,
    enginePath: string,
    private readonly publishState: (state: TunnelState) => void,
  ) {
    this.engine = new SingBoxService(enginePath, storage, (message) => this.onUnexpectedExit(message))
    const onProgress = (message: string) => {
      if (this.shuttingDown || this.state.status !== 'connecting') return
      this.state.statusDetail = message
      this.publish()
    }
    this.subscriptions = new SubscriptionService(enginePath, storage.dataDirectory, onProgress)
    this.monitor = new ProcessMonitor((processes) => {
      this.running = new Set(processes.map((name) => name.toLowerCase()))
      void this.enqueue(() => this.sync())
    })
  }

  async init(): Promise<void> {
    this.state.engineAvailable = await this.engine.isAvailable()
    this.monitor.start()
    this.healthTimer = setInterval(() => this.scheduleHealthCheck(), 15_000)
    this.publish()
  }

  getState(): TunnelState {
    return structuredClone(this.state)
  }

  getSettings(): AppSettings {
    return this.storage.getSettings()
  }

  getPaths(): AppPaths {
    return {
      enginePath: this.engine.enginePath,
      configPath: this.storage.configPath,
      logPath: this.storage.logPath,
      dataDirectory: this.storage.dataDirectory,
    }
  }

  getEngineDirectory(): string {
    return dirname(this.engine.enginePath)
  }

  toggle(): Promise<TunnelState> {
    if (this.state.status === 'connecting') return this.cancelConnection()
    return this.enqueue(async () => {
      if (this.state.manualEnabled || this.state.automationActive) {
        this.state.manualEnabled = false
        if (this.state.automationActive) {
          await this.storage.updateSettings({ automationEnabled: false })
        }
      } else {
        this.state.manualEnabled = true
      }
      await this.sync()
      return this.getState()
    })
  }

  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    return this.enqueue(async () => {
      if (typeof patch.subscriptionUrl === 'string' && patch.subscriptionUrl.trim()) {
        const subscription = new URL(patch.subscriptionUrl)
        if (!['https:', 'http:'].includes(subscription.protocol)) throw new Error('Подписка должна начинаться с https:// или http://.')
      }
      const previous = this.storage.getSettings()
      const effectivePatch = { ...patch }
      if (typeof patch.subscriptionUrl === 'string' && !patch.subscriptionUrl.trim()) {
        effectivePatch.automationEnabled = false
        this.state.manualEnabled = false
        this.state.automationActive = false
      }
      const settings = await this.storage.updateSettings(effectivePatch)
      const routesChanged =
        previous.subscriptionUrl !== settings.subscriptionUrl ||
        JSON.stringify(previous.domains) !== JSON.stringify(settings.domains) ||
        JSON.stringify(previous.processes) !== JSON.stringify(settings.processes)
      if (routesChanged && (this.engine.isRunning() || this.activeLink)) {
        this.state.status = 'disconnecting'
        this.publish()
        await this.stopEngine()
      }
      await this.sync()
      return settings
    })
  }

  async shutdown(): Promise<void> {
    if (this.shuttingDown) return
    this.shuttingDown = true
    this.monitor.stop()
    if (this.healthTimer) clearInterval(this.healthTimer)
    const stopped = this.stopEngine()
    await Promise.allSettled([this.operation, this.healthTask, stopped])
    await this.engine.stopAll()
  }

  private async cancelConnection(): Promise<TunnelState> {
    this.state.manualEnabled = false
    const disableAutomation = this.state.automationActive
      ? this.storage.updateSettings({ automationEnabled: false })
      : Promise.resolve(this.storage.getSettings())
    this.state.automationActive = false
    this.state.status = 'disconnected'
    this.state.error = null
    this.state.statusDetail = 'Подключение отменено'
    this.clearGateway()
    this.publish()
    const stopped = this.stopEngine()
    await Promise.all([disableAutomation, stopped])
    this.publish()
    return this.getState()
  }

  private async sync(): Promise<void> {
    if (this.shuttingDown) return
    const settings = this.storage.getSettings()
    const activeProcesses = settings.processes.filter((name) => this.running.has(name.toLowerCase()))
    this.state.activeProcesses = activeProcesses
    this.state.automationActive = settings.automationEnabled && activeProcesses.length > 0
    const visibleProcesses = new Set([...SUPPORTED_PROCESSES, ...settings.processes].map((name) => name.toLowerCase()))
    this.state.runningProcesses = [...this.running].filter((name) => visibleProcesses.has(name))

    if (this.wantsConnection()) {
      if (!this.engine.isRunning()) {
        this.state.engineAvailable = await this.engine.isAvailable()
        this.state.status = 'connecting'
        this.state.error = null
        this.publish()
        const attempt = this.beginConnection()
        try {
          await this.startManual(settings, attempt)
        } catch (error) {
          if (this.isAttemptCurrent(attempt)) {
            this.state.status = 'error'
            this.state.error = errorMessage(error)
          }
        }
      }
    } else {
      if (this.engine.isRunning() || this.activeLink) {
        this.state.status = 'disconnecting'
        this.publish()
        await this.stopEngine()
      }
      this.state.status = 'disconnected'
      this.state.error = null
      this.state.statusDetail = settings.subscriptionUrl
        ? 'Используется Happ-подписка'
        : 'Укажите ссылку на подписку в настройках'
    }
    this.publish()
  }

  private async startManual(settings: AppSettings, attempt: ConnectionAttempt): Promise<void> {
    if (!settings.subscriptionUrl) throw new Error('Укажите ссылку на подписку в настройках')
    if (!await this.engine.isAvailable()) {
      throw new Error(`Не найден sing-box.exe. Положите файл в ${dirname(this.engine.enginePath)}.`)
    }
    if (!this.isAttemptCurrent(attempt)) return
    this.state.statusDetail = 'Выбор сервера Happ-подписки…'
    this.publish()
    const candidate = await this.subscriptions.select(settings.subscriptionUrl, attempt.signal)
    if (!this.isAttemptCurrent(attempt)) return
    this.activeLink = candidate.url
    this.activeCandidate = candidate
    this.setGateway(candidate)
    await this.engine.start(settings, candidate.url, attempt.signal)
    await this.subscriptions.remember(settings.subscriptionUrl, candidate)
    if (!this.isAttemptCurrent(attempt)) {
      await this.engine.stopAll()
      return
    }
    this.state.status = 'connected'
    this.state.error = null
    this.state.statusDetail = 'Подключено · проверка реальной задержки…'
    this.healthFailures = 0
    this.publish()
    this.scheduleHealthCheck()
    await this.monitor.refresh()
    if (candidate.fromCache && this.isAttemptCurrent(attempt)) {
      void this.compareCachedGateway(settings, candidate, attempt).catch((error) => {
        if (this.isAttemptCurrent(attempt)) {
          this.state.statusDetail = `Быстрый сервер сохранён · сравнение не завершено: ${errorMessage(error)}`
          this.publish()
        }
      })
    }
  }

  private async compareCachedGateway(settings: AppSettings, cached: ProxyCandidate, attempt: ConnectionAttempt): Promise<void> {
    this.state.statusDetail = 'Быстрый запуск · сравнение серверов в фоне…'
    this.publish()
    const candidate = await this.subscriptions.select(settings.subscriptionUrl, attempt.signal, true)
    if (!this.isAttemptCurrent(attempt) || !this.wantsConnection()) return
    const oldLatency = cached.latencyMs
    const newLatency = candidate.tcpLatencyMs ?? candidate.latencyMs
    if (candidate.url === cached.url || newLatency >= oldLatency * 0.85 || oldLatency - newLatency < 20) {
      this.state.statusDetail = 'Последний сервер остаётся оптимальным'
      this.publish()
      return
    }
    this.state.statusDetail = `Найден сервер быстрее: ${newLatency} мс вместо ${oldLatency} мс`
    this.activeLink = candidate.url
    this.activeCandidate = candidate
    this.setGateway(candidate)
    this.publish()
    await this.engine.stopAll()
    await this.engine.start(settings, candidate.url, attempt.signal)
    if (!this.isAttemptCurrent(attempt)) return
    await this.subscriptions.remember(settings.subscriptionUrl, candidate)
    this.state.statusDetail = 'Переключено на более быстрый сервер · проверка задержки…'
    this.publish()
    if (this.healthTask) void this.healthTask.finally(() => this.scheduleHealthCheck())
    else this.scheduleHealthCheck()
  }

  private beginConnection(): ConnectionAttempt {
    this.connectionAbort?.abort()
    this.connectionGeneration += 1
    this.connectionAbort = new AbortController()
    return { generation: this.connectionGeneration, signal: this.connectionAbort.signal }
  }

  private isAttemptCurrent(attempt: ConnectionAttempt): boolean {
    return !this.shuttingDown && !attempt.signal.aborted && this.connectionGeneration === attempt.generation
  }

  private async stopEngine(): Promise<void> {
    this.connectionGeneration += 1
    this.connectionAbort?.abort()
    this.connectionAbort = null
    try {
      await this.engine.stopAll()
    } finally {
      this.activeLink = ''
      this.activeCandidate = null
      this.healthFailures = 0
      this.clearGateway()
    }
  }

  private wantsConnection(): boolean {
    return this.state.manualEnabled || this.state.automationActive
  }

  private onUnexpectedExit(message: string): void {
    if (this.shuttingDown) return
    this.activeLink = ''
    this.activeCandidate = null
    this.connectionGeneration += 1
    this.connectionAbort?.abort()
    this.connectionAbort = null
    const settings = this.storage.getSettings()
    if (this.wantsConnection()) {
      this.state.status = 'connecting'
      this.state.statusDetail = 'Соединение прервано. Поиск другого шлюза…'
      this.state.error = null
      this.publish()
      void this.enqueue(async () => {
        const attempt = this.beginConnection()
        try {
          await this.startManual(settings, attempt)
        } catch (error) {
          if (this.isAttemptCurrent(attempt)) {
            this.state.status = 'error'
            this.state.error = errorMessage(error)
            this.publish()
          }
        }
      })
    } else {
      this.state.status = 'error'
      this.state.error = message
      this.publish()
    }
  }

  private scheduleHealthCheck(): void {
    if (this.healthTask || this.shuttingDown || this.state.status !== 'connected' || !this.activeLink) return
    this.healthTask = this.checkActiveGateway().finally(() => {
      this.healthTask = null
    })
  }

  private async checkActiveGateway(): Promise<void> {
    const link = this.activeLink
    const candidate = this.activeCandidate
    const generation = this.connectionGeneration
    const signal = this.connectionAbort?.signal
    const tcpTask = tcpTestProxy(link, this.engine.enginePath, this.storage.dataDirectory, signal).catch(() => null)
    try {
      if (!candidate) return
      const latencyMs = await urlTestProxy(link, this.engine.enginePath, this.storage.dataDirectory, undefined, signal)
      const tcpLatencyMs = await tcpTask
      if (!this.isCurrentConnection(link, generation)) return
      this.state.pingMs = latencyMs
      this.state.pingTcpMs = tcpLatencyMs
      this.state.pingChecking = false
      this.state.gatewayLatencyMs = latencyMs
      const slow = latencyMs > Math.max(1200, candidate.latencyMs * 2.5)
      this.healthFailures = slow ? this.healthFailures + 1 : 0
      this.state.statusDetail = slow
        ? 'Пинг вырос · проверяем стабильность'
        : 'Подписка Happ · HTTP URL-test пройден'
      this.publish()
    } catch {
      const tcpLatencyMs = await tcpTask
      if (!this.isCurrentConnection(link, generation)) return
      this.healthFailures += 1
      this.state.pingMs = null
      this.state.pingTcpMs = tcpLatencyMs
      this.state.pingChecking = false
      this.state.gatewayLatencyMs = null
      this.state.statusDetail = 'Нет ответа · проверяем соединение'
      this.publish()
    }
    if (this.healthFailures >= 2) {
      await this.enqueue(async () => {
        if (!this.isCurrentConnection(link, generation) || !this.wantsConnection()) return
        this.state.status = 'connecting'
        this.state.statusDetail = 'Переключение на следующий рабочий шлюз…'
        this.publish()
        await this.stopEngine()
        const settings = this.storage.getSettings()
        const attempt = this.beginConnection()
        try {
          await this.startManual(settings, attempt)
        } catch (error) {
          if (this.isAttemptCurrent(attempt)) {
            this.state.status = 'error'
            this.state.error = errorMessage(error)
            this.publish()
          }
        }
      })
    }
  }

  private isCurrentConnection(link: string, generation: number): boolean {
    return !this.shuttingDown && this.activeLink === link && this.connectionGeneration === generation
      && this.state.status === 'connected'
  }

  private setGateway(candidate: ProxyCandidate): void {
    this.state.gatewayName = candidate.name
    this.state.gatewayCountry = candidate.country || 'Не определена'
    this.state.gatewayCountryCode = candidate.countryCode
    this.state.gatewayLatencyMs = null
    this.state.pingMs = null
    this.state.pingTcpMs = candidate.tcpLatencyMs ?? (candidate.testMethod === 'tcp' ? candidate.latencyMs : null)
    this.state.pingChecking = true
  }

  private clearGateway(): void {
    this.state.gatewayName = ''
    this.state.gatewayCountry = ''
    this.state.gatewayCountryCode = ''
    this.state.gatewayLatencyMs = null
    this.state.pingMs = null
    this.state.pingTcpMs = null
    this.state.pingChecking = false
  }

  private publish(): void {
    this.publishState(this.getState())
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.operation.then(work)
    this.operation = result.catch(() => undefined)
    return result
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
