import { X } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { IconButton } from './IconButton'

interface ModalProps {
  title: string
  subtitle: string
  icon: ReactNode
  children: ReactNode
  onClose?: () => void
  busy?: boolean
}

export function Modal({ title, subtitle, icon, children, onClose, busy }: ModalProps) {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose?.()
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [busy, onClose])

  return (
    <div className="modal-backdrop absolute inset-0 z-40 flex items-center justify-center bg-black/65 p-3 backdrop-blur-md" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose?.()
    }}>
      <section className="modal-panel flex max-h-full w-full flex-col overflow-hidden rounded-[22px] border border-white/10 bg-[#11151f] shadow-2xl shadow-black/60">
        <header className="flex shrink-0 items-center gap-3 border-b border-white/6 px-4 py-3.5">
          <span className="card-icon h-9 w-9 bg-violet-500/12 text-violet-300">{icon}</span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[13px] font-semibold text-slate-100">{title}</h2>
            <p className="mt-0.5 text-[9px] leading-3 text-slate-500">{subtitle}</p>
          </div>
          {onClose && <IconButton label="Закрыть" disabled={busy} onClick={onClose}><X size={15} /></IconButton>}
        </header>
        <div className="scroll-area min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </section>
    </div>
  )
}
