import { useCallback, useEffect, useState } from 'react'
import { Archive, FolderOpen, Plus, RotateCcw } from 'lucide-react'
import type { CompanySummary } from '@shared/ipc-contract'
import { api } from '../lib/api'
import { DataTable } from '../components/DataTable'
import { BeginnerNote, Badge, Confirm, PageHeader, Tip } from '../components/ui'
import { useApp, useCan } from '../state/app-state'

export function CompaniesPage({ onNewCompany }: { onNewCompany: () => void }) {
  const { company, refresh, run, companies: activeList } = useApp()
  const canManage = useCan('manage')
  const [showArchived, setShowArchived] = useState(false)
  const [rows, setRows] = useState<CompanySummary[]>([])
  const [selected, setSelected] = useState<CompanySummary | null>(null)
  const [archiveTarget, setArchiveTarget] = useState<CompanySummary | null>(null)

  const load = useCallback(async () => {
    const r = await run(() => api('company:list', { includeArchived: showArchived }))
    if (r) setRows(r)
  }, [run, showArchived])

  useEffect(() => {
    void load()
  }, [load, activeList])

  const open = async (c: CompanySummary) => {
    if (c.archived) return
    if (await run(() => api('company:switch', { id: c.id }), `Opened ${c.name}`)) await refresh()
  }
  const setArchived = async (c: CompanySummary, archived: boolean) => {
    setArchiveTarget(null)
    if (await run(() => api('company:archive', { id: c.id, archived }), archived ? `${c.name} archived` : `${c.name} restored`)) {
      await refresh()
      await load()
    }
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Manage Companies"
        info="company"
        actions={
          <>
            <label className="mr-2 flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
            <Tip text="Open the selected company and make it the active company."><button className="btn" disabled={!selected || selected.archived} onClick={() => selected && open(selected)}><FolderOpen size={13} /> Open</button></Tip>
            <Tip text={canManage ? 'Archive hides a company without deleting any of its data.' : 'Only Administrators and Accountants can archive companies.'}>
              <button className="btn" disabled={!selected || !canManage || selected.archived || selected.id === company?.id} onClick={() => selected && setArchiveTarget(selected)}><Archive size={13} /> Archive</button>
            </Tip>
            <button className="btn" disabled={!selected || !canManage || !selected.archived} onClick={() => selected && setArchived(selected, false)}><RotateCcw size={13} /> Restore</button>
            <Tip text={canManage ? 'Set up a new company step by step.' : 'Only Administrators and Accountants can create companies.'}>
              <button className="btn btn-primary" disabled={!canManage} onClick={onNewCompany}><Plus size={13} /> New company</button>
            </Tip>
          </>
        }
      />
      <div className="p-3 pb-0">
        <BeginnerNote>Double-click a company to open it. The company you open becomes the active company shown in the top bar. Archived companies keep all their data and can be restored at any time.</BeginnerNote>
      </div>
      <div className="m-3 flex-1 overflow-hidden border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(c) => c.id}
          onSelect={setSelected}
          onOpen={open}
          columns={[
            { key: 'name', header: 'Company name', width: 280, value: (c) => c.name, render: (c) => <span className={c.id === company?.id ? 'font-semibold' : ''}>{c.name}</span> },
            { key: 'trading', header: 'Trading name', width: 200, value: (c) => c.tradingName },
            { key: 'pc', header: 'Postcode', width: 90, value: (c) => c.postcode },
            { key: 'vat', header: 'VAT', width: 90, value: (c) => c.vatRegistered, render: (c) => (c.vatRegistered ? 'Registered' : 'No') },
            { key: 'fy', header: 'Current year', width: 110, value: (c) => c.currentFinancialYear },
            {
              key: 'status', header: 'Status', width: 170, value: (c) => (c.archived ? 'Archived' : 'Active'),
              render: (c) => (
                <span className="flex gap-1">
                  {c.id === company?.id && <Badge tone="green">Open</Badge>}
                  {c.isTraining && <Badge tone="purple">Training</Badge>}
                  {c.archived && <Badge tone="slate">Archived</Badge>}
                </span>
              )
            }
          ]}
          actions={[
            { label: 'Open company', onSelect: open, disabled: (c) => c.archived },
            { label: 'Archive company', onSelect: (c) => setArchiveTarget(c), disabled: (c) => !canManage || c.archived || c.id === company?.id },
            { label: 'Restore company', onSelect: (c) => setArchived(c, false), disabled: (c) => !canManage || !c.archived }
          ]}
        />
      </div>
      {archiveTarget && (
        <Confirm
          title="Archive company"
          confirmLabel="Archive"
          message={<>Archive <b>{archiveTarget.name}</b>? It will be hidden from the company list. No data is deleted and you can restore it later.</>}
          onConfirm={() => setArchived(archiveTarget, true)}
          onCancel={() => setArchiveTarget(null)}
        />
      )}
    </div>
  )
}
