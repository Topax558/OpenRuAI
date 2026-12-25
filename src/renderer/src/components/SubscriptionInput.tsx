import { Clipboard, Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'

interface SubscriptionInputProps {
  id: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  autoFocus?: boolean
  onPaste?: () => void
}

export function SubscriptionInput({ id, value, onChange, disabled, autoFocus, onPaste }: SubscriptionInputProps) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="https://…"
        spellCheck={false}
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={disabled}
        className={`form-input ${onPaste ? 'pr-16' : 'pr-10'} font-mono text-[10px]`}
      />
      <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
        {onPaste && (
          <button type="button" onClick={onPaste} disabled={disabled} aria-label="Вставить из буфера обмена" title="Вставить из буфера обмена" className="input-icon">
            <Clipboard size={14} />
          </button>
        )}
        <button type="button" onClick={() => setVisible((current) => !current)} disabled={disabled} aria-label={visible ? 'Скрыть ключ' : 'Показать ключ'} title={visible ? 'Скрыть ключ' : 'Показать ключ'} className="input-icon">
          {visible ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>
      </div>
    </div>
  )
}
