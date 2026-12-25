/// <reference types="vite/client" />

import type { OpenRuAiApi } from '../../shared/api'

declare global {
  interface Window {
    openruai: OpenRuAiApi
  }
}

export {}
