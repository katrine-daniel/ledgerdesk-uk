/** Form controls and helpers shared by the ledger screens. */
import { useEffect, useState, type ReactNode } from 'react'
import { formatPence, parsePounds, type Pence } from '@shared/money'
import { formatUkDate, todayIso } from '@shared/dates'
import { useApp } from '../state/app-state'
import { useBooksData } from './store'
import type { BooksCtx } from './engine'
import type { Account, BooksData, ContactKind } from './types'

export function useBooks(): { data: BooksData | null; ctx: BooksCtx | null } {
  const { company, settings } = useApp()
  const data = useBooksData(company?.id)
  const ctx = company && settings ? { company, user: settings.currentUser } : null
  return { data, ctx }
}

export const money = (p: Pence) => formatPence(p)
export const moneyOrBlank = (p: Pence) => (p ? formatPence(p, { symbol: false }) : '')
export const ukDate = (d: string) => (d ? formatUkDate(d) : '')
export const today = () => todayIso()

export function NoCompany() {
  return <div className="p-6 text-[13px] text-slate-500">Open a company first (Manage Companies).</div>
}

/** Amount box: type pounds and pence ("1,250.50"); the value is kept in pence. */
export function MoneyInput({ value, onChange, placeholder = '0.00', className = '', disabled, allowNegative, autoFocus }: { value: Pence | null; onChange: (p: Pence | null) => void; placeholder?: string; className?: string; disabled?: boolean; allowNegative?: boolean; autoFocus?: boolean }) {
  const [text, setText] = useState(value === null ? '' : formatPence(value, { symbol: false }))
  const [error, setError] = useState(false)
  useEffect(() => {
    setText((t) => {
      try {
        if (t.trim() !== '' && parsePounds(t) === value) return t
      } catch {
        // keep showing what was typed
      }
      return value === null ? '' : formatPence(value, { symbol: false })
    })
  }, [value])
  return (
    <input
      className={`input num text-right ${error ? 'input-error' : ''} ${className}`}
      value={text}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      inputMode="decimal"
      onChange={(e) => {
        const t = e.target.value
        setText(t)
        if (t.trim() === '') {
          setError(false)
          onChange(null)
          return
        }
        try {
          const p = parsePounds(t)
          if (p < 0 && !allowNegative) throw new Error('negative')
          setError(false)
          onChange(p)
        } catch {
          setError(true)
        }
      }}
      onBlur={() => {
        if (!error && value !== null) setText(formatPence(value, { symbol: false }))
      }}
    />
  )
}

export function AccountSelect({ data, value, onChange, filter, className = '', disabled, placeholder = 'Choose account…' }: { data: BooksData; value: string; onChange: (code: string) => void; filter?: (a: Account) => boolean; className?: string; disabled?: boolean; placeholder?: string }) {
  const accounts = data.accounts.filter((a) => (a.active || a.code === value) && (!filter || filter(a)))
  return (
    <select className={`input ${className}`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {accounts.map((a) => (
        <option key={a.code} value={a.code}>
          {a.code} {a.name}
        </option>
      ))}
    </select>
  )
}

export function VatSelect({ data, value, onChange, disabled, className = '' }: { data: BooksData; value: string; onChange: (code: string) => void; disabled?: boolean; className?: string }) {
  const date = todayIso()
  return (
    <select className={`input ${className}`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {data.vatCodes.map((v) => {
        const rate = v.rates.filter((r) => r.from <= date).sort((a, b) => b.from.localeCompare(a.from))[0]
        return (
          <option key={v.code} value={v.code}>
            {v.code} – {v.name}
            {!v.outsideScope && v.code !== 'E' ? ` ${(rate?.basisPoints ?? 0) / 100}%` : ''}
          </option>
        )
      })}
    </select>
  )
}

export function ContactSelect({ data, kind, value, onChange, className = '', disabled }: { data: BooksData; kind: ContactKind; value: string; onChange: (id: string) => void; className?: string; disabled?: boolean }) {
  const list = data.contacts.filter((c) => c.kind === kind && (c.active || c.id === value)).sort((a, b) => a.code.localeCompare(b.code))
  return (
    <select className={`input ${className}`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">{kind === 'CUSTOMER' ? 'Choose customer…' : 'Choose supplier…'}</option>
      {list.map((c) => (
        <option key={c.id} value={c.id}>
          {c.code} – {c.name}
        </option>
      ))}
    </select>
  )
}

export function BankSelect({ data, value, onChange, className = '' }: { data: BooksData; value: string; onChange: (code: string) => void; className?: string }) {
  return <AccountSelect data={data} value={value} onChange={onChange} filter={(a) => a.group === 'BANK'} className={className} placeholder="Choose bank account…" />
}

/** Optional department picker; renders nothing when the company has no active departments. */
export function DepartmentSelect({ data, value, onChange, className = '' }: { data: BooksData; value: string; onChange: (code: string) => void; className?: string }) {
  const list = data.departments.filter((x) => x.active || x.code === value)
  if (!list.length) return null
  return (
    <select className={`input ${className}`} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Department">
      <option value="">—</option>
      {list.map((x) => <option key={x.code} value={x.code}>{x.code} – {x.name}</option>)}
    </select>
  )
}

export function DateInput({ value, onChange, className = '', min, max }: { value: string; onChange: (d: string) => void; className?: string; min?: string; max?: string }) {
  return <input type="date" className={`input ${className}`} value={value} min={min} max={max} onChange={(e) => onChange(e.target.value)} />
}

/** Sub-navigation inside a module page. */
export function SubTabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string }[]; value: T; onChange: (id: T) => void }) {
  return (
    <div className="flex gap-0.5 border-b border-slate-300 bg-slate-50 px-3 pt-1.5" role="tablist" aria-label="Sections">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={t.id === value}
          onClick={() => onChange(t.id)}
          className={`rounded-t-sm border border-b-0 px-3 py-1 text-[12.5px] ${t.id === value ? 'border-slate-300 bg-white font-semibold text-navy-900' : 'border-transparent text-slate-600 hover:bg-slate-100'}`}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** Labelled read-only figure used in summary strips. */
export function Figure({ label, value, tone }: { label: string; value: ReactNode; tone?: 'red' | 'green' }) {
  return (
    <div className="panel px-3 py-2">
      <div className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">{label}</div>
      <div className={`num text-[16px] font-semibold ${tone === 'red' ? 'text-red-700' : tone === 'green' ? 'text-emerald-700' : 'text-navy-900'}`}>{value}</div>
    </div>
  )
}

/** Simple table for statements and reports (not sortable; keeps the order given). */
export function ReportTable({ head, rows, foot, align }: { head: string[]; rows: ReactNode[][]; foot?: ReactNode[]; align?: ('l' | 'r')[] }) {
  const cls = (i: number) => (align?.[i] === 'r' ? 'text-right num' : 'text-left')
  return (
    <table className="w-full border-collapse text-[12.5px]">
      <thead className="sticky top-0 bg-slate-200">
        <tr>
          {head.map((h, i) => (
            <th key={i} className={`border-b border-slate-300 px-2 py-1 font-semibold text-slate-700 ${cls(i)}`}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, ri) => (
          <tr key={ri} className={ri % 2 ? 'bg-slate-50' : 'bg-white'}>
            {r.map((c, i) => (
              <td key={i} className={`border-b border-slate-100 px-2 py-0.5 ${cls(i)}`}>
                {c}
              </td>
            ))}
          </tr>
        ))}
        {!rows.length && (
          <tr>
            <td colSpan={head.length} className="px-3 py-6 text-center text-slate-500">
              Nothing to show yet
            </td>
          </tr>
        )}
      </tbody>
      {foot && (
        <tfoot>
          <tr className="bg-slate-100 font-semibold">
            {foot.map((c, i) => (
              <td key={i} className={`border-t-2 border-slate-400 px-2 py-1 ${cls(i)}`}>
                {c}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  )
}

/** First day of the current financial year and today, for default report ranges. */
export function yearRange(fyStartMonth: number): { from: string; to: string } {
  const t = todayIso()
  const [y, m] = t.split('-').map(Number)
  const startYear = m >= fyStartMonth ? y : y - 1
  return { from: `${startYear}-${String(fyStartMonth).padStart(2, '0')}-01`, to: t }
}
