import { useEffect, useState } from 'react'
import type { FinancialYearView } from '@shared/ipc-contract'
import type { Pence } from '@shared/money'
import { BeginnerNote, Badge, Confirm, Field, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { api } from '../../lib/api'
import { addDays, monthEnd, postAdjustment, runYearEnd, setBudget } from '../../books/engine'
import { profitAndLoss } from '../../books/reports'
import type { BooksData } from '../../books/types'
import { StockJournalNote, StockJournalPanel } from './StockJournalPanel'
import { AccountSelect, DateInput, MoneyInput, NoCompany, ReportTable, SubTabs, money, today, ukDate, useBooks } from '../../books/ui'

type Tab = 'adjust' | 'stock' | 'budgets' | 'yearend'

export function AccountantPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('adjust')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Accountant Tools" subtitle="Accruals, prepayments, budgets and year end" />
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'adjust', label: 'Accruals & prepayments' }, { id: 'stock', label: 'Stock journal' }, { id: 'budgets', label: 'Budgets' }, { id: 'yearend', label: 'Year end' }]} />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'adjust' && <Adjustments data={data} />}
        {tab === 'stock' && (
          <div className="space-y-3 p-3">
            <StockJournalNote />
            <StockJournalPanel data={data} defaultDate={lastMonthEnd()} />
          </div>
        )}
        {tab === 'budgets' && <Budgets data={data} />}
        {tab === 'yearend' && <YearEnd data={data} />}
      </div>
    </div>
  )
}

/** The last day of the previous month (or of this month on its last day). */
function lastMonthEnd(): string {
  const t = today()
  const end = monthEnd(t.slice(0, 7))
  return t === end ? end : addDays(`${t.slice(0, 7)}-01`, -1)
}

function Adjustments({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [kind, setKind] = useState<'ACCRUAL' | 'PREPAYMENT'>('ACCRUAL')
  const [date, setDate] = useState(today())
  const [reverseOn, setReverseOn] = useState(addDays(today(), 1))
  const [account, setAccount] = useState('6110')
  const [amount, setAmount] = useState<Pence | null>(null)
  const [description, setDescription] = useState('')
  const recent = data.txns.filter((t) => (t.type === 'ACCRUAL' || t.type === 'PREPAYMENT') && !t.reversesId).sort((a, b) => b.number - a.number)
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Accruals and prepayments">
        An <b>accrual</b> records a cost that belongs to this period but has not been billed yet (e.g. December electricity billed in January). A <b>prepayment</b> moves out a cost paid in advance that belongs to a later period (e.g. a yearly insurance premium). Both are reversed automatically on the date you choose, usually the first day of the next period, so nothing is counted twice.
      </BeginnerNote>
      <div className="panel grid max-w-4xl grid-cols-3 gap-3 p-3">
        <Field label="Type">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="ACCRUAL">Accrual (cost not yet billed)</option>
            <option value="PREPAYMENT">Prepayment (cost paid in advance)</option>
          </select>
        </Field>
        <Field label="Date (period end)"><DateInput value={date} onChange={(d) => { setDate(d); setReverseOn(addDays(d, 1)) }} /></Field>
        <Field label="Reverse on"><DateInput value={reverseOn} onChange={setReverseOn} /></Field>
        <Field label="Expense account"><AccountSelect data={data} value={account} onChange={setAccount} filter={(a) => a.type === 'EXPENSE'} /></Field>
        <Field label="Amount"><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Description"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. December electricity" /></Field>
      </div>
      <button className="btn btn-primary" disabled={!canWrite || !amount} onClick={async () => { if (ctx && (await run(() => postAdjustment(ctx, { kind, date, reverseOn, accountCode: account, amount: amount ?? 0, description }).then(() => true), `${kind === 'ACCRUAL' ? 'Accrual' : 'Prepayment'} posted with its reversal`))) { setAmount(null); setDescription('') } }}>
        Post {kind === 'ACCRUAL' ? 'accrual' : 'prepayment'}
      </button>
      <div className="panel">
        <div className="panel-title">Posted adjustments</div>
        <ReportTable head={['Date', 'No.', 'Type', 'Description', 'Amount', 'Reversed by']} align={['l', 'r', 'l', 'l', 'r', 'l']} rows={recent.map((t) => [ukDate(t.date), t.number, t.type === 'ACCRUAL' ? 'Accrual' : 'Prepayment', t.description, money(t.lines[0].debit || t.lines[0].credit), (() => { const r = data.txns.find((x) => x.id === t.reversedById); return r ? `${r.number} on ${ukDate(r.date)}` : '' })()])} />
      </div>
    </div>
  )
}

function Budgets({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canManage = useCan('manage')
  const startMonth = company?.financialYearStartMonth ?? 4
  const [y, m] = today().split('-').map(Number)
  const fyStart = m >= startMonth ? y : y - 1
  const [year, setYear] = useState(fyStart)
  const months = Array.from({ length: 12 }, (_, i) => {
    const mm = ((startMonth - 1 + i) % 12) + 1
    const yy = year + Math.floor((startMonth - 1 + i) / 12)
    return `${yy}-${String(mm).padStart(2, '0')}`
  })
  const [account, setAccount] = useState('4000')
  const [monthly, setMonthly] = useState<Pence | null>(null)
  const plAccounts = data.accounts.filter((a) => (a.type === 'INCOME' || a.type === 'EXPENSE') && (data.budgets[a.code] && months.some((mm) => data.budgets[a.code]?.[mm])))
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote>
        Set a budget for income and expense accounts month by month, then compare it with what really happened in Reports → Budget vs Actual. Enter a monthly amount to fill all twelve months, or change single months in the table.
      </BeginnerNote>
      <div className="panel flex flex-wrap items-end gap-3 p-3">
        <Field label="Financial year starting"><input type="number" className="input w-28" value={year} onChange={(e) => setYear(Number(e.target.value))} /></Field>
        <Field label="Account" className="w-80"><AccountSelect data={data} value={account} onChange={setAccount} filter={(a) => a.type === 'INCOME' || a.type === 'EXPENSE'} /></Field>
        <Field label="Same amount each month"><MoneyInput value={monthly} onChange={setMonthly} /></Field>
        <button className="btn btn-primary" disabled={!canManage || !account || monthly === null} onClick={async () => { if (!ctx) return; for (const mm of months) { if ((await run(() => setBudget(ctx, account, mm, monthly ?? 0).then(() => true))) !== true) return } }}>Set 12 months</button>
      </div>
      <div className="panel overflow-auto">
        <ReportTable
          head={['Account', ...months.map((mm) => mm.slice(2)), 'Year']}
          align={['l', ...months.map(() => 'r' as const), 'r']}
          rows={plAccounts.map((a) => [
            `${a.code} ${a.name}`,
            ...months.map((mm) => <BudgetCell key={mm} value={data.budgets[a.code]?.[mm] ?? 0} disabled={!canManage} onSave={(v) => ctx && run(() => setBudget(ctx, a.code, mm, v))} />),
            money(months.reduce((s, mm) => s + (data.budgets[a.code]?.[mm] ?? 0), 0))
          ])}
        />
      </div>
    </div>
  )
}

function BudgetCell({ value, onSave, disabled }: { value: Pence; onSave: (v: Pence) => void; disabled: boolean }) {
  const [v, setV] = useState<Pence | null>(value || null)
  useEffect(() => setV(value || null), [value])
  return (
    <div className="w-24" onBlur={() => (v ?? 0) !== value && onSave(v ?? 0)}>
      <MoneyInput value={v} onChange={setV} disabled={disabled} placeholder="" />
    </div>
  )
}

function YearEnd({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canManage = useCan('manage')
  const [years, setYears] = useState<FinancialYearView[]>([])
  const [target, setTarget] = useState<FinancialYearView | null>(null)
  const load = async () => {
    if (company) setYears(await api('company:financialYears', { companyId: company.id }))
  }
  useEffect(() => {
    void load()
  }, [company?.id, data.txns.length])
  const closed = (y: FinancialYearView) => data.txns.some((t) => t.type === 'YEAR_END' && t.date === y.endDate && !t.reversedById)
  const nextToClose = years.filter((y) => !closed(y)).sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Year end">
        At the end of a financial year, after all adjustments (accruals, prepayments, depreciation and the closing stock journal) are posted, close the year. LedgerDesk posts a journal on the last day that moves the year's profit or loss to 3100 Retained earnings, so income and expense accounts start the new year at zero, then locks all the year's periods. The Profit and Loss report for the closed year still shows its figures.
      </BeginnerNote>
      <div className="panel">
        <ReportTable
          head={['Financial year', 'Dates', 'Profit / (loss)', 'Locked periods', 'Status', '']}
          align={['l', 'l', 'r', 'r', 'l', 'l']}
          rows={years.map((y) => [
            y.label,
            `${ukDate(y.startDate)} – ${ukDate(y.endDate)}`,
            money(profitAndLoss(data, y.startDate, y.endDate).netProfit),
            `${y.periods.filter((p) => p.status === 'LOCKED').length} of ${y.periods.length}`,
            closed(y) ? <Badge key="s" tone="slate">Closed</Badge> : <Badge key="s" tone="green">Open</Badge>,
            closed(y) ? '' : <button key="b" className="btn" disabled={!canManage} onClick={() => setTarget(y)}>Run year end</button>
          ])}
        />
      </div>
      {nextToClose && data.products.some((p) => p.type === 'STOCK') && (
        <div className="panel p-3">
          <div className="mb-2 text-[13px] font-semibold">Before closing {nextToClose.label}: post closing stock at {ukDate(nextToClose.endDate)}</div>
          <StockJournalPanel data={data} defaultDate={nextToClose.endDate} showHistory={false} />
        </div>
      )}
      {target && ctx && (
        <Confirm
          title={`Close ${target.label}`}
          confirmLabel="Close the year"
          message={<>Close {target.label}? The result of <b>{money(profitAndLoss(data, target.startDate, target.endDate).netProfit)}</b> will be moved to retained earnings on {ukDate(target.endDate)} and every period of the year will be locked. If the next financial year does not exist yet it is created.</>}
          onCancel={() => setTarget(null)}
          onConfirm={async () => {
            const y = target
            setTarget(null)
            if (await run(() => runYearEnd(ctx, y.id).then(() => true), `${y.label} closed`)) await load()
          }}
        />
      )}
    </div>
  )
}
