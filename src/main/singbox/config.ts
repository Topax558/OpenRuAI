import { isIP } from 'node:net'
import type { AppSettings } from '../../shared/types'
import { MEDIA_DOMAINS, TELEGRAM_CIDRS, TELEGRAM_DOMAINS } from '../../shared/types'

export interface ParsedProxy {
  protocol: string
  server: string
  port: number
  outbound: Record<string, unknown>
}

export function parseProxyLink(raw: string): ParsedProxy {
  const value = raw.trim()
  if (!value) throw new Error('Вставьте ссылку-ключ прокси в настройках.')
  if (value.toLowerCase().startsWith('ss://')) return parseShadowsocks(value)
  if (value.toLowerCase().startsWith('vmess://')) return parseVmess(value)

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('Некорректная ссылка-ключ прокси.')
  }

  const protocol = url.protocol.replace(':', '').toLowerCase()
  const server = url.hostname.replace(/^\[|\]$/g, '')
  if (!server) throw new Error('В ссылке прокси не указан сервер.')
  const port = readPort(url, protocol)
  const common = { server, server_port: port }

  if (protocol === 'vless') {
    const encryption = url.searchParams.get('encryption')
    if (encryption && encryption !== 'none') {
      throw new Error('VLESS с нестандартным encryption не поддерживается.')
    }
    const uuid = safeDecode(url.username)
    if (!uuid) throw new Error('В VLESS-ссылке отсутствует UUID.')
    const outbound: Record<string, unknown> = {
      type: 'vless',
      tag: 'proxy',
      ...common,
      uuid,
      tls: buildTls(url, server, false),
    }
    const flow = url.searchParams.get('flow')
    if (flow) outbound.flow = flow
    outbound.packet_encoding = url.searchParams.get('packetEncoding') || url.searchParams.get('packet_encoding') || 'xudp'
    const transport = buildTransport(url)
    if (transport) outbound.transport = transport
    return { protocol, server, port, outbound }
  }

  if (protocol === 'trojan') {
    const password = safeDecode(url.username)
    if (!password) throw new Error('В Trojan-ссылке отсутствует пароль.')
    const outbound: Record<string, unknown> = {
      type: 'trojan',
      tag: 'proxy',
      ...common,
      password,
      tls: buildTls(url, server, true),
    }
    const transport = buildTransport(url)
    if (transport) outbound.transport = transport
    return { protocol, server, port, outbound }
  }

  if (protocol === 'hy2' || protocol === 'hysteria2') {
    const password = [safeDecode(url.username), safeDecode(url.password)].filter(Boolean).join(':')
    if (!password) throw new Error('В Hysteria2-ссылке отсутствует пароль.')
    const tls: Record<string, unknown> = {
      enabled: true,
      server_name: url.searchParams.get('sni') || server,
      insecure: ['1', 'true'].includes((url.searchParams.get('insecure') || '').toLowerCase()),
    }
    const alpn = url.searchParams.get('alpn')
    if (alpn) tls.alpn = alpn.split(',').filter(Boolean)
    const outbound: Record<string, unknown> = { type: 'hysteria2', tag: 'proxy', ...common, password, tls }
    const obfs = url.searchParams.get('obfs')
    if (obfs) {
      if (obfs !== 'salamander') throw new Error(`Hysteria2 obfs=${obfs} не поддерживается.`)
      const obfsPassword = url.searchParams.get('obfs-password') || url.searchParams.get('obfsPassword')
      if (!obfsPassword) throw new Error('В Hysteria2-ссылке отсутствует obfs-password.')
      outbound.obfs = { type: 'salamander', password: obfsPassword }
    }
    return { protocol: 'hy2', server, port, outbound }
  }

  if (protocol === 'socks5' || protocol === 'socks') {
    return {
      protocol: 'socks5',
      server,
      port,
      outbound: {
        type: 'socks', tag: 'proxy', ...common, version: '5',
        ...readCredentials(url),
      },
    }
  }

  if (protocol === 'http') {
    return {
      protocol,
      server,
      port,
      outbound: { type: 'http', tag: 'proxy', ...common, ...readCredentials(url) },
    }
  }

  throw new Error('Поддерживаются ссылки vless://, trojan://, ss://, vmess://, hy2://, socks5:// и http://.')
}

export function buildSingBoxConfig(settings: AppSettings, proxyLink: string): Record<string, unknown> {
  const parsedProxy = parseProxyLink(proxyLink)
  const proxy = parsedProxy.outbound
  const domains = [...new Set([...settings.domains, ...MEDIA_DOMAINS, ...TELEGRAM_DOMAINS])]
  const processes = [...new Set(['Discord.exe', 'WhatsApp.exe', ...settings.processes])]
  const routeRules: Record<string, unknown>[] = [
    { protocol: ['dns'], action: 'hijack-dns' },
    { action: 'sniff' },
    { process_name: ['sing-box.exe'], action: 'route', outbound: 'direct' },
    directServerRule(parsedProxy.server),
    { ip_is_private: true, action: 'route', outbound: 'direct' },
    { ip_cidr: TELEGRAM_CIDRS, action: 'route', outbound: 'proxy' },
  ]
  if (domains.length) {
    routeRules.push({ domain_suffix: domains, action: 'route', outbound: 'proxy' })
  }
  if (processes.length) {
    routeRules.push({ process_name: processes, action: 'route', outbound: 'proxy' })
  }

  return {
    log: { level: 'info', timestamp: true },
    dns: {
      servers: [
        { type: 'udp', tag: 'dns-direct', server: '223.5.5.5', server_port: 53 },
        { type: 'https', tag: 'dns-proxy', server: '1.1.1.1', server_port: 443, path: '/dns-query', detour: 'proxy' },
      ],
      rules: [
        ...(!isIP(parsedProxy.server)
          ? [{ domain: [parsedProxy.server], action: 'route', server: 'dns-direct' }]
          : []),
        ...(domains.length
          ? [{ domain_suffix: domains, action: 'route', server: 'dns-proxy' }]
          : []),
      ],
      final: 'dns-direct',
      strategy: 'prefer_ipv4',
    },
    inbounds: [
      {
        type: 'tun',
        tag: 'tun-in',
        interface_name: 'OpenRuAI',
        address: ['172.18.0.1/30'],
        mtu: 1500,
        auto_route: true,
        strict_route: false,
        stack: 'system',
      },
    ],
    outbounds: [proxy, { type: 'direct', tag: 'direct' }],
    route: {
      rules: routeRules,
      final: 'direct',
      auto_detect_interface: true,
      default_domain_resolver: 'dns-direct',
    },
  }
}

function directServerRule(server: string): Record<string, unknown> {
  const version = isIP(server)
  if (version) {
    return { ip_cidr: [`${server}/${version === 4 ? 32 : 128}`], action: 'route', outbound: 'direct' }
  }
  return { domain: [server], action: 'route', outbound: 'direct' }
}

function buildTls(url: URL, server: string, tlsByDefault: boolean): Record<string, unknown> | undefined {
  const security = (url.searchParams.get('security') || (tlsByDefault ? 'tls' : 'none')).toLowerCase()
  if (!['none', 'tls', 'reality'].includes(security)) {
    throw new Error(`Тип TLS security=${security} не поддерживается.`)
  }
  if (security === 'none') return undefined

  const fingerprint = url.searchParams.get('fp') || (security === 'reality' ? 'chrome' : '')
  const tls: Record<string, unknown> = {
    enabled: true,
    server_name: url.searchParams.get('sni') || server,
    insecure: ['1', 'true'].includes((url.searchParams.get('allowInsecure') || url.searchParams.get('insecure') || '').toLowerCase()),
  }
  if (fingerprint) tls.utls = { enabled: true, fingerprint }
  if (security === 'reality') {
    const publicKey = url.searchParams.get('pbk')
    if (!publicKey) throw new Error('В VLESS Reality-ссылке отсутствует параметр pbk.')
    const spiderX = url.searchParams.get('spx')
    if (spiderX && spiderX !== '/') throw new Error('Нестандартный VLESS Reality spx не поддерживается sing-box.')
    tls.reality = { enabled: true, public_key: publicKey, short_id: url.searchParams.get('sid') || '' }
  }
  const alpn = url.searchParams.get('alpn')
  if (alpn) tls.alpn = alpn.split(',').filter(Boolean)
  return tls
}

function buildTransport(url: URL): Record<string, unknown> | undefined {
  const type = (url.searchParams.get('type') || 'tcp').toLowerCase()
  const path = url.searchParams.get('path') || '/'
  const host = url.searchParams.get('host') || ''
  if (['tcp', 'none', ''].includes(type)) return undefined
  if (type === 'ws' || type === 'websocket') {
    const transport: Record<string, unknown> = {
      type: 'ws', path, headers: host ? { Host: host } : {},
    }
    const earlyData = Number(url.searchParams.get('ed') || 0)
    if (Number.isFinite(earlyData) && earlyData > 0) {
      transport.max_early_data = earlyData
      transport.early_data_header_name = 'Sec-WebSocket-Protocol'
    }
    return transport
  }
  if (type === 'grpc') {
    return { type: 'grpc', service_name: url.searchParams.get('serviceName') || url.searchParams.get('service_name') || '' }
  }
  if (type === 'httpupgrade') return { type: 'httpupgrade', host, path }
  if (type === 'http') return { type: 'http', host: host ? [host] : [], path }
  throw new Error(`Транспорт ${type} пока не поддерживается.`)
}

function parseVmess(value: string): ParsedProxy {
  let data: Record<string, unknown>
  try {
    const parsed = JSON.parse(decodeBase64(value.slice(8))) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    data = parsed as Record<string, unknown>
  } catch (error) {
    throw new Error('Некорректная VMess-ссылка: ожидается Base64 JSON.', { cause: error })
  }
  const server = typeof data.add === 'string' ? data.add.trim() : ''
  const port = Number(data.port)
  const uuid = typeof data.id === 'string' ? data.id.trim() : ''
  const alterId = Number(data.aid ?? 0)
  if (!server || !uuid || !Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(alterId) || alterId < 0) {
    throw new Error('В VMess-ссылке указаны некорректные сервер, порт или UUID.')
  }
  const link = new URL('vmess://localhost')
  const network = typeof data.net === 'string' ? data.net : 'tcp'
  link.searchParams.set('type', network)
  if (typeof data.path === 'string') link.searchParams.set('path', data.path)
  const host = Array.isArray(data.host) ? data.host[0] : data.host
  if (typeof host === 'string') link.searchParams.set('host', host)
  const serviceName = data.serviceName ?? data.service_name ?? (network === 'grpc' ? data.path : '')
  if (typeof serviceName === 'string') link.searchParams.set('serviceName', serviceName)
  const outbound: Record<string, unknown> = {
    type: 'vmess',
    tag: 'proxy',
    server,
    server_port: port,
    uuid,
    security: String(data.security ?? data.scy ?? 'auto').toLowerCase(),
    alter_id: alterId,
  }
  const transport = buildTransport(link)
  if (transport) outbound.transport = transport
  if (data.tls === 'tls' || data.tls === true) {
    const sni = typeof data.sni === 'string' && data.sni ? data.sni : host
    if (typeof sni === 'string' && sni) link.searchParams.set('sni', sni)
    if (typeof data.fp === 'string') link.searchParams.set('fp', data.fp)
    if (data.allowInsecure === true || data.insecure === true || data.allowInsecure === 1 || data.insecure === 1) {
      link.searchParams.set('allowInsecure', '1')
    }
    if (Array.isArray(data.alpn)) link.searchParams.set('alpn', data.alpn.join(','))
    outbound.tls = buildTls(link, server, true)
  }
  return { protocol: 'vmess', server, port, outbound }
}

function parseShadowsocks(value: string): ParsedProxy {
  const withoutFragment = value.slice(5).split('#')[0]
  const queryIndex = withoutFragment.indexOf('?')
  const main = queryIndex >= 0 ? withoutFragment.slice(0, queryIndex) : withoutFragment
  const query = queryIndex >= 0 ? withoutFragment.slice(queryIndex + 1) : ''
  const decodedMain = main.includes('@') ? main : decodeBase64(safeDecode(main))
  const at = decodedMain.lastIndexOf('@')
  if (at < 0) throw new Error('Некорректная Shadowsocks-ссылка.')

  let credentials = safeDecode(decodedMain.slice(0, at))
  if (!credentials.includes(':')) credentials = decodeBase64(credentials)
  const separator = credentials.indexOf(':')
  const method = credentials.slice(0, separator)
  const password = credentials.slice(separator + 1)
  if (!method || !password) throw new Error('В Shadowsocks-ссылке не указаны метод или пароль.')

  let address: URL
  try {
    address = new URL(`http://${decodedMain.slice(at + 1)}`)
  } catch {
    throw new Error('Некорректный адрес Shadowsocks-сервера.')
  }
  const server = address.hostname.replace(/^\[|\]$/g, '')
  const port = readPort(address, 'ss')
  const outbound: Record<string, unknown> = {
    type: 'shadowsocks', tag: 'proxy', server, server_port: port, method, password,
  }
  const plugin = new URLSearchParams(query).get('plugin')
  if (plugin) {
    const [name, ...options] = plugin.split(';')
    if (!['obfs-local', 'v2ray-plugin'].includes(name)) {
      throw new Error(`Shadowsocks plugin ${name} не поддерживается.`)
    }
    outbound.plugin = name
    outbound.plugin_opts = options.join(';')
  }
  return { protocol: 'ss', server, port, outbound }
}

function readPort(url: URL, protocol: string): number {
  const port = Number(url.port || (protocol === 'http' ? 80 : protocol === 'socks5' || protocol === 'socks' ? 1080 : 0))
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Укажите корректный порт прокси-сервера (1–65535).')
  }
  return port
}

function readCredentials(url: URL): Record<string, string> {
  const credentials: Record<string, string> = {}
  if (url.username) credentials.username = safeDecode(url.username)
  if (url.password) credentials.password = safeDecode(url.password)
  return credentials
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new Error('Ссылка содержит некорректное percent-кодирование.')
  }
}

function decodeBase64(value: string): string {
  try {
    if (!value || !/^[A-Za-z0-9+/_-]*={0,2}$/.test(value)) throw new Error()
    const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4)
    const result = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(padded, 'base64'))
    if (!result) throw new Error()
    return result
  } catch (error) {
    throw new Error('Не удалось декодировать Base64-ссылку как UTF-8.', { cause: error })
  }
}
