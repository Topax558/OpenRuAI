import { isIP } from 'node:net'
import { parseProxyLink, type ParsedProxy } from './singbox/config'
const COUNTRY_NAMES: Record<string, string> = {
  RU: 'Россия', BY: 'Беларусь', KZ: 'Казахстан', KG: 'Кыргызстан', TJ: 'Таджикистан',
  TM: 'Туркменистан', UZ: 'Узбекистан', AM: 'Армения', AZ: 'Азербайджан', MD: 'Молдова', UA: 'Украина',
  US: 'США', DE: 'Германия', NL: 'Нидерланды', FI: 'Финляндия', FR: 'Франция', GB: 'Великобритания',
  PL: 'Польша', SE: 'Швеция', TR: 'Турция', AE: 'ОАЭ', JP: 'Япония', SG: 'Сингапур', CA: 'Канада',
}

export interface ProxyCandidate {
  url: string
  name: string
  country: string
  countryCode: string
  latencyMs: number
  lastWorkedAt: number
  testMethod?: 'url' | 'tcp'
  tcpLatencyMs?: number
  fromCache?: boolean
}

export function decodeSubscriptionText(subscription: string): string {
  const text = subscription.replace(/^\uFEFF/, '').trim()
  const hasPayload = (value: string) => /(?:vless|trojan|ss|vmess|hy2):\/\//i.test(value) || /^[[{]/.test(value)
  if (hasPayload(text)) return text
  try {
    const compact = text.replace(/\s/g, '')
    if (!compact || !/^[A-Za-z0-9+/_-]*={0,2}$/.test(compact)) return text
    const normalized = compact.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4)
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(padded, 'base64'))
    return hasPayload(decoded.trim()) ? decoded : text
  } catch {
    return text
  }
}

export function isPlaceholderCandidate(proxy: Pick<ParsedProxy, 'server' | 'port'>, name: string): boolean {
  const host = proxy.server.toLowerCase().replace(/^\[|\]$/g, '')
  if (proxy.port === 1 || ['0.0.0.0', '127.0.0.1', '::', '::1'].includes(host)) return true
  if (/app\s+not\s+supported/i.test(name)) return true
  const information = /(?:трафик\s*:|подписка\s*:|traffic\s*:|expires?\s*:|истекает\s*:|осталось\s*:)/i.test(name)
  return information && ['1.1.1.1', '8.8.8.8', 'example.com'].includes(host)
}

export function extractCandidates(subscription: string): ProxyCandidate[] {
  const text = decodeSubscriptionText(subscription)
  const unique = new Set<string>()
  const candidates: ProxyCandidate[] = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!/^(?:vless|trojan|ss|vmess|hy2):\/\//i.test(line)) continue
    const url = line.replace(/[),;]+$/g, '')
    const identity = url.split('#')[0]
    if (unique.has(identity)) continue
    try {
      const proxy = parseProxyLink(url)
      const name = readLabel(url) || `${proxy.protocol.toUpperCase()} · ${proxy.server}`
      if (proxy.outbound.plugin || isPlaceholderCandidate(proxy, name) || isBlockedAddress(proxy.server)) continue
      unique.add(identity)
      const countryCode = countryFromLabel(name)
      candidates.push({ url, name: name.slice(0, 120), country: COUNTRY_NAMES[countryCode] ?? '', countryCode, latencyMs: 0, lastWorkedAt: 0 })
    } catch {
      continue
    }
    if (candidates.length >= 50) break
  }
  return candidates
}

function readLabel(url: string): string {
  const hash = url.indexOf('#')
  if (hash < 0) return ''
  try {
    return decodeURIComponent(url.slice(hash + 1)).replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  } catch {
    return ''
  }
}

function countryFromLabel(label: string): string {
  const characters = [...label]
  for (let index = 0; index < characters.length - 1; index += 1) {
    const first = characters[index].codePointAt(0) ?? 0
    const second = characters[index + 1].codePointAt(0) ?? 0
    if (first >= 0x1f1e6 && first <= 0x1f1ff && second >= 0x1f1e6 && second <= 0x1f1ff) {
      return String.fromCharCode(65 + first - 0x1f1e6, 65 + second - 0x1f1e6)
    }
  }
  const normalized = label.toLowerCase().replace(/[._-]+/g, ' ')
  const words = new Set(normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean))
  const names: Record<string, string> = {
    ru: 'RU', russia: 'RU', russian: 'RU', рф: 'RU', россия: 'RU', by: 'BY', belarus: 'BY', беларусь: 'BY',
    kz: 'KZ', kazakhstan: 'KZ', казахстан: 'KZ', kg: 'KG', kyrgyzstan: 'KG', tj: 'TJ', tajikistan: 'TJ',
    tm: 'TM', turkmenistan: 'TM', uz: 'UZ', uzbekistan: 'UZ', am: 'AM', armenia: 'AM', az: 'AZ', azerbaijan: 'AZ',
    md: 'MD', moldova: 'MD', ua: 'UA', ukraine: 'UA', украина: 'UA', us: 'US', usa: 'US', de: 'DE', germany: 'DE',
    nl: 'NL', netherlands: 'NL', fi: 'FI', finland: 'FI', fr: 'FR', france: 'FR', gb: 'GB', uk: 'GB', pl: 'PL', poland: 'PL',
    se: 'SE', sweden: 'SE', tr: 'TR', turkey: 'TR', ae: 'AE', jp: 'JP', japan: 'JP', sg: 'SG', singapore: 'SG', ca: 'CA', canada: 'CA',
  }
  for (const word of words) if (names[word]) return names[word]
  return ''
}

function isBlockedAddress(host: string): boolean {
  const value = host.toLowerCase().replace(/^\[|\]$/g, '')
  if (value === 'localhost' || value.endsWith('.local') || value.endsWith('.internal')) return true
  if (value.endsWith('.ru') || value.endsWith('.su') || value.endsWith('.xn--p1ai')) return true
  const version = isIP(value)
  if (version === 4) {
    const parts = value.split('.').map(Number)
    return parts[0] === 0 || parts[0] === 10 || parts[0] === 127 || parts[0] >= 224
      || (parts[0] === 169 && parts[1] === 254) || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31)
      || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127)
  }
  if (version === 6) return value === '::' || value === '::1' || /^(?:fc|fd|fe[89ab])/i.test(value)
  return false
}
