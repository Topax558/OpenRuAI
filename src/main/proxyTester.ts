import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { appendFile, mkdtemp, rename, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { connect, type Socket } from 'node:net'
import { join } from 'node:path'
import tls, { type TLSSocket } from 'node:tls'
import { promisify } from 'node:util'
import { parseProxyLink } from './singbox/config'
import { tcpPing } from './ping'
import { throwIfAborted } from './abort'

const execFileAsync = promisify(execFile)
const TEST_HOST = 'www.gstatic.com'
const TEST_PATH = '/generate_204'
const URL_TEST_TIMEOUT = 6500
const TCP_TEST_TIMEOUT = 5000

export async function tcpTestProxy(link: string, _enginePath: string, _dataDirectory: string, signal?: AbortSignal): Promise<number> {
  const proxy = parseProxyLink(link)
  return tcpPing(proxy.server, proxy.port, TCP_TEST_TIMEOUT, signal)
}

export async function urlTestProxy(
  link: string,
  enginePath: string,
  dataDirectory: string,
  target: { host: string; path: string } = { host: TEST_HOST, path: TEST_PATH },
  signal?: AbortSignal,
): Promise<number> {
  throwIfAborted(signal)
  const directory = await mkdtemp(join(dataDirectory, 'probe-'))
  const configPath = join(directory, 'config.json')
  let child: ChildProcess | null = null
  let logTail = ''
  const onAbort = () => child?.kill()
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const port = await availablePort()
    const parsedProxy = parseProxyLink(link)
    const outbound = parsedProxy.outbound
    const config = {
      log: { level: 'info', timestamp: false },
      dns: {
        servers: [{ type: 'local', tag: 'dns-direct', detour: 'direct' }],
        final: 'dns-direct',
        strategy: 'prefer_ipv4',
      },
      inbounds: [{ type: 'mixed', tag: 'probe-in', listen: '127.0.0.1', listen_port: port }],
      outbounds: [outbound, { type: 'direct', tag: 'direct' }],
      route: {
        final: 'proxy',
        auto_detect_interface: true,
        default_domain_resolver: { server: 'dns-direct' },
      },
    }
    await writeFile(configPath, JSON.stringify(config), { encoding: 'utf8', mode: 0o600 })
    await execFileAsync(enginePath, ['check', '-c', configPath], {
      windowsHide: true,
      timeout: 8000,
      maxBuffer: 256 * 1024,
      signal,
    })
    throwIfAborted(signal)
    child = spawn(enginePath, ['run', '-c', configPath], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const captureLog = (chunk: Buffer) => {
      logTail = (logTail + chunk.toString('utf8')).slice(-8000)
    }
    child.stdout?.on('data', captureLog)
    child.stderr?.on('data', captureLog)
    await waitForListener(child, port, signal)
    return await requestThroughProxy(port, target.host, target.path, signal)
  } catch (error) {
    const stderr = (error as { stderr?: string | Buffer }).stderr?.toString() || ''
    const cause = error instanceof Error ? error.message : String(error)
    const diagnostic = [logTail.trim(), stderr.trim(), cause].filter(Boolean).join('\n').slice(-8000)
    let target = 'неизвестный узел'
    try {
      const proxy = parseProxyLink(link)
      target = `${proxy.protocol} ${proxy.server}:${proxy.port}`
    } catch {
      // Ошибка парсера уже содержится в diagnostic.
    }
    if (!signal?.aborted) await appendProbeLog(dataDirectory, target, diagnostic)
    const detail = diagnostic.replace(/\s+/g, ' ').slice(-400)
    throw new Error(`Узел не прошёл URL-test.${detail ? ` ${detail}` : ''}`, { cause: error })
  } finally {
    signal?.removeEventListener('abort', onAbort)
    if (child) await stopProbe(child)
    await rm(directory, { recursive: true, force: true }).catch(() => undefined)
  }
}

async function appendProbeLog(dataDirectory: string, target: string, diagnostic: string): Promise<void> {
  const logPath = join(dataDirectory, 'proxy-test.log')
  try {
    const info = await stat(logPath).catch(() => null)
    if (info && info.size > 2 * 1024 * 1024) {
      await rm(`${logPath}.old`, { force: true })
      await rename(logPath, `${logPath}.old`)
    }
    await appendFile(logPath, `[${new Date().toISOString()}] ${target}\n${diagnostic}\n\n`, {
      encoding: 'utf8',
      mode: 0o600,
    })
  } catch {
    // Логирование не должно прерывать проверку следующего сервера.
  }
}

async function availablePort(): Promise<number> {
  const { createServer } = await import('node:net')
  const server = createServer()
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Нет свободного порта.')
  await new Promise<void>((resolve) => server.close(() => resolve()))
  return address.port
}

async function waitForListener(child: ChildProcess, port: number, signal?: AbortSignal): Promise<void> {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    throwIfAborted(signal)
    if (child.exitCode !== null || child.signalCode !== null) throw new Error('Probe exited.')
    if (await canConnect(port)) return
    await delay(120)
  }
  throw new Error('Probe timeout.')
}

function canConnect(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port })
    const finish = (result: boolean) => {
      socket.destroy()
      resolve(result)
    }
    socket.setTimeout(350)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

async function requestThroughProxy(port: number, host: string, path: string, signal?: AbortSignal): Promise<number> {
  throwIfAborted(signal)
  const startedAt = performance.now()
  const socket = await connectTls(port, host, signal)
  try {
    const status = await new Promise<number>((resolve, reject) => {
      let response = ''
      const timer = setTimeout(() => reject(new Error('URL-test timeout.')), URL_TEST_TIMEOUT)
      const cleanup = () => {
        clearTimeout(timer)
        socket.off('error', onError)
        signal?.removeEventListener('abort', onAbort)
      }
      const onAbort = () => {
        cleanup()
        socket.destroy()
        reject(new Error('Проверка отменена.'))
      }
      const onError = (error: Error) => {
        cleanup()
        reject(error)
      }
      socket.once('error', onError)
      if (signal?.aborted) onAbort()
      else signal?.addEventListener('abort', onAbort, { once: true })
      socket.on('data', (chunk: Buffer) => {
        response += chunk.toString('latin1')
        const end = response.indexOf('\r\n\r\n')
        if (end < 0) return
        const status = Number(/^HTTP\/1\.[01]\s+(\d{3})/.exec(response)?.[1])
        cleanup()
        socket.removeAllListeners('data')
        if (status >= 200 && status < 300) resolve(status)
        else reject(new Error(`URL-test status ${status || 'unknown'}.`))
      })
      socket.end(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nUser-Agent: OpenRuAI/15.0\r\nConnection: close\r\n\r\n`)
    })
    if (status < 200 || status >= 400) throw new Error('Unexpected URL-test status.')
    return Math.max(1, Math.round(performance.now() - startedAt))
  } finally {
    socket.destroy()
  }
}

function connectTls(port: number, host: string, signal?: AbortSignal): Promise<TLSSocket> {
  throwIfAborted(signal)
  return new Promise((resolve, reject) => {
    const request = http.request({
      host: '127.0.0.1',
      port,
      method: 'CONNECT',
      path: `${host}:443`,
      headers: { Host: `${host}:443` },
      agent: false,
      signal,
    })
    const timer = setTimeout(() => request.destroy(new Error('CONNECT timeout.')), URL_TEST_TIMEOUT)
    const fail = (error: Error) => {
      clearTimeout(timer)
      reject(error)
    }
    request.once('error', fail)
    request.once('connect', (response, socket: Socket, head: Buffer) => {
      clearTimeout(timer)
      if (response.statusCode !== 200 || head.length) {
        socket.destroy()
        reject(new Error('CONNECT rejected.'))
        return
      }
      const secure = tls.connect({
        socket,
        servername: host,
        ALPNProtocols: ['http/1.1'],
      })
      const onAbort = () => secure.destroy(new Error('Проверка отменена.'))
      const cleanup = () => {
        clearTimeout(tlsTimer)
        signal?.removeEventListener('abort', onAbort)
      }
      const tlsTimer = setTimeout(() => secure.destroy(new Error('TLS handshake timeout.')), URL_TEST_TIMEOUT)
      secure.once('secureConnect', () => {
        cleanup()
        resolve(secure)
      })
      secure.once('error', (error) => {
        cleanup()
        fail(error)
      })
      if (signal?.aborted) onAbort()
      else signal?.addEventListener('abort', onAbort, { once: true })
    })
    request.end()
  })
}

async function stopProbe(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  child.kill()
  const stopped = await Promise.race([exited.then(() => true), delay(1200).then(() => false)])
  if (!stopped && child.pid && child.exitCode === null && child.signalCode === null) {
    await execFileAsync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      timeout: 3000,
    }).catch(() => undefined)
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
