import { useEffect, useState } from 'react'
import type { AppInfo } from '@shared/ipc-contract'
import { api } from '../lib/api'
import { BeginnerNote, Confirm, InfoTip, PageHeader } from '../components/ui'
import { useApp, useCan } from '../state/app-state'
import { forgetBooks } from '../books/store'

export function SettingsPage() {
  const { settings, refresh, run } = useApp()
  const canManage = useCan('manage')
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  useEffect(() => {
    void api('app:info').then(setInfo).catch(() => undefined)
  }, [])

  const reset = async () => {
    setConfirmReset(false)
    const old = (await run(() => api('company:list', { includeArchived: true })))?.filter((c) => c.isTraining) ?? []
    if (await run(() => api('company:resetTrainingCompany'), 'Training company reset to its starting data')) {
      // The ledgers of the old training company go with it.
      for (const c of old) forgetBooks(c.id)
      await refresh()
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
          <div className="flex items-center justify-between gap-4 p-3 text-[12.5px]">
            <p>Delete the training company <b>Daniel Office Supplies Ltd</b> and recreate it with its original fictional data. Your other companies are not affected.</p>
            <button className="btn btn-danger shrink-0" disabled={!canManage} onClick={() => setConfirmReset(true)}>Reset training company</button>
          </div>
        </section>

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
          message="All records in the training company will be permanently deleted and it will be recreated from scratch. This cannot be undone. Other companies are not affected."
          onConfirm={reset}
          onCancel={() => setConfirmReset(false)}
        />
      )}
    </div>
  )
}
