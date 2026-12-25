import { Power } from 'lucide-react'
import type { TunnelStatus } from '../../../shared/types'

interface PowerSwitchProps {
  status: TunnelStatus
  disabled: boolean
  onToggle: () => void
}

export function PowerSwitch({ status, disabled, onToggle }: PowerSwitchProps) {
  const connected = status === 'connected'
  const busy = status === 'connecting' || status === 'disconnecting'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={connected}
      aria-label={status === 'connecting' ? 'Отменить подключение' : connected ? 'Отключить туннель' : 'Включить туннель'}
      disabled={disabled || status === 'disconnecting'}
      onClick={onToggle}
      className={`power-track ${connected ? 'is-on' : ''} ${busy ? 'is-busy' : ''}`}
    >
      <span className="power-thumb"><Power size={37} strokeWidth={2.1} /></span>
    </button>
  )
}
