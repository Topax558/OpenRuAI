import { Minus, Monitor, Moon, Sun, X } from 'lucide-react'
import type { ThemeMode } from '../../../shared/types'
import { IconButton } from './IconButton'

interface TitleBarProps {
  theme: ThemeMode
  onCycleTheme: () => void
}

export function TitleBar({ theme, onCycleTheme }: TitleBarProps) {
  const label = theme === 'dark' ? 'Тёмная тема' : theme === 'light' ? 'Светлая тема' : 'Системная тема'
  return (
    <div className="titlebar flex h-8 shrink-0 items-center justify-between px-3">
      <span className="text-[8px] font-semibold uppercase tracking-[0.2em] text-slate-600">AI split tunnel</span>
      <div className="flex">
        <IconButton label={label} className="h-7 w-7" onClick={onCycleTheme}>
          {theme === 'dark' ? <Moon size={13} /> : theme === 'light' ? <Sun size={13} /> : <Monitor size={13} />}
        </IconButton>
        <IconButton label="Свернуть" className="h-7 w-7" onClick={() => void window.openruai.minimizeWindow()}>
          <Minus size={13} />
        </IconButton>
        <IconButton label="Скрыть в трей" className="h-7 w-7" onClick={() => void window.openruai.hideWindow()}>
          <X size={13} />
        </IconButton>
      </div>
    </div>
  )
}
