import { Clipboard, LoaderCircle, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { errorText } from '../lib/errors'
import { Modal } from './Modal'

interface OnboardingModalProps {
  onContinue: (subscriptionUrl: string) => Promise<void>
  onClose: () => void
}

export function OnboardingModal({ onContinue, onClose }: OnboardingModalProps) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const run = async () => {
    setBusy(true)
    setError('')
    try {
      await onContinue(url.trim())
    } catch (cause) {
      setError(errorText(cause))
      setBusy(false)
    }
  }

  const paste = async () => {
    try {
      setUrl((await navigator.clipboard.readText()).trim())
      setError('')
    } catch {
      setError('Не удалось прочитать буфер обмена. Вставьте ссылку через Ctrl+V.')
    }
  }

  return (
    <Modal
      title="Добро пожаловать в OpenRuAI"
      subtitle="Настройка подписки"
      icon={<Sparkles size={18} />}
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={(event) => {
        event.preventDefault()
        if (url.trim()) void run()
      }}>
        <p className="mb-4 text-[10px] leading-4 text-slate-400">
          Для стабильной работы ИИ-сервисов, YouTube, Discord и WhatsApp без капчи и обрывов вставьте ссылку на вашу подписку (поддерживаются подписки Happ / VLESS / Trojan).
        </p>
        <label htmlFor="onboarding-subscription" className="form-label mb-2 block">URL подписки</label>
        <div className="relative">
          <input
            id="onboarding-subscription"
            type="url"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://…"
            spellCheck={false}
            autoComplete="off"
            autoFocus
            disabled={busy}
            className="form-input pr-11 font-mono text-[10px]"
          />
          <button type="button" onClick={() => void paste()} disabled={busy} aria-label="Вставить из буфера обмена" title="Вставить из буфера обмена" className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/8 hover:text-slate-100 disabled:opacity-40">
            <Clipboard size={14} />
          </button>
        </div>
        <p className="mt-2 text-[8px] text-slate-600">Подписка загружается с User-Agent: Happ/1.0</p>
        {error && <div className="form-error">{error}</div>}
        <button type="submit" disabled={busy || !url.trim()} className="primary-button mt-5 w-full">
          {busy && <LoaderCircle size={13} className="animate-spin" />}
          Сохранить и начать
        </button>
      </form>
    </Modal>
  )
}
