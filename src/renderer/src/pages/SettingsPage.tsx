import { useEffect, useState } from 'react'
import type { AppInfo } from '@shared/ipc-contract'
import { api } from '../lib/api'
import { BeginnerNote, Confirm, InfoTip, PageHeader } from '../components/ui'
import { useApp, useCan } from '../state/app-state'
import { forgetBooks } from '../books/store'
import { useBooks } from '../books/ui'
import { canLoadSample, loadSampleData } from '../books/sample'
import { todayIso } from '@shared/dates'
import { Departments } from './books/NominalPage'

export function SettingsPage() {
  const { settings, refresh, run } = useApp()
  const canManage = useCan('manage')
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmSample, setConfirmSample] = useState(false)
  const { ctx, data } = useBooks()
  const sampleBlocked = ctx ? canLoadSample(ctx) : 'Open the training company first.'
  useEffect(() => {
    void api('app:info').then(setInfo).catch(() => undefined)
  }, [])

  const reset = async () => {
    setConfirmReset(false)
    const old = (await run(() => api('company:list', { includeArchived: true })))?.filter((c) => c.isTraining) ?? []
    if (await run(() => api('company:resetTrainingCompany'), 'Training company reset: its books are now empty')) {
      // Switch to the new company first, then drop the old company's ledgers.
      await refresh()
      for (const c of old) forgetBooks(c.id)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Settings" />
      <div className="flex-1 space-y-3 overflow-auto p-4">
        <section className="panel">
          <div className="panel-title">Learning</div>
          <div className="space-y-2 p-3">
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={settings?.beginnerMode ?? true}
                onChange={async (e) => { if (await run(() => api('settings:setBeginnerMode', { enabled: e.target.checked }))) await refresh() }}
              />
              Beginner Mode <InfoTip topic="beginnerMode" />
            </label>
            <BeginnerNote>Beginner Mode is on. You will see guidance boxes like this one throughout the application.</BeginnerNote>
          </div>
        </section>

        <section className="panel">
          <div className="panel-title">Practice data</div>
          <div className="flex items-center justify-between gap-4 border-b border-slate-100 p-3 text-[12.5px]">
            <p>Delete the training company <b>Daniel Office Supplies Ltd</b> and recreate it with its fictional company details and <b>empty books</b> (no customers, suppliers or transactions), so you can practise from a clean start. Your other companies are not affected.</p>
            <button className="btn btn-danger shrink-0" disabled={!canManage} onClick={() => setConfirmReset(true)}>Reset training company</button>
          </div>
          <div className="flex items-center justify-between gap-4 p-3 text-[12.5px]">
            <p>
              Fill the empty training company with a realistic <b>sample dataset</b>: 4 customers, 4 suppliers, 3 departments, 4 products with opening stock, and up to six months of invoices, bills, receipts, payments and bank entries, some left unpaid so the aged reports and credit control have something to show. It ends with a closing stock journal at the last month end. Everything is posted through the normal screens' rules and appears in the Audit Trail.
              {sampleBlocked && <span className="block text-slate-500">{sampleBlocked}</span>}
            </p>
            <button className="btn shrink-0" disabled={!canManage || !!sampleBlocked} onClick={() => setConfirmSample(true)}>Load sample data</button>
          </div>
        </section>

        {data && (
          <section className="panel">
            <div className="panel-title">Departments / cost centres <InfoTip topic="department" /></div>
            <div className="h-80">
              <Departments data={data} />
            </div>
          </section>
        )}

        <section className="panel">
          <div className="panel-title">About</div>
          <table className="w-full text-[12.5px]">
            <tbody>
              {info &&
                [
                  ['Application', `${info.name} ${info.version}`],
                  ['Data file', info.databasePath],
                  ['Electron / Node', `${info.electron} / ${info.node}`],
                  ['Status', 'Training application for practising UK bookkeeping. Not certified for statutory, HMRC or payroll filing.']
                ].map(([k, v]) => (
                  <tr key={k} className="border-b border-slate-100">
                    <td className="w-40 px-3 py-1.5 text-slate-500">{k}</td>
                    <td className="px-3 py-1.5 select-text">{v}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </section>
      </div>
      {confirmReset && (
        <Confirm
          title="Reset training company"
          danger
          confirmLabel="Delete and recreate"
          message="All records in the training company will be permanently deleted and it will be recreated with empty books. This cannot be undone. Other companies are not affected. You can then load the sample data if you want example transactions."
          onConfirm={reset}
          onCancel={() => setConfirmReset(false)}
        />
      )}
      {confirmSample && ctx && (
        <Confirm
          title="Load sample data"
          confirmLabel="Load sample data"
          message="Post the fictional sample customers, suppliers, products and transactions into the training company? They can be removed again with Reset training company."
          onConfirm={async () => { setConfirmSample(false); await run(() => loadSampleData(ctx, todayIso()).then((n) => n), 'Sample data loaded') }}
          onCancel={() => setConfirmSample(false)}
        />
      )}
    </div>
  )
}
