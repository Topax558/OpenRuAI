export const TELEGRAM_DOMAINS = [
  'telegram.org',
  'telegram.me',
  't.me',
  'telegra.ph',
  'telegram.dog',
  'cdn-telegram.org',
  'telesco.pe',
]

export const TELEGRAM_CIDRS = [
  '91.108.4.0/22',
  '91.108.8.0/22',
  '91.108.12.0/22',
  '91.108.16.0/22',
  '91.108.20.0/22',
  '91.108.56.0/22',
  '149.154.160.0/20',
  '185.76.151.0/24',
  '2001:b28:f23d::/48',
  '2001:b28:f23f::/48',
  '2001:67c:4e8::/48',
  '2a0a:f280::/32',
]

export const MEDIA_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'ytimg.com',
  'googlevideo.com',
  'ggpht.com',
  'youtubei.googleapis.com',
  'yt3.ggpht.com',
  'youtube-nocookie.com',
  'discord.com',
  'discordapp.com',
  'discord.gg',
  'discordapp.net',
  'discordstatus.com',
  'discordcdn.com',
  'discord.media',
  'discord-attachments-uploads-prd.storage.googleapis.com',
  'whatsapp.com',
  'whatsapp.net',
  'wa.me',
]

export const DEFAULT_DOMAINS = [
  'openai.com',
  'chatgpt.com',
  'anthropic.com',
  'claude.ai',
  'googleapis.com',
  'gemini.google.com',
  'aistudio.google.com',
  'github.com',
  'copilot.github.com',
  ...MEDIA_DOMAINS,
  ...TELEGRAM_DOMAINS,
]

export const SUPPORTED_PROCESSES = [
  'Code.exe',
  'Cursor.exe',
  'ChatGPT.exe',
  'Codex.exe',
  'Claude.exe',
  'Copilot.exe',
  'Perplexity.exe',
  'DeepSeek.exe',
  'Grok.exe',
  'gemini.exe',
  'opencode.exe',
  'aider.exe',
  'Windsurf.exe',
  'Zed.exe',
  'WindowsTerminal.exe',
  'Discord.exe',
  'WhatsApp.exe',
  'chrome.exe',
  'godot.exe',
]

export type ThemeMode = 'dark' | 'light' | 'system'

export interface AppSettings {
  theme: ThemeMode
  subscriptionUrl: string
  domains: string[]
  processes: string[]
  automationEnabled: boolean
}

export type TunnelStatus = 'disconnected' | 'connecting' | 'connected' | 'disconnecting' | 'error'

export interface TunnelState {
  status: TunnelStatus
  error: string | null
  pingMs: number | null
  pingTcpMs: number | null
  pingChecking: boolean
  manualEnabled: boolean
  automationActive: boolean
  activeProcesses: string[]
  runningProcesses: string[]
  engineAvailable: boolean
  statusDetail: string
  gatewayName: string
  gatewayCountry: string
  gatewayCountryCode: string
  gatewayLatencyMs: number | null
}

export interface AppPaths {
  enginePath: string
  configPath: string
  logPath: string
  dataDirectory: string
}
