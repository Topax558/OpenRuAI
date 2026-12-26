import { Activity, MapPin, Wifi, Zap } from 'lucide-react'
import type { TunnelState } from '../../../shared/types'

export function StatusCard({ state }: { state: TunnelState }) {
  const connected = state.status === 'connected'
  const busy = state.status === 'connecting' || state.status === 'disconnecting'
  const title = connected
    ? 'Подключено — Доступ к ИИ активен'
    : state.status === 'connecting'
      ? 'Подключение…'
      : state.status === 'disconnecting'
        ? 'Отключение…'
        : state.status === 'error'
          ? 'Ошибка подключения'
          : 'Отключено'
  return (
    <section className="widget-card px-4 py-3">
      <div className="flex items-center gap-3">
        <span className={`card-icon ${connected ? 'bg-lime-400/12 text-lime-300' : 'bg-white/5 text-slate-500'}`}>
          <Zap size={19} fill={connected ? 'currentColor' : 'none'} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="card-eyebrow">Статус</div>
          <div className={`mt-0.5 text-[12px] font-semibold leading-4 ${state.status === 'error' ? 'text-rose-300' : connected ? 'text-slate-50' : 'text-slate-300'}`}>
            {title}
          </div>
          <div className="mt-1 flex items-center gap-1 text-[9px] text-slate-500">
            <Activity size={10} className="shrink-0" />
            <span className="truncate" title={state.statusDetail}>
              {state.statusDetail || (busy ? 'Настройка системных маршрутов' : connected ? 'Только выбранные домены и процессы' : 'Весь трафик идёт напрямую')}
            </span>
          </div>
          {connected && state.gatewayName && (
            <div className="mt-1.5 flex items-center gap-1 text-[8px] text-emerald-300/70">
              <MapPin size={9} className="shrink-0" />
              <span className="shrink-0">{state.gatewayCountry || 'Страна не определена'}</span>
              <span className="text-slate-700">·</span>
              <span className="truncate" title={state.gatewayName}>{state.gatewayName}</span>
            </div>
          )}
        </div>
        <div className={`flex shrink-0 items-center gap-1 tabular-nums rounded-lg px-2 py-1 font-mono text-[10px] ${state.pingMs !== null ? 'bg-white/5 text-slate-300' : 'text-slate-600'}`} title="HTTP URL-test через шлюз / TCP-пинг до сервера">
          <Wifi size={11} />
          {connected
            ? `${state.pingMs ?? (state.pingChecking ? '…' : 'Нет ответа')}/${state.pingTcpMs ?? '—'} мс`
            : '—'}
        </div>
      </div>
    </section>
  )
}
