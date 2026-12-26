import { Bot, FolderOpen, LoaderCircle, Plus } from 'lucide-react'
import { useState } from 'react'
import { SUPPORTED_PROCESSES, type AppSettings, type TunnelState } from '../../../shared/types'
import { Modal } from './Modal'

interface AutomationModalProps {
  settings: AppSettings
  state: TunnelState
  onClose: () => void
  onSave: (settings: Partial<AppSettings>) => Promise<void>
}

export function AutomationModal({ settings, state, onClose, onSave }: AutomationModalProps) {
  const [enabled, setEnabled] = useState(settings.automationEnabled)
  const [selected, setSelected] = useState<string[]>(settings.processes)
  const [customProcess, setCustomProcess] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const available = [...new Map(
    [...SUPPORTED_PROCESSES, ...selected].map((name) => [name.toLowerCase(), name]),
  ).values()]

  const addExecutable = (name: string) => {
    const executable = /\.(?:exe|com)$/i.test(name) ? name : `${name}.exe`
    setSelected((current) => current.some((item) => item.toLowerCase() === executable.toLowerCase())
      ? current
      : [...current, executable])
  }

  const addProcess = () => {
    const name = customProcess.trim().replace(/^.*[\\/]/, '')
    if (!name) return
    addExecutable(name)
    setCustomProcess('')
  }

  const browseExecutable = async () => {
    setError('')
    try {
      const name = await window.openruai.selectExecutable()
      if (name) addExecutable(name)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  const toggleProcess = (name: string) => {
    setSelected((current) => current.some((item) => item.toLowerCase() === name.toLowerCase())
      ? current.filter((item) => item.toLowerCase() !== name.toLowerCase())
      : [...current, name])
  }

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      await onSave({ automationEnabled: enabled, processes: selected })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="Автоматизация" subtitle="Включение по запуску выбранных приложений" icon={<Bot size={18} />} onClose={onClose} busy={saving}>
      <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/6 bg-white/3 px-3 py-3">
        <span>
          <span className="block text-[11px] font-medium text-slate-200">Автоматическое управление</span>
          <span className="mt-1 block text-[9px] text-slate-500">Отключение после закрытия всех приложений</span>
        </span>
        <input type="checkbox" className="peer sr-only" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span className="mini-switch peer-checked:bg-emerald-500 peer-checked:after:translate-x-4" />
      </label>

      <div className="mb-2 mt-4 flex items-center justify-between">
        <span className="card-eyebrow">Приложения-триггеры</span>
        <span className="text-[9px] text-slate-600">выбрано: {selected.length}</span>
      </div>
      <div className="space-y-1.5">
        {available.map((name) => {
          const checked = selected.some((item) => item.toLowerCase() === name.toLowerCase())
          const running = state.runningProcesses.includes(name.toLowerCase())
          return (
            <label key={name} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition ${checked ? 'border-emerald-400/25 bg-emerald-500/8' : 'border-white/5 bg-white/2 hover:bg-white/4'}`}>
              <input type="checkbox" checked={checked} onChange={() => toggleProcess(name)} className="h-4 w-4 rounded accent-emerald-500" />
              <span className="flex-1 text-[11px] text-slate-300">{name}</span>
              <span className={`flex items-center gap-1 text-[8px] ${running ? 'text-emerald-400' : 'text-slate-600'}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${running ? 'bg-emerald-400' : 'bg-slate-700'}`} />
                {running ? 'запущен' : 'не запущен'}
              </span>
            </label>
          )
        })}
      </div>
      <div className="mt-3 flex gap-2">
        <input
          value={customProcess}
          onChange={(event) => setCustomProcess(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') addProcess() }}
          placeholder="Другая программа.exe"
          className="field-input min-w-0 flex-1"
          maxLength={120}
        />
        <button type="button" onClick={addProcess} disabled={!customProcess.trim()} className="secondary-button px-3" title="Добавить по имени">
          <Plus size={15} />
        </button>
        <button type="button" onClick={() => void browseExecutable()} className="secondary-button px-3" title="Выбрать .exe или .com в проводнике">
          <FolderOpen size={15} />
        </button>
      </div>
      <p className="mt-3 text-[9px] leading-4 text-slate-500">
        Выбранные процессы направляются через прокси независимо от их доменов. Добавьте программу по имени или выберите её .exe / .com файл в проводнике — путь сохраняться не будет.
      </p>
      {error && <div className="form-error">{error}</div>}
      <button type="button" disabled={saving} onClick={() => void save()} className="primary-button mt-4 w-full">
        {saving && <LoaderCircle size={13} className="animate-spin" />}
        {saving ? 'Сохранение…' : 'Сохранить автоматизацию'}
      </button>
    </Modal>
  )
}
