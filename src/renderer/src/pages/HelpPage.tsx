import { useState } from 'react'
import { GLOSSARY } from '../lib/glossary'
import { PageHeader } from '../components/ui'

const SHORTCUTS = [
  ['Ctrl+K', 'Quick navigation — jump to any screen'],
  ['Alt+1 … Alt+5', 'Dashboard, Company Details, Periods, Manage Companies, Audit Trail'],
  ['F1', 'Open Help & Glossary'],
  ['Ctrl+W', 'Close the current tab'],
  ['Ctrl+Tab / Ctrl+Shift+Tab', 'Next / previous tab'],
  ['↑ ↓ then Enter', 'Move through a table and open the selected row'],
  ['Right-click a row', 'Context menu with actions for that record'],
  ['Middle-click a tab', 'Close the tab']
]

export function HelpPage() {
  const [q, setQ] = useState('')
  const terms = Object.values(GLOSSARY)
    .filter((t) => !q || `${t.term} ${t.what}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => a.term.localeCompare(b.term))
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Help & Glossary" actions={<input className="input w-64" placeholder="Search terms…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search glossary" />} />
      <div className="grid flex-1 grid-cols-3 gap-3 overflow-auto p-4">
        <section className="panel col-span-2">
          <div className="panel-title">Accounting glossary</div>
          <dl className="divide-y divide-slate-100 text-[12.5px]">
            {terms.map((t) => (
              <div key={t.term} className="px-3 py-2">
                <dt className="font-semibold text-navy-900">{t.term}</dt>
                <dd className="text-slate-700">{t.what}</dd>
                {t.example && <dd className="text-slate-500">Example: {t.example}</dd>}
              </div>
            ))}
          </dl>
        </section>
        <section className="panel self-start">
          <div className="panel-title">Keyboard shortcuts</div>
          <table className="w-full text-[12.5px]">
            <tbody>
              {SHORTCUTS.map(([k, v]) => (
                <tr key={k} className="border-b border-slate-100">
                  <td className="px-3 py-1.5"><kbd className="rounded-sm border border-slate-300 bg-slate-50 px-1 font-mono text-[11px]">{k}</kbd></td>
                  <td className="px-2 py-1.5">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  )
}
