import { useEffect, useState } from 'react'
import type { AuditEntry, FinancialYearView } from '@shared/ipc-contract'
import { formatUkDate, todayIso } from '@shared/dates'
import { api } from '../lib/api'
import { MODULES } from '../lib/modules'
import { BeginnerNote, Badge, InfoTip, PageHeader } from '../components/ui'
import { useApp } from '../state/app-state'

export function DashboardPage() {
  const { company, openTab, run } = useApp()
  const [years, setYears] = useState<FinancialYearView[]>([])
  const [audit, setAudit] = useState<AuditEntry[]>([])

  useEffect(() => {
    if (!company) return
    void run(async () => {
      setYears(await api('company:financialYears', { companyId: company.id }))
      setAudit(await api('audit:list', { companyId: company.id, limit: 8 }))
    })
  }, [company, run])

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
          This is the home screen for the open company. In this first release (v0.1.0) you can set up and manage companies, financial years and
          accounting periods, lock periods and review the audit trail. Bank balances, sales, purchases and VAT figures will appear here once the
          accounting engine and ledgers are added — they will always come from real posted transactions, never sample numbers.
        </BeginnerNote>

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

          <section className="panel">
            <div className="panel-title">Release roadmap</div>
            <ul className="text-[12.5px]">
              {MODULES.filter((m) => m.group !== 'Company' && m.id !== 'settings' && m.id !== 'help').map((m) => (
                <li key={m.id} className="flex items-center gap-2 border-b border-slate-100 px-3 py-1">
                  <m.icon size={13} className="text-slate-500" />
                  <span className="flex-1">{m.label}</span>
                  {m.available ? <Badge tone="green">Ready</Badge> : <Badge tone="slate">{m.release}</Badge>}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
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
