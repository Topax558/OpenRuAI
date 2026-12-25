import { ExternalLink, FolderOpen, LoaderCircle, Route, Send, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import type { AppPaths, AppSettings, TunnelState } from '../../../shared/types'
import { errorText } from '../lib/errors'
import { Modal } from './Modal'

interface RoutesModalProps {
  settings: AppSettings
  state: TunnelState
  paths: AppPaths | null
  onClose: () => void
  onSave: (settings: Partial<AppSettings>, closeModal?: boolean) => Promise<void>
}

export function RoutesModal({ settings, state, paths, onClose, onSave }: RoutesModalProps) {
  const [subscriptionUrl, setSubscriptionUrl] = useState(settings.subscriptionUrl)
  const [domains, setDomains] = useState(settings.domains.join('\n'))
  const [processes, setProcesses] = useState(settings.processes.join('\n'))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      await onSave({
        subscriptionUrl,
        domains: domains.split(/\r?\n/),
        processes: processes.split(/\r?\n/),
      })
      onClose()
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setSaving(false)
    }
  }

  const runAction = async (action: () => Promise<void>) => {
    try {
      await action()
    } catch (cause) {
      setError(errorText(cause))
    }
  }

  const busy = saving
  return (
    <Modal title="Настройки и маршруты" subtitle="Только перечисленное идёт через прокси" icon={<Route size={18} />} onClose={onClose} busy={busy}>
      <div>
        <label htmlFor="subscription-url" className="form-label mb-2 block">Ссылка на Happ-подписку</label>
        <input
          id="subscription-url"
          type="url"
          value={subscriptionUrl}
          onChange={(event) => setSubscriptionUrl(event.target.value)}
          placeholder="https://…"
          spellCheck={false}
          autoComplete="off"
          className="form-input font-mono text-[10px]"
        />
        <p className="form-hint">Поддерживаются Happ/Xray JSON и Base64. При подключении выбирается самый быстрый рабочий сервер подписки.</p>
      </div>

      <label htmlFor="domains" className="form-label mb-2 mt-4 block">Домены через туннель</label>
      <textarea id="domains" rows={5} value={domains} onChange={(event) => setDomains(event.target.value)} spellCheck={false} className="form-input form-textarea font-mono text-[10px]" />
      <p className="form-hint">Один домен на строку. Поддомены включаются автоматически.</p>

      <label htmlFor="processes" className="form-label mb-2 mt-4 block">Процессы через туннель</label>
      <textarea id="processes" rows={3} value={processes} onChange={(event) => setProcesses(event.target.value)} placeholder={'Code.exe\nCursor.exe'} spellCheck={false} className="form-input form-textarea font-mono text-[10px]" />
      <p className="form-hint">Имя .exe на строку. Эти же процессы доступны как триггеры автоматизации.</p>

      <div className="mt-4 flex items-center gap-2 rounded-xl border border-sky-400/10 bg-sky-400/5 px-3 py-2.5">
        <Send size={14} className="shrink-0 text-sky-300" />
        <div>
          <div className="text-[10px] font-medium text-slate-200">Telegram включён в обход</div>
          <div className="mt-0.5 text-[8px] text-slate-500">Домены и официальные IP-подсети → PROXY</div>
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-white/6 bg-white/2 p-3">
        <div className="flex items-center gap-2">
          <ShieldCheck size={14} className={state.engineAvailable ? 'text-emerald-400' : 'text-amber-400'} />
          <span className="text-[10px] font-medium text-slate-300">{state.engineAvailable ? 'sing-box найден' : 'Требуется sing-box.exe'}</span>
        </div>
        <p className="mt-2 break-all font-mono text-[8px] leading-3 text-slate-600" title={paths?.enginePath}>{paths?.enginePath ?? 'Загрузка пути…'}</p>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => void runAction(() => window.openruai.openEngineFolder())} className="secondary-button flex-1"><FolderOpen size={12} /> Папка движка</button>
          <button type="button" onClick={() => void runAction(() => window.openruai.openDataFolder())} className="secondary-button flex-1"><FolderOpen size={12} /> AppData</button>
          <button type="button" onClick={() => void runAction(() => window.openruai.openExternal('https://github.com/SagerNet/sing-box/releases'))} className="secondary-button" aria-label="Релизы sing-box"><ExternalLink size={12} /></button>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between rounded-lg bg-emerald-400/5 px-3 py-2 text-[8px] text-emerald-300/70">
        <span>Выбранные маршруты: PROXY</span><span>Всё остальное: DIRECT</span>
      </div>
      {error && <div className="form-error">{error}</div>}
      <button id="save-routes" type="button" disabled={busy} onClick={() => void save()} className="primary-button mt-4 w-full">
        {saving && <LoaderCircle size={13} className="animate-spin" />}
        {saving ? 'Проверка и сохранение…' : 'Сохранить и применить'}
      </button>
    </Modal>
  )
}
