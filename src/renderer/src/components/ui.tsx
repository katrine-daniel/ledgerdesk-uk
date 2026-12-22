import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Info, Lightbulb, X } from 'lucide-react'
import { GLOSSARY, type HelpTopic } from '../lib/glossary'
import { useBeginner } from '../state/app-state'

/** Hover tooltip for buttons, icons and terms. */
export function Tip({ text, children, side = 'bottom' }: { text: string; children: ReactNode; side?: 'bottom' | 'right' | 'top' }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const ref = useRef<HTMLSpanElement>(null)
  const timer = useRef<number>(0)
  const show = () => {
    timer.current = window.setTimeout(() => {
      const r = ref.current?.getBoundingClientRect()
      if (!r) return
      if (side === 'right') setPos({ x: r.right + 8, y: r.top + r.height / 2 - 10 })
      else if (side === 'top') setPos({ x: r.left, y: r.top - 30 })
      else setPos({ x: r.left, y: r.bottom + 6 })
    }, 350)
  }
  const hide = () => {
    clearTimeout(timer.current)
    setPos(null)
  }
  return (
    <span ref={ref} onMouseEnter={show} onMouseLeave={hide} onMouseDown={hide} className="inline-flex">
      {children}
      {pos &&
        createPortal(
          <div
            role="tooltip"
            className="pointer-events-none fixed z-[100] max-w-xs rounded-sm bg-navy-950 px-2 py-1 text-[12px] leading-snug text-white shadow-lg"
            style={{ left: Math.min(pos.x, window.innerWidth - 330), top: pos.y }}
          >
            {text}
          </div>,
          document.body
        )}
    </span>
  )
}

/** Small (i) icon that opens a structured explanation: what, why, when, example, what happens next. */
export function InfoTip({ topic }: { topic: keyof typeof GLOSSARY | HelpTopic }) {
  const t = typeof topic === 'string' ? GLOSSARY[topic] : topic
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])
  if (!t) return null
  return (
    <span ref={ref} className="relative inline-flex align-middle">
      <button
        type="button"
        aria-label={`What is ${t.term}?`}
        title={t.what}
        className="ml-1 inline-flex text-slate-400 hover:text-accent-600"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          setPos({ x: Math.min(r.left, window.innerWidth - 340), y: r.bottom + 4 })
          setOpen((o) => !o)
        }}
      >
        <Info size={13} />
      </button>
      {open &&
        createPortal(
          <div
            className="fixed z-[90] w-80 border border-slate-300 bg-white p-3 text-[12.5px] leading-relaxed text-slate-700 shadow-xl"
            style={{ left: pos.x, top: pos.y }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="mb-1 flex items-center justify-between font-semibold text-navy-900">
              {t.term}
              <button className="text-slate-400 hover:text-slate-700" onClick={() => setOpen(false)} aria-label="Close">
                <X size={13} />
              </button>
            </div>
            <p>{t.what}</p>
            {t.why && <p className="mt-1.5"><b>Why: </b>{t.why}</p>}
            {t.when && <p className="mt-1.5"><b>When: </b>{t.when}</p>}
            {t.example && <p className="mt-1.5"><b>Example: </b>{t.example}</p>}
            {t.after && <p className="mt-1.5"><b>What happens next: </b>{t.after}</p>}
          </div>,
          document.body
        )}
    </span>
  )
}

/** Guidance shown only in Beginner Mode. */
export function BeginnerNote({ title, children }: { title?: string; children: ReactNode }) {
  if (!useBeginner()) return null
  return (
    <div className="flex gap-2 border border-accent-100 border-l-4 border-l-accent-500 bg-accent-50 px-3 py-2 text-[12.5px] leading-relaxed text-slate-700">
      <Lightbulb size={15} className="mt-0.5 shrink-0 text-accent-600" />
      <div>
        {title && <div className="font-semibold text-navy-900">{title}</div>}
        {children}
      </div>
    </div>
  )
}

export function Field({
  label,
  info,
  error,
  hint,
  required,
  children,
  className = ''
}: {
  label: string
  info?: keyof typeof GLOSSARY
  error?: string
  hint?: string
  required?: boolean
  children: ReactNode
  className?: string
}) {
  const beginner = useBeginner()
  return (
    <label className={`block ${className}`}>
      <span className="mb-0.5 flex items-center text-[12px] font-medium text-slate-600">
        {label}
        {required && <span className="ml-0.5 text-red-600">*</span>}
        {info && <InfoTip topic={info} />}
      </span>
      {children}
      {error ? (
        <span className="mt-0.5 block text-[11.5px] text-red-700">{error}</span>
      ) : (
        hint && beginner && <span className="mt-0.5 block text-[11.5px] text-slate-500">{hint}</span>
      )}
    </label>
  )
}

export function Modal({ title, onClose, children, footer, width = 520 }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-navy-950/40" onMouseDown={onClose}>
      <div role="dialog" aria-label={title} className="max-h-[90vh] overflow-auto border border-slate-400 bg-white shadow-2xl" style={{ width }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex h-9 items-center justify-between bg-navy-800 px-3 text-[13px] font-semibold text-white">
          {title}
          <button onClick={onClose} aria-label="Close" className="text-slate-300 hover:text-white">
            <X size={15} />
          </button>
        </div>
        <div className="p-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">{footer}</div>}
      </div>
    </div>,
    document.body
  )
}

export function Confirm({
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel
}: {
  title: string
  message: ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} autoFocus>
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="text-[13px] leading-relaxed">{message}</div>
    </Modal>
  )
}

export function Badge({ tone, children }: { tone: 'green' | 'slate' | 'amber' | 'purple' | 'red'; children: ReactNode }) {
  const tones = {
    green: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    slate: 'bg-slate-100 text-slate-700 border-slate-300',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    purple: 'bg-accent-50 text-accent-700 border-accent-100',
    red: 'bg-red-50 text-red-800 border-red-200'
  }
  return <span className={`inline-flex items-center rounded-sm border px-1.5 text-[11px] leading-[18px] font-semibold ${tones[tone]}`}>{children}</span>
}

export function PageHeader({ title, info, actions, subtitle }: { title: string; info?: keyof typeof GLOSSARY; actions?: ReactNode; subtitle?: ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-slate-300 bg-white px-4 py-2">
      <div>
        <h1 className="flex items-center text-[15px] font-semibold text-navy-900">
          {title}
          {info && <InfoTip topic={info} />}
        </h1>
        {subtitle && <div className="text-[12px] text-slate-500">{subtitle}</div>}
      </div>
      <div className="flex items-center gap-1.5">{actions}</div>
    </div>
  )
}
