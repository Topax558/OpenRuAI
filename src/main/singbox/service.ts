import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, type WriteStream } from 'node:fs'
import { access, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { promisify } from 'node:util'
import type { AppSettings } from '../../shared/types'
import { StorageService } from '../storage'
import { throwIfAborted } from '../abort'
import { buildSingBoxConfig } from './config'

const execFileAsync = promisify(execFile)

export class SingBoxService {
  private child: ChildProcess | null = null
  private logStream: WriteStream | null = null
  private logTail = ''
  private readonly intentionalStops = new Set<number>()

  constructor(
    readonly enginePath: string,
    private readonly storage: StorageService,
    private readonly onUnexpectedExit: (message: string) => void,
  ) {}

  isRunning(): boolean {
    return this.child !== null && this.child.exitCode === null && this.child.signalCode === null
  }

  async isAvailable(): Promise<boolean> {
    try {
      await access(this.enginePath)
      return true
    } catch {
      return false
    }
  }

  async start(settings: AppSettings, proxyLink: string, signal?: AbortSignal): Promise<void> {
    throwIfAborted(signal)
    if (this.isRunning()) return
    if (!(await this.isAvailable())) {
      throw new Error(`Не найден sing-box.exe. Положите файл в ${dirname(this.enginePath)}.`)
    }
    throwIfAborted(signal)
    await ensureAdministrator(signal)
    throwIfAborted(signal)

    const config = buildSingBoxConfig(settings, proxyLink)
    await writeFile(this.storage.configPath, JSON.stringify(config, null, 2), 'utf8')
    throwIfAborted(signal)
    try {
      await execFileAsync(this.enginePath, ['check', '-c', this.storage.configPath], {
        windowsHide: true,
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
        signal,
      })
    } catch (error) {
      throwIfAborted(signal)
      throw new Error(engineErrorMessage(error, proxyLink))
    }

    throwIfAborted(signal)
    await stopStaleEngines()
    throwIfAborted(signal)

    this.logTail = ''
    this.logStream = createWriteStream(this.storage.logPath, { flags: 'w' })
    this.logStream.on('error', () => undefined)
    const child = spawn(this.enginePath, ['run', '-c', this.storage.configPath], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    this.child = child
    child.stdout?.pipe(this.logStream, { end: false })
    child.stderr?.pipe(this.logStream, { end: false })
    const captureLog = (chunk: Buffer) => {
      this.logTail = (this.logTail + chunk.toString('utf8')).slice(-5000)
    }
    child.stdout?.on('data', captureLog)
    child.stderr?.on('data', captureLog)
    child.on('error', (error) => {
      this.logTail += error.message
    })
    child.on('exit', (code) => {
      if (this.child === child) this.child = null
      this.logStream?.end()
      this.logStream = null
      const intentional = child.pid !== undefined && this.intentionalStops.has(child.pid)
      if (child.pid !== undefined) this.intentionalStops.delete(child.pid)
      if (!intentional) {
        logRecentLines(this.logTail)
        this.onUnexpectedExit(`sing-box завершил работу${code !== null ? ` (код ${code})` : ''}. ${lastLogLine(this.logTail)}`)
      }
    })

    try {
      await waitForStartup(child, signal)
      throwIfAborted(signal)
      logRecentLines(this.logTail)
    } catch (error) {
      await this.stop()
      throwIfAborted(signal)
      logRecentLines(this.logTail)
      const diagnostic = this.logTail.trim()
        ? new Error(`${error instanceof Error ? error.message : String(error)}\n${this.logTail}`)
        : error
      throw new Error(engineErrorMessage(diagnostic, proxyLink))
    }
  }

  async stopAll(): Promise<void> {
    await this.stop()
    await stopStaleEngines()
  }

  async stop(): Promise<void> {
    const child = this.child
    if (!child) return
    this.child = null
    if (child.pid !== undefined) this.intentionalStops.add(child.pid)
    const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
    if (child.exitCode === null && child.signalCode === null) child.kill()

    const stopped = await Promise.race([
      exited.then(() => true),
      delay(3500).then(() => false),
    ])
    if (!stopped && child.exitCode === null && child.signalCode === null && child.pid) {
      try {
        await execFileAsync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true,
          timeout: 5000,
        })
      } catch {
        // Процесс мог завершиться между проверкой и taskkill.
      }
    }
    this.logStream?.end()
    this.logStream = null
  }
}

async function stopStaleEngines(): Promise<void> {
  try {
    await execFileAsync('taskkill.exe', ['/F', '/IM', 'sing-box.exe'], {
      windowsHide: true,
      timeout: 5000,
      maxBuffer: 256 * 1024,
    })
  } catch (error) {
    const source = error as { code?: number; stdout?: string | Buffer; stderr?: string | Buffer; message?: string }
    const output = `${source.stdout || ''}${source.stderr || ''}${source.message || ''}`.toLowerCase()
    if (source.code === 128 || output.includes('not found') || output.includes('no tasks running') || output.includes('не найден')) return
    throw new Error(`Не удалось завершить старый sing-box.exe. ${lastLogLine(output)}`)
  }
}

async function ensureAdministrator(signal?: AbortSignal): Promise<void> {
  const script = '([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)'
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 5000,
      signal,
    })
    if (stdout.trim().toLowerCase() !== 'true') throw new Error('not elevated')
  } catch {
    throwIfAborted(signal)
    throw new Error('TUN-режим требует прав администратора. Запустите OpenRuAI от имени администратора.')
  }
}

function waitForStartup(child: ChildProcess, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      child.off('error', onError)
      child.off('close', onExit)
      signal?.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(new Error('Подключение отменено.'))
    }
    const onError = (error: Error) => {
      cleanup()
      reject(error)
    }
    const onExit = (code: number | null) => {
      cleanup()
      reject(new Error(`Процесс завершился при запуске${code !== null ? ` с кодом ${code}` : ''}.`))
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, 1800)
    child.once('error', onError)
    child.once('close', onExit)
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function engineErrorMessage(error: unknown, secret: string): string {
  const source = error as { stderr?: string | Buffer; message?: string }
  let message = source.stderr?.toString() || source.message || String(error)
  if (secret) message = message.split(secret).join('[ключ скрыт]')
  message = lastLogLine(message)
  const lower = message.toLowerCase()
  if (lower.includes('access is denied') || lower.includes('administrator')) {
    return 'Запуск TUN отклонён Windows. Запустите OpenRuAI от имени администратора.'
  }
  if (lower.includes('unknown field') || lower.includes('unknown option') || lower.includes('unsupported')) {
    return `Несовместимая версия sing-box. Используйте версию 1.12 или новее. ${message}`
  }
  return `Ошибка sing-box: ${message}`
}

function logRecentLines(value: string): void {
  const lines = value.replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, '').trim().split(/\r?\n/).filter(Boolean).slice(-15)
  console.log(`[sing-box] Последние ${lines.length} строк журнала:`)
  for (const line of lines) console.log(`[sing-box] ${line}`)
}

function lastLogLine(value: string): string {
  const lines = value.trim().replace(/\s+/g, ' ').trim()
  return lines.length > 500 ? `…${lines.slice(-500)}` : lines
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
