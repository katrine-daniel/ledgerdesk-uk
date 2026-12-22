import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { AuditEntry } from '@shared/ipc-contract'
import { api } from '../lib/api'
import { DataTable } from '../components/DataTable'
import { BeginnerNote, PageHeader } from '../components/ui'
import { useApp } from '../state/app-state'
import { NoCompany } from './DashboardPage'

export function AuditPage() {
  const { company, run } = useApp()
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [filter, setFilter] = useState('')
  const load = async () => {
    if (!company) return
    const r = await run(() => api('audit:list', { companyId: company.id, limit: 500 }))
    if (r) setRows(r)
  }
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company])
  if (!company) return <NoCompany />
  const f = filter.toLowerCase()
  const shown = rows.filter((r) => !f || `${r.summary} ${r.userName} ${r.action} ${r.entityType}`.toLowerCase().includes(f))
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Audit Trail"
        info="auditTrail"
        subtitle={`${company.name} · ${rows.length} entries (latest 500)`}
        actions={
          <>
            <input className="input w-64" placeholder="Filter by text, user or action…" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter audit trail" />
            <button className="btn" onClick={load}><RefreshCw size={13} /> Refresh</button>
          </>
        }
      />
      <div className="p-3 pb-0">
        <BeginnerNote>The audit trail is permanent: entries cannot be edited or deleted. Accountants and auditors use it to see exactly who changed what and when.</BeginnerNote>
      </div>
      <div className="m-3 flex-1 overflow-hidden border border-slate-300 bg-white">
        <DataTable
          rows={shown}
          rowKey={(r) => r.id}
          columns={[
            { key: 'when', header: 'Date & time', width: 150, value: (r) => r.createdAt, render: (r) => new Date(r.createdAt).toLocaleString('en-GB') },
            { key: 'user', header: 'User', width: 210, value: (r) => r.userName },
            { key: 'action', header: 'Action', width: 120, value: (r) => r.action },
            { key: 'type', header: 'Record type', width: 130, value: (r) => r.entityType },
            { key: 'summary', header: 'Summary', width: 520, value: (r) => r.summary }
          ]}
        />
      </div>
    </div>
  )
}
