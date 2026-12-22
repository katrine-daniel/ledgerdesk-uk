import { useEffect, useState } from 'react'
import type { AuditEntry, FinancialYearView } from '@shared/ipc-contract'
import { formatUkDate, todayIso } from '@shared/dates'
import { api } from '../lib/api'
import { useBooks, money } from '../books/ui'
import { accountBalance, profitAndLoss } from '../books/reports'
import { contactBalance, itemOutstanding, ITEM_INFO } from '../books/engine'
import { BeginnerNote, InfoTip, PageHeader } from '../components/ui'
import { useApp } from '../state/app-state'

export function DashboardPage() {
  const { company, openTab, run } = useApp()
  const { data } = useBooks()
  const [years, setYears] = useState<FinancialYearView[]>([])
  const [audit, setAudit] = useState<AuditEntry[]>([])

  useEffect(() => {
    if (!company) return
    void run(async () => {
      setYears(await api('company:financialYears', { companyId: company.id }))
      setAudit(await api('audit:list', { companyId: company.id, limit: 8 }))
    })
    // Refresh whenever the books change so Recent activity shows new postings.
  }, [company, run, data])

  if (!company) return <NoCompany />
  const today = todayIso()
  const currentYear = years.find((y) => y.startDate <= today && y.endDate >= today) ?? years[years.length - 1]
  const currentPeriod = currentYear?.periods.find((p) => p.startDate <= today && p.endDate >= today)
  const locked = currentYear?.periods.filter((p) => p.status === 'LOCKED').length ?? 0
  const missingYear = years.length > 0 && years[years.length - 1].endDate < today

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Dashboard" subtitle={`${company.name}${company.isTraining ? ' · Training company (fictional data)' : ''}`} />
      <div className="flex-1 space-y-3 overflow-auto p-4">
        <BeginnerNote title="Welcome to LedgerDesk UK">
          This is the home screen for the open company. Start with Customers and Suppliers, then raise invoices in Sales &amp; Invoicing, enter bills in
          Purchases and record money in Bank. Every figure below is calculated from the transactions posted in this company: the ones you enter, plus the fictional sample transactions if you loaded them from Settings → Practice data. Practice Mode
          (under Tools) gives you a list of tasks to work through.
        </BeginnerNote>

        {company.isTraining && data && data.txns.length === 0 && (
          <div className="flex items-center gap-3 border border-accent-100 bg-accent-50 px-3 py-2 text-[12.5px]">
            <span className="flex-1">The training company's books are empty. Start entering your own transactions, or load a realistic set of fictional sample customers, suppliers, products and transactions.</span>
            <button className="btn" onClick={() => openTab('settings', 'Settings')}>Load sample data…</button>
          </div>
        )}

        {missingYear && (
          <div className="border border-amber-300 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
            Today ({formatUkDate(today)}) is after the last financial year. <button className="underline" onClick={() => openTab('periods', 'Financial Years & Periods')}>Add the next financial year</button>.
          </div>
        )}

        <div className="grid grid-cols-4 gap-3">
          <Kpi label="Financial year" info="financialYear" value={currentYear?.label ?? '—'} sub={currentYear ? `${formatUkDate(currentYear.startDate)} – ${formatUkDate(currentYear.endDate)}` : ''} />
          <Kpi label="Current period" info="accountingPeriod" value={currentPeriod ? `P${currentPeriod.periodNumber} · ${currentPeriod.name}` : 'Outside year'} sub={currentPeriod ? (currentPeriod.status === 'LOCKED' ? 'Locked' : 'Open for posting') : ''} />
          <Kpi label="Locked periods" info="periodLock" value={`${locked} of ${currentYear?.periods.length ?? 0}`} sub="in the current year" />
          <Kpi label="VAT" info="vatScheme" value={company.vatRegistered ? company.vatScheme.replace('_', ' ') : 'Not registered'} sub={company.vatRegistered ? `${company.vatNumber} · ${company.vatReturnFrequency.toLowerCase()}` : ''} />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <section className="panel col-span-2">
            <div className="panel-title">Recent activity <InfoTip topic="auditTrail" /></div>
            <table className="w-full text-[12.5px]">
              <tbody>
                {audit.map((a) => (
                  <tr key={a.id} className="border-b border-slate-100">
                    <td className="w-36 px-3 py-1 text-slate-500 num">{new Date(a.createdAt).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td className="px-2 py-1">{a.summary}</td>
                    <td className="w-48 px-2 py-1 text-slate-500">{a.userName}</td>
                  </tr>
                ))}
                {!audit.length && <tr><td className="px-3 py-3 text-slate-500">No activity yet.</td></tr>}
              </tbody>
            </table>
            <div className="border-t border-slate-200 px-3 py-1.5"><button className="text-[12px] text-accent-700 hover:underline" onClick={() => openTab('audit', 'Audit Trail')}>View full audit trail</button></div>
          </section>

          <Summary yearStart={currentYear?.startDate} />
        </div>
      </div>
    </div>
  )
}

function Summary({ yearStart }: { yearStart?: string }) {
  const { data } = useBooks()
  const { openTab } = useApp()
  if (!data) return null
  const today = todayIso()
  const banks = data.accounts.filter((a) => a.group === 'BANK').reduce((s, a) => s + accountBalance(data, a.code), 0)
  const debtors = data.contacts.filter((c) => c.kind === 'CUSTOMER').reduce((s, c) => s + contactBalance(data, c.id), 0)
  const creditors = data.contacts.filter((c) => c.kind === 'SUPPLIER').reduce((s, c) => s + contactBalance(data, c.id), 0)
  const overdue = data.items.filter((i) => (i.kind === 'SI' || i.kind === 'SF') && i.dueDate < today).reduce((s, i) => s + itemOutstanding(data, i), 0)
  const vat = -['2100', '2110', '2120'].reduce((s, c) => s + accountBalance(data, c), 0)
  const profit = yearStart ? profitAndLoss(data, yearStart, today).netProfit : 0
  const recent = [...data.items].filter((i) => !i.voided).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
  const row = (label: string, value: string, page: Parameters<typeof openTab>[0], title: string, tone = '') => (
    <li className="flex items-center justify-between border-b border-slate-100 px-3 py-1.5">
      <button className="text-left text-accent-700 hover:underline" onClick={() => openTab(page, title)}>{label}</button>
      <span className={`num font-semibold ${tone}`}>{value}</span>
    </li>
  )
  return (
    <section className="panel">
      <div className="panel-title">Key figures</div>
      <ul className="text-[12.5px]">
        {row('Money in the bank', money(banks), 'bank', 'Bank', banks < 0 ? 'text-red-700' : '')}
        {row('Customers owe', money(debtors), 'customers', 'Customers')}
        {row('Overdue from customers', money(overdue), 'customers', 'Customers', overdue > 0 ? 'text-red-700' : '')}
        {row('Owed to suppliers', money(creditors), 'suppliers', 'Suppliers')}
        {row(vat >= 0 ? 'VAT owed to HMRC' : 'VAT to reclaim', money(Math.abs(vat)), 'vat', 'VAT')}
        {row('Profit this financial year', money(profit), 'reports', 'Reports', profit < 0 ? 'text-red-700' : 'text-emerald-700')}
      </ul>
      <div className="panel-title border-t">Latest documents</div>
      <ul className="text-[12.5px]">
        {recent.map((i) => (
          <li key={i.id} className="flex justify-between border-b border-slate-100 px-3 py-1">
            <span>{ITEM_INFO[i.kind].label} {i.number}</span>
            <span className="num">{money(i.gross)}</span>
          </li>
        ))}
        {!recent.length && <li className="px-3 py-2 text-slate-500">No invoices, bills or payments yet.</li>}
      </ul>
    </section>
  )
}

function Kpi({ label, value, sub, info }: { label: string; value: string; sub?: string; info?: Parameters<typeof InfoTip>[0]['topic'] }) {
  return (
    <div className="panel px-3 py-2">
      <div className="flex items-center text-[11.5px] font-semibold tracking-wide text-slate-500 uppercase">{label}{info && <InfoTip topic={info} />}</div>
      <div className="mt-0.5 truncate text-[16px] font-semibold text-navy-900">{value}</div>
      <div className="truncate text-[11.5px] text-slate-500">{sub}</div>
    </div>
  )
}

export function NoCompany() {
  const { openTab } = useApp()
  return (
    <div className="p-6 text-[13px]">
      No company is open. <button className="text-accent-700 underline" onClick={() => openTab('companies', 'Manage Companies')}>Open or create a company</button>.
    </div>
  )
}
