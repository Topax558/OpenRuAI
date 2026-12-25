import { Minus, X } from 'lucide-react'
import { IconButton } from './IconButton'

export function TitleBar() {
  return (
    <div className="titlebar flex h-8 shrink-0 items-center justify-between px-3">
      <span className="text-[8px] font-semibold uppercase tracking-[0.24em] text-slate-600">AI split tunnel</span>
      <div className="flex">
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
