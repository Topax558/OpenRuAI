import { Bot, ChevronRight, Heart, Route, ShieldCheck, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { AppPaths, AppSettings, ThemeMode, TunnelState } from '../../shared/types'
import { DONATION_URL } from '../../shared/config'
import { AutomationModal } from './components/AutomationModal'
import { IconButton } from './components/IconButton'
import { OnboardingModal } from './components/OnboardingModal'
import { PowerSwitch } from './components/PowerSwitch'
import { RoutesModal } from './components/RoutesModal'
import { StatusCard } from './components/StatusCard'
import { TitleBar } from './components/TitleBar'
import { errorText } from './lib/errors'

type OpenModal = 'automation' | 'routes' | null

export default function App() {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [state, setState] = useState<TunnelState | null>(null)
  const [paths, setPaths] = useState<AppPaths | null>(null)
  const [modal, setModal] = useState<OpenModal>(null)
  const [togglePending, setTogglePending] = useState(false)
  const [onboardingDismissed, setOnboardingDismissed] = useState(false)
  const [toast, setToast] = useState('')

  useEffect(() => {
    let disposed = false
    void Promise.all([
      window.openruai.getSettings(),
      window.openruai.getState(),
      window.openruai.getPaths(),
    ]).then(([storedSettings, storedState, appPaths]) => {
      if (disposed) return
      setSettings(storedSettings)
      setState(storedState)
      setPaths(appPaths)
    }).catch((error) => {
      if (!disposed) setToast(errorText(error))
    })
    const unsubscribe = window.openruai.onState(setState)
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const theme = settings?.theme ?? 'system'
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'light' : 'dark') : theme
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [settings?.theme])

  useEffect(() => {
    if (state?.error) setToast(state.error)
  }, [state?.error])

  useEffect(() => {
    if (!toast || (state?.error && toast === state.error)) return
    const timer = window.setTimeout(() => setToast(''), 5500)
    return () => window.clearTimeout(timer)
  }, [toast, state?.error])

  const toggleTunnel = async () => {
    if (!settings?.subscriptionUrl) {
      setToast('Укажите ссылку на подписку в настройках')
      setOnboardingDismissed(true)
      setModal('routes')
      return
    }
    setTogglePending(true)
    try {
      const next = await window.openruai.toggleTunnel()
      setState(next)
      setSettings(await window.openruai.getSettings())
    } catch (error) {
      setToast(errorText(error))
    } finally {
      setTogglePending(false)
    }
  }

  const saveSettings = async (patch: Partial<AppSettings>, closeModal = true) => {
    try {
      setSettings(await window.openruai.updateSettings(patch))
      if (closeModal) setModal(null)
      const currentState = await window.openruai.getState()
      setToast(currentState.error ?? 'Настройки применены')
    } catch (error) {
      const message = errorText(error)
      if (closeModal) throw new Error(message)
      setToast(message)
    }
  }

  const cycleTheme = () => {
    if (!settings) return
    const modes: ThemeMode[] = ['dark', 'light', 'system']
    const theme = modes[(modes.indexOf(settings.theme) + 1) % modes.length]
    void saveSettings({ theme }, false)
  }

  const completeOnboarding = async (subscriptionUrl: string) => {
    setSettings(await window.openruai.updateSettings({ subscriptionUrl }))
    setToast('Подписка сохранена. Теперь можно включить туннель.')
  }

  const status = state?.status ?? 'disconnected'
  const statusText = status === 'connected'
    ? 'Подключено'
    : status === 'connecting'
      ? 'Подключение…'
      : status === 'disconnecting'
        ? 'Отключение…'
        : status === 'error'
          ? 'Ошибка'
          : 'Отключено'

  return (
    <div className="widget-shell flex h-full flex-col">
      <TitleBar theme={settings?.theme ?? 'system'} onCycleTheme={cycleTheme} />
      <main className="flex min-h-0 flex-1 flex-col px-5 pb-4">
        <header className="flex h-[68px] shrink-0 items-center justify-center gap-3">
          <span className="logo-tile"><Sparkles size={27} strokeWidth={1.9} /></span>
          <div>
            <h1 className="text-[23px] font-semibold leading-6 tracking-[-0.04em] text-slate-50">OpenRuAI</h1>
            <p className="mt-1 text-[10px] tracking-wide text-slate-500">Доступ к ИИ, YouTube и Discord</p>
          </div>
        </header>

        <div className={`mt-2 text-center text-[11px] font-medium tracking-wide ${status === 'connected' ? 'text-emerald-400' : status === 'error' ? 'text-rose-300' : 'text-slate-500'}`}>
          {statusText}
        </div>
        {state?.automationActive && <div className="mt-1 text-center text-[8px] text-emerald-400">Автоматически: {state.activeProcesses.join(', ')}</div>}

        <div className="mt-3 shrink-0">
          <PowerSwitch status={status} disabled={togglePending && status !== 'connecting'} onToggle={() => void toggleTunnel()} />
        </div>

        <div className="mt-5 space-y-2.5">
          {state && <StatusCard state={state} />}

          <div
            className="widget-card flex cursor-pointer items-center gap-3 px-3.5 py-3"
            role="button"
            tabIndex={0}
            onClick={() => setModal('automation')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.target === event.currentTarget) setModal('automation')
            }}
          >
            <span className="card-icon bg-emerald-500/12 text-emerald-400"><Bot size={19} /></span>
            <div className="min-w-0 flex-1">
              <div className="card-eyebrow">Автоматизация</div>
              <div className="mt-0.5 text-[12px] font-semibold text-slate-200">
                {settings?.automationEnabled ? 'Автозапуск включён' : 'Добавить автоматизацию'}
              </div>
              <div className="mt-1 truncate text-[9px] text-slate-500">
                {settings?.processes.length ? `${settings.processes.length} прил. · по запуску и закрытию` : 'Выберите процессы-триггеры'}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings?.automationEnabled ?? false}
              aria-label="Включить автоматизацию"
              className={`mini-switch shrink-0 ${settings?.automationEnabled ? 'bg-emerald-500 after:translate-x-4' : ''}`}
              onClick={(event) => {
                event.stopPropagation()
                if (settings) void saveSettings({ automationEnabled: !settings.automationEnabled }, false)
              }}
            />
            <ChevronRight size={14} className="shrink-0 text-slate-600" />
          </div>

          <button type="button" className="widget-card flex w-full items-center gap-3 px-3.5 py-3 text-left" onClick={() => setModal('routes')}>
            <span className="card-icon bg-emerald-500/12 text-emerald-400"><SlidersHorizontal size={18} /></span>
            <span className="min-w-0 flex-1">
              <span className="card-eyebrow block">Настройки и маршруты</span>
              <span className="mt-0.5 block text-[12px] font-semibold text-slate-200">
                {settings?.subscriptionUrl ? 'Happ-подписка' : 'Добавить подписку'}
              </span>
              <span className="mt-1 block truncate text-[9px] text-slate-500">
                {!settings?.subscriptionUrl
                  ? 'Вставьте ссылку на подписку'
                  : `${settings?.domains.length ?? 0} доменов · ${settings?.processes.length ?? 0} процессов`}
              </span>
            </span>
            <ChevronRight size={14} className="shrink-0 text-slate-600" />
          </button>
        </div>

        <footer className="mt-auto flex flex-col items-center gap-1 pt-2">
          <div className="flex items-center gap-1.5 text-[8px] tracking-wide text-slate-600">
            <ShieldCheck size={11} />
            Выбранное — PROXY · Остальное — DIRECT
          </div>
          <button type="button" className="donation-link" onClick={() => void window.openruai.openExternal(DONATION_URL)}>
            <Heart size={11} /> Поддержать проект
          </button>
        </footer>
      </main>

      {modal === 'automation' && settings && state && (
        <AutomationModal settings={settings} state={state} onClose={() => setModal(null)} onSave={(patch) => saveSettings(patch)} />
      )}
      {modal === 'routes' && settings && state && (
        <RoutesModal settings={settings} state={state} paths={paths} onClose={() => setModal(null)} onSave={saveSettings} />
      )}
      {settings && !onboardingDismissed && !settings.subscriptionUrl && (
        <OnboardingModal onContinue={completeOnboarding} onClose={() => setOnboardingDismissed(true)} />
      )}
      {toast && (
        <div className={`toast-enter absolute bottom-4 left-4 right-4 z-50 max-h-40 overflow-y-auto rounded-xl border px-3 py-2.5 text-[10px] leading-4 shadow-2xl shadow-black/50 ${state?.error && toast === state.error ? 'border-rose-400/40 bg-rose-950/95 text-rose-200' : 'border-white/10 bg-slate-800/95 text-slate-200'}`}>
          <button type="button" onClick={() => setToast('')} className="w-full text-left">{toast}</button>
        </div>
      )}
      {!state && <div className="absolute inset-0 flex items-center justify-center rounded-[12px] bg-[#0D0E11] text-xs text-slate-500"><IconButton label="Загрузка" disabled><Route /></IconButton></div>}
    </div>
  )
}
