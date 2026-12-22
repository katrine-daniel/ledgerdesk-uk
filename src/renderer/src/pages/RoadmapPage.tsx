import { Construction } from 'lucide-react'
import { moduleById, type PageId } from '../lib/modules'
import { PageHeader } from '../components/ui'

/** Shown for modules that belong to a later release. Honest about status; offers no fake actions. */
export function RoadmapPage({ page }: { page: PageId }) {
  const m = moduleById(page)
  return (
    <div className="flex h-full flex-col">
      <PageHeader title={m.label} subtitle={`Planned for ${m.release}`} />
      <div className="m-4 flex max-w-2xl gap-3 border border-slate-300 bg-white p-4 text-[13px] leading-relaxed">
        <Construction className="shrink-0 text-amber-600" size={22} />
        <div>
          <p className="font-semibold text-navy-900">This module is not part of v0.1.0 yet.</p>
          <p className="mt-1">{m.purpose}</p>
          <p className="mt-2 text-slate-500">
            LedgerDesk is built milestone by milestone so that every screen is connected to the real accounting database. This module will be added in
            release {m.release} and will use the double-entry engine, so its figures appear automatically in the ledgers and reports.
          </p>
        </div>
      </div>
    </div>
  )
}
