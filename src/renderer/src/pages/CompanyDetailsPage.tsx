import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { formatUkDate } from '@shared/dates'
import { BeginnerNote, Badge, InfoTip, PageHeader, Tip } from '../components/ui'
import { useApp, useCan } from '../state/app-state'
import { CompanyForm } from './CompanyForm'
import { NoCompany } from './DashboardPage'
import type { GLOSSARY } from '../lib/glossary'
import { useBooks } from '../books/ui'
import { saveVatSettings } from '../books/vatschemes'
import type { VatSettings } from '../books/types'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const SCHEMES = { STANDARD: 'Standard (invoice) accounting', CASH: 'Cash accounting', FLAT_RATE: 'Flat Rate Scheme', NOT_REGISTERED: 'Not registered' }

export function CompanyDetailsPage() {
  const { company, refresh } = useApp()
  const canWrite = useCan('manage')
  const [editing, setEditing] = useState(false)
  if (!company) return <NoCompany />

  const rows: [string, string | null, keyof typeof GLOSSARY | undefined][] = [
    ['Company name', company.name, 'company'],
    ['Trading name', company.tradingName, undefined],
    ['Registration number', company.companyNumber, 'companyNumber'],
    ['Address', [company.addressLine1, company.addressLine2, company.town, company.county, company.postcode, company.country].filter(Boolean).join(', '), undefined],
    ['Telephone', company.phone, undefined],
    ['Email', company.email, undefined],
    ['Website', company.website, undefined]
  ]
  const vatRows: [string, string | null, keyof typeof GLOSSARY | undefined][] = [
    ['VAT registered', company.vatRegistered ? 'Yes' : 'No', 'vatRegistered'],
    ['VAT number', company.vatNumber, 'vatNumber'],
    ['VAT scheme', SCHEMES[company.vatScheme], 'vatScheme'],
    ['Return frequency', company.vatRegistered ? company.vatReturnFrequency.toLowerCase() : null, 'vatReturnFrequency'],
    ['Flat rate', company.flatRatePercent !== null ? `${company.flatRatePercent}%` : null, 'flatRate']
  ]
  const yearRows: [string, string | null, keyof typeof GLOSSARY | undefined][] = [
    ['Financial year starts', `1 ${MONTHS[company.financialYearStartMonth - 1]}`, 'financialYear'],
    ['Books start date', formatUkDate(company.booksStartDate), 'booksStartDate'],
    ['Base currency', `${company.baseCurrency} — Pound sterling`, 'baseCurrency']
  ]

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Company Details"
        info="company"
        subtitle={<span className="flex items-center gap-2">{company.name} {company.isTraining && <Badge tone="purple">TRAINING</Badge>}</span>}
        actions={
          <Tip text={canWrite ? 'Change the company name, address, contact or VAT details.' : 'Only an Administrator or Accountant can change company details.'}>
            <button className="btn btn-primary" disabled={!canWrite} onClick={() => setEditing(true)}><Pencil size={13} /> Edit details</button>
          </Tip>
        }
      />
      <div className="flex-1 space-y-3 overflow-auto p-4">
        <BeginnerNote>These settings identify the business and control how VAT and the accounting year work. Hover the (i) icons for explanations of each item.</BeginnerNote>
        <div className="grid grid-cols-2 gap-3">
          <Section title="Business" rows={rows} />
          <div className="space-y-3">
            <Section title="VAT" rows={vatRows} />
            {company.vatRegistered && <VatOptions />}
            <Section title="Financial year" rows={yearRows} />
          </div>
        </div>
      </div>
      {editing && (
        <CompanyForm
          existing={company}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            setEditing(false)
            await refresh()
          }}
        />
      )}
    </div>
  )
}

function Section({ title, rows }: { title: string; rows: [string, string | null, keyof typeof GLOSSARY | undefined][] }) {
  return (
    <section className="panel">
      <div className="panel-title">{title}</div>
      <table className="w-full text-[12.5px]">
        <tbody>
          {rows.map(([k, v, info]) => (
            <tr key={k} className="border-b border-slate-100">
              <td className="w-48 px-3 py-1.5 text-slate-500"><span className="inline-flex items-center">{k}{info && <InfoTip topic={info} />}</span></td>
              <td className="px-3 py-1.5">{v || <span className="text-slate-400">—</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Books-level VAT scheme options that sit alongside the scheme chosen above. */
function VatOptions() {
  const { data, ctx } = useBooks()
  const { run, company } = useApp()
  const canManage = useCan('manage')
  if (!data || !ctx || !company) return null
  const lct = data.vatSettings.limitedCostTrader
  return (
    <section className="panel">
      <div className="panel-title flex items-center gap-1">VAT scheme options <InfoTip topic="limitedCostTrader" /></div>
      <div className="space-y-2 p-3 text-[12.5px]">
        <label className="flex items-center gap-2">
          <span className="w-56 text-slate-600">Flat rate limited cost trader rule</span>
          <select className="input w-64" value={lct} disabled={!canManage || company.vatScheme !== 'FLAT_RATE'} onChange={(e) => run(() => saveVatSettings(ctx, { limitedCostTrader: e.target.value as VatSettings['limitedCostTrader'] }), 'VAT options saved')}>
            <option value="AUTO">Work it out for each return</option>
            <option value="YES">Always a limited cost trader (16.5%)</option>
            <option value="NO">Never a limited cost trader</option>
          </select>
        </label>
        <div className="text-[11.5px] text-slate-500">
          {company.vatScheme === 'FLAT_RATE' ? 'Applies to the Flat Rate Scheme only.' : 'Only used if the VAT scheme is Flat Rate.'} Domestic reverse charge for construction (CIS) is available on every scheme except flat rate as VAT code <b>RC</b>. VAT bad debt relief (invoices more than six months overdue) is claimed from VAT → Bad debt relief on the standard scheme.
        </div>
      </div>
    </section>
  )
}
