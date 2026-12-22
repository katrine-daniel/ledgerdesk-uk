import { useCallback, useEffect, useState } from 'react'
import { Lock, LockOpen, Plus } from 'lucide-react'
import type { FinancialYearView, PeriodView } from '@shared/ipc-contract'
import { formatUkDate, todayIso } from '@shared/dates'
import { api } from '../lib/api'
import { DataTable } from '../components/DataTable'
import { BeginnerNote, Badge, Confirm, PageHeader, Tip } from '../components/ui'
import { useApp, useCan } from '../state/app-state'
import { NoCompany } from './DashboardPage'

export function PeriodsPage() {
  const { company, run } = useApp()
  const canManage = useCan('manage')
  const [years, setYears] = useState<FinancialYearView[]>([])
  const [yearId, setYearId] = useState<string | null>(null)
  const [pending, setPending] = useState<{ period: PeriodView; lock: boolean } | null>(null)
  const [confirmYear, setConfirmYear] = useState(false)

  const load = useCallback(async () => {
    if (!company) return
    const ys = await run(() => api('company:financialYears', { companyId: company.id }))
    if (!ys) return
    setYears(ys)
    const today = todayIso()
    setYearId((cur) => (cur && ys.some((y) => y.id === cur) ? cur : (ys.find((y) => y.startDate <= today && y.endDate >= today) ?? ys[ys.length - 1])?.id ?? null))
  }, [company, run])

  useEffect(() => {
    void load()
  }, [load])

  if (!company) return <NoCompany />
  const year = years.find((y) => y.id === yearId)

  const applyLock = async () => {
    if (!pending) return
    const { period, lock } = pending
    setPending(null)
    if (await run(() => api('company:setPeriodLock', { periodId: period.id, locked: lock }), `${period.name} ${lock ? 'locked' : 'unlocked'}`)) await load()
  }

  const addYear = async () => {
    setConfirmYear(false)
    const ys = await run(() => api('company:addFinancialYear', { companyId: company.id }), 'Financial year added')
    if (ys) {
      setYears(ys)
      setYearId(ys[ys.length - 1].id)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Financial Years & Accounting Periods"
        info="accountingPeriod"
        subtitle={company.name}
        actions={
          <>
            <select className="input w-48" value={yearId ?? ''} onChange={(e) => setYearId(e.target.value)} aria-label="Financial year">
              {years.map((y) => <option key={y.id} value={y.id}>{y.label} ({formatUkDate(y.startDate)} – {formatUkDate(y.endDate)})</option>)}
            </select>
            <Tip text={canManage ? 'Create the next 12-month financial year and its periods.' : 'Only Administrators and Accountants can add financial years.'}>
              <button className="btn" disabled={!canManage} onClick={() => setConfirmYear(true)}><Plus size={13} /> Add next year</button>
            </Tip>
          </>
        }
      />
      <div className="p-3 pb-0">
        <BeginnerNote title="Month-end and period locking">
          Each financial year is split into 12 monthly periods. After you finish a month's checks (bank reconciliation, VAT, reviewing journals), lock
          the period so nothing can be posted into it by mistake. Periods are locked in date order and unlocked from the latest backwards. Right-click a
          period or use the buttons on each row.
        </BeginnerNote>
      </div>
      <div className="m-3 flex-1 overflow-hidden border border-slate-300 bg-white">
        <DataTable
          rows={year?.periods ?? []}
          rowKey={(p) => p.id}
          columns={[
            { key: 'n', header: 'Period', width: 70, align: 'center', value: (p) => p.periodNumber },
            { key: 'name', header: 'Name', width: 120, value: (p) => p.name },
            { key: 's', header: 'Start', width: 100, value: (p) => p.startDate, render: (p) => formatUkDate(p.startDate) },
            { key: 'e', header: 'End', width: 100, value: (p) => p.endDate, render: (p) => formatUkDate(p.endDate) },
            { key: 'st', header: 'Status', width: 100, value: (p) => p.status, render: (p) => (p.status === 'LOCKED' ? <Badge tone="amber">Locked</Badge> : <Badge tone="green">Open</Badge>) },
            { key: 'by', header: 'Locked by', width: 210, value: (p) => p.lockedBy, render: (p) => p.lockedBy ? `${p.lockedBy} · ${new Date(p.lockedAt!).toLocaleDateString('en-GB')}` : '' },
            {
              key: 'act', header: 'Action', width: 110, value: () => null,
              render: (p) => (
                <button className="btn h-5 px-1.5 text-[11.5px]" disabled={!canManage} onClick={() => setPending({ period: p, lock: p.status === 'OPEN' })}>
                  {p.status === 'OPEN' ? <><Lock size={11} /> Lock</> : <><LockOpen size={11} /> Unlock</>}
                </button>
              )
            }
          ]}
          actions={[
            { label: 'Lock period', disabled: (p) => !canManage || p.status === 'LOCKED', onSelect: (p) => setPending({ period: p, lock: true }) },
            { label: 'Unlock period', disabled: (p) => !canManage || p.status === 'OPEN', onSelect: (p) => setPending({ period: p, lock: false }) }
          ]}
        />
      </div>
      {pending && (
        <Confirm
          title={pending.lock ? 'Lock accounting period' : 'Unlock accounting period'}
          confirmLabel={pending.lock ? 'Lock period' : 'Unlock period'}
          danger={!pending.lock}
          message={
            pending.lock ? (
              <>Lock <b>{pending.period.name}</b> ({formatUkDate(pending.period.startDate)} – {formatUkDate(pending.period.endDate)})? No transactions can then be posted with a date in this period. The change is recorded in the audit trail.</>
            ) : (
              <>Unlock <b>{pending.period.name}</b>? Transactions could then be posted into a month that may already have been reported or included in a VAT return. The change is recorded in the audit trail.</>
            )
          }
          onConfirm={applyLock}
          onCancel={() => setPending(null)}
        />
      )}
      {confirmYear && (
        <Confirm title="Add financial year" confirmLabel="Add year" message="Create the next financial year with 12 monthly accounting periods?" onConfirm={addYear} onCancel={() => setConfirmYear(false)} />
      )}
    </div>
  )
}
