import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { hostname, release } from 'node:os'
import { join } from 'node:path'
import { decodeSubscriptionText, extractCandidates, isPlaceholderCandidate, type ProxyCandidate } from './subscriptionParser'
import { tcpTestProxy, urlTestProxy } from './proxyTester'
import { parseProxyLink } from './singbox/config'
import { throwIfAborted, timeoutSignal } from './abort'

export class SubscriptionService {
  constructor(
    private readonly enginePath: string,
    private readonly dataDirectory: string,
    private readonly onProgress: (message: string) => void,
  ) {}

  async select(url: string, signal?: AbortSignal, forceRefresh = false): Promise<ProxyCandidate> {
    if (!forceRefresh) {
      const cached = await this.readCached(url)
      if (cached) {
        const working = await this.testCandidates([cached], 'Быстрый запуск последнего сервера', tcpTestProxy, signal, 800, 1)
        if (working.length) return { ...working[0], testMethod: 'tcp', fromCache: true }
      }
    }

    this.onProgress('Загрузка Happ-подписки…')
    const response = await fetchSubscription(url, signal)
    const candidates = parseHappSubscription(response).slice(0, 40)
    if (!candidates.length) {
      throw new Error('Подписка не содержит поддерживаемых серверов. Проверьте ссылку и доступ устройства у провайдера.')
    }
    const tcpWorking = await this.testCandidates(candidates, 'Параллельный TCP-test', tcpTestProxy, signal, 1500, 40)
    throwIfAborted(signal)
    if (!tcpWorking.length) throw new Error('Ни один сервер подписки не ответил на TCP-проверку за 1,5 секунды.')

    const fastest = tcpWorking.slice(0, 5)
    const urlWorking = await this.testCandidates(
      fastest,
      'URL-test 5 самых быстрых серверов',
      (link, enginePath, dataDirectory, testSignal) => urlTestProxy(link, enginePath, dataDirectory, undefined, testSignal),
      signal,
      1500,
      5,
    )
    throwIfAborted(signal)
    if (!urlWorking.length) throw new Error('Серверы отвечают на TCP-подключение, но не прошли HTTP URL-test.')
    const selected = urlWorking[0]
    const tcpLatencyMs = tcpWorking.find((candidate) => candidate.url === selected.url)?.latencyMs ?? selected.latencyMs
    return { ...selected, testMethod: 'url', tcpLatencyMs, fromCache: false }
  }

  async remember(subscriptionUrl: string, candidate: ProxyCandidate): Promise<void> {
    await writeFile(join(this.dataDirectory, 'last-server.json'), JSON.stringify({ subscriptionUrl, candidate }), {
      encoding: 'utf8',
      mode: 0o600,
    }).catch(() => undefined)
  }

  private async readCached(subscriptionUrl: string): Promise<ProxyCandidate | null> {
    try {
      const cached = JSON.parse(await readFile(join(this.dataDirectory, 'last-server.json'), 'utf8')) as {
        subscriptionUrl?: string
        candidate?: ProxyCandidate
      }
      return cached.subscriptionUrl === subscriptionUrl && cached.candidate?.url ? cached.candidate : null
    } catch {
      return null
    }
  }

  private async testCandidates(
    candidates: ProxyCandidate[],
    label: string,
    test: (link: string, enginePath: string, dataDirectory: string, signal?: AbortSignal) => Promise<number>,
    signal: AbortSignal | undefined,
    timeoutMs: number,
    limit: number,
  ): Promise<ProxyCandidate[]> {
    let completed = 0
    this.onProgress(`${label}: 0/${candidates.length}`)
    const results = await mapLimit(candidates, limit, async (candidate) => {
      try {
        const latencyMs = await test(candidate.url, this.enginePath, this.dataDirectory, timeoutSignal(timeoutMs, signal))
        return { ...candidate, latencyMs, lastWorkedAt: Date.now() }
      } catch {
        return null
      } finally {
        completed += 1
        this.onProgress(`${label}: ${completed}/${candidates.length}`)
      }
    }, signal)
    const settled = await Promise.allSettled(results)
    return settled.flatMap((result) => result.status === 'fulfilled' ? result.value : [])
      .filter((candidate): candidate is ProxyCandidate => candidate != null)
      .sort((a, b) => a.latencyMs - b.latencyMs)
  }
}

async function fetchSubscription(value: string, signal?: AbortSignal): Promise<string> {
  let current = new URL(value)
  if (!['https:', 'http:'].includes(current.protocol)) throw new Error('Подписка должна начинаться с https:// или http://.')
  const deviceId = createHash('sha256').update(`OpenRuAI:${hostname()}`).digest('hex').slice(0, 16)
  for (let redirect = 0; redirect < 4; redirect += 1) {
    let response: Response
    try {
      response = await fetch(current, {
        headers: {
          Accept: 'text/plain, */*',
          'User-Agent': 'Happ/1.0',
          'x-hwid': deviceId,
          'x-device-os': 'Windows',
          'x-ver-os': release(),
          'x-device-model': 'PC',
        },
        signal: timeoutSignal(20_000, signal),
        redirect: 'manual',
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new Error('Не удалось скачать подписку. Проверьте интернет и доступность сервера провайдера.')
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      if (!location) break
      const next = new URL(location, current)
      if (next.origin !== current.origin || !['https:', 'http:'].includes(next.protocol)) {
        throw new Error('Подписка перенаправляет на другой сервер. Используйте конечную HTTPS-ссылку провайдера.')
      }
      current = next
      continue
    }
    if (!response.ok) throw new Error(`Сервер подписки ответил HTTP ${response.status}.`)
    if (Number(response.headers.get('content-length')) > 16 * 1024 * 1024) {
      throw new Error('Ответ подписки слишком большой.')
    }
    const text = await response.text()
    if (text.length > 16 * 1024 * 1024) throw new Error('Ответ подписки слишком большой.')
    return text
  }
  throw new Error('Сервер подписки вернул некорректное перенаправление.')
}

export function parseHappSubscription(text: string): ProxyCandidate[] {
  const source = decodeSubscriptionText(text)
  let configs: XrayConfig[] = []
  try {
    const parsed = JSON.parse(source) as XrayConfig | XrayConfig[]
    configs = Array.isArray(parsed) ? parsed : [parsed]
  } catch {
    return extractCandidates(source).map((candidate) => ({ ...candidate, country: 'Happ' }))
  }
  const ordered = [
    ...configs.filter((config) => !/автовыбор/i.test(String(config.remarks ?? ''))),
    ...configs.filter((config) => /автовыбор/i.test(String(config.remarks ?? ''))),
  ]
  const result: ProxyCandidate[] = []
  const unique = new Set<string>()
  for (const config of ordered) {
    if (!Array.isArray(config.outbounds)) continue
    for (const outbound of config.outbounds) {
      if (outbound.protocol !== 'vless') continue
      try {
        const url = xrayVlessLink(outbound)
        const identity = url.split('#')[0]
        if (unique.has(identity)) continue
        const name = String(config.remarks || outbound.tag || 'Happ VLESS').replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
        const proxy = parseProxyLink(url)
        if (isPlaceholderCandidate(proxy, name)) continue
        unique.add(identity)
        result.push({
          url,
          name: name.slice(0, 120),
          country: 'Happ',
          countryCode: '',
          latencyMs: 0,
          lastWorkedAt: 0,
        })
      } catch {
        continue
      }
      if (result.length >= 50) return result
    }
  }
  return result
}

interface XrayConfig {
  remarks?: unknown
  outbounds?: XrayOutbound[]
}

interface XrayOutbound {
  protocol?: unknown
  tag?: unknown
  settings?: {
    vnext?: Array<{
      address?: unknown
      port?: unknown
      users?: Array<{
        id?: unknown
        encryption?: unknown
        flow?: unknown
      }>
    }>
  }
  streamSettings?: {
    network?: unknown
    security?: unknown
    tcpSettings?: { header?: { type?: unknown } }
    tlsSettings?: {
      serverName?: unknown
      fingerprint?: unknown
      allowInsecure?: unknown
      alpn?: unknown
    }
    realitySettings?: {
      serverName?: unknown
      publicKey?: unknown
      shortId?: unknown
      fingerprint?: unknown
      spiderX?: unknown
    }
    wsSettings?: { path?: unknown; headers?: { Host?: unknown; host?: unknown } }
    grpcSettings?: { serviceName?: unknown }
    httpUpgradeSettings?: { path?: unknown; host?: unknown }
  }
}

function xrayVlessLink(outbound: XrayOutbound): string {
  const next = outbound.settings?.vnext?.[0]
  const user = next?.users?.[0]
  if (!next || typeof next.address !== 'string' || !next.address || typeof user?.id !== 'string' || !user.id) {
    throw new Error('Invalid VLESS server.')
  }
  const port = Number(next.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid VLESS port.')
  const url = new URL('vless://localhost')
  url.hostname = next.address.includes(':') ? `[${next.address}]` : next.address
  url.port = String(port)
  url.username = user.id
  const encryption = typeof user.encryption === 'string' ? user.encryption : 'none'
  url.searchParams.set('encryption', encryption || 'none')
  if (typeof user.flow === 'string' && user.flow) url.searchParams.set('flow', user.flow)

  const stream = outbound.streamSettings
  const security = String(stream?.security || 'none').toLowerCase()
  url.searchParams.set('security', security)
  if (security === 'tls') {
    const tls = stream?.tlsSettings
    if (typeof tls?.serverName === 'string') url.searchParams.set('sni', tls.serverName)
    if (typeof tls?.fingerprint === 'string') url.searchParams.set('fp', tls.fingerprint)
    if (tls?.allowInsecure === true) url.searchParams.set('allowInsecure', '1')
    if (Array.isArray(tls?.alpn)) url.searchParams.set('alpn', tls.alpn.join(','))
  } else if (security === 'reality') {
    const reality = stream?.realitySettings
    if (typeof reality?.serverName === 'string') url.searchParams.set('sni', reality.serverName)
    if (typeof reality?.publicKey === 'string') url.searchParams.set('pbk', reality.publicKey)
    if (typeof reality?.shortId === 'string') url.searchParams.set('sid', reality.shortId)
    if (typeof reality?.fingerprint === 'string') url.searchParams.set('fp', reality.fingerprint)
    if (typeof reality?.spiderX === 'string') url.searchParams.set('spx', reality.spiderX)
  }

  const network = String(stream?.network || 'tcp').toLowerCase()
  url.searchParams.set('type', network)
  if (network === 'tcp' && stream?.tcpSettings?.header?.type && stream.tcpSettings.header.type !== 'none') {
    throw new Error('Unsupported TCP header.')
  }
  if (network === 'ws' || network === 'websocket') {
    const ws = stream?.wsSettings
    if (typeof ws?.path === 'string') url.searchParams.set('path', ws.path)
    const host = ws?.headers?.Host ?? ws?.headers?.host
    if (typeof host === 'string') url.searchParams.set('host', host)
  } else if (network === 'grpc') {
    const serviceName = stream?.grpcSettings?.serviceName
    if (typeof serviceName === 'string') url.searchParams.set('serviceName', serviceName)
  } else if (network === 'httpupgrade') {
    const upgrade = stream?.httpUpgradeSettings
    if (typeof upgrade?.path === 'string') url.searchParams.set('path', upgrade.path)
    if (typeof upgrade?.host === 'string') url.searchParams.set('host', upgrade.host)
  } else if (network !== 'tcp') {
    throw new Error('Unsupported transport.')
  }
  return url.toString()
}

async function mapLimit<T, R>(values: T[], limit: number, work: (value: T) => Promise<R>, signal?: AbortSignal): Promise<R[]> {
  const results = new Array<R>(values.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (next < values.length && !signal?.aborted) {
      const index = next
      next += 1
      results[index] = await work(values[index])
    }
  }))
  return results
}
