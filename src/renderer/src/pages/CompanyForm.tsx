import { useMemo, useState } from 'react'
import { Check } from 'lucide-react'
import { companyInputSchema, type CompanyDetail, type CompanyInput } from '@shared/ipc-contract'
import { financialYearFor, formatUkDate, isValidIsoDate, todayIso } from '@shared/dates'
import { api, ApiError } from '../lib/api'
import { BeginnerNote, Field, InfoTip, Modal } from '../components/ui'
import { useApp, useBeginner } from '../state/app-state'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

type FormState = Omit<CompanyInput, 'flatRatePercent'> & { flatRatePercent: string }

function emptyForm(): FormState {
  const today = todayIso()
  const [y, m] = today.split('-').map(Number)
  return {
    name: '', tradingName: '', companyNumber: '', addressLine1: '', addressLine2: '', town: '', county: '', postcode: '',
    country: 'United Kingdom', phone: '', email: '', website: '', vatRegistered: false, vatNumber: '', vatScheme: 'NOT_REGISTERED',
    vatReturnFrequency: 'QUARTERLY', flatRatePercent: '', financialYearStartMonth: 4, booksStartDate: `${m >= 4 ? y : y - 1}-04-01`
  }
}

function fromDetail(c: CompanyDetail): FormState {
  return {
    name: c.name, tradingName: c.tradingName ?? '', companyNumber: c.companyNumber ?? '', addressLine1: c.addressLine1,
    addressLine2: c.addressLine2 ?? '', town: c.town, county: c.county ?? '', postcode: c.postcode, country: c.country,
    phone: c.phone ?? '', email: c.email ?? '', website: c.website ?? '', vatRegistered: c.vatRegistered, vatNumber: c.vatNumber ?? '',
    vatScheme: c.vatScheme, vatReturnFrequency: c.vatReturnFrequency, flatRatePercent: c.flatRatePercent?.toString() ?? '',
    financialYearStartMonth: c.financialYearStartMonth, booksStartDate: c.booksStartDate
  }
}

function toInput(f: FormState): CompanyInput {
  return { ...f, flatRatePercent: f.flatRatePercent.trim() === '' ? undefined : Number(f.flatRatePercent) }
}

const STEPS = [
  { title: 'Business details', fields: ['name', 'tradingName', 'companyNumber'], help: 'Enter the legal name exactly as registered at Companies House. A trading name is optional.' },
  { title: 'Address & contact', fields: ['addressLine1', 'addressLine2', 'town', 'county', 'postcode', 'country', 'phone', 'email', 'website'], help: 'The registered or main trading address. It appears on invoices and statements.' },
  { title: 'VAT', fields: ['vatRegistered', 'vatNumber', 'vatScheme', 'vatReturnFrequency', 'flatRatePercent'], help: 'Tell LedgerDesk whether the business charges VAT. This decides whether VAT is added to invoices and whether VAT returns are prepared.' },
  { title: 'Financial year', fields: ['financialYearStartMonth', 'booksStartDate'], help: 'Choose when the accounting year starts and the first date you will enter transactions for. These cannot be changed later.' },
  { title: 'Review', fields: [], help: 'Check everything, then create the company. LedgerDesk will set up the financial year and its 12 accounting periods.' }
] as const

/** Create (guided, step by step) or edit a company. */
export function CompanyForm({ existing, onClose, onSaved }: { existing?: CompanyDetail; onClose: () => void; onSaved: (c: CompanyDetail) => void }) {
  const { notify } = useApp()
  const beginner = useBeginner()
  const editing = !!existing
  const [form, setForm] = useState<FormState>(() => (existing ? fromDetail(existing) : emptyForm()))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [step, setStep] = useState(0)
  const [saving, setSaving] = useState(false)

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => {
      const next = { ...f, [k]: v }
      if (k === 'vatRegistered') next.vatScheme = v ? (f.vatScheme === 'NOT_REGISTERED' ? 'STANDARD' : f.vatScheme) : 'NOT_REGISTERED'
      return next
    })
    setErrors((e) => ({ ...e, [k]: '' }))
  }

  const validate = (fields?: readonly string[]) => {
    const r = companyInputSchema.safeParse(toInput(form))
    if (r.success) return true
    const errs: Record<string, string> = {}
    for (const i of r.error.issues) {
      const p = i.path.join('.')
      if ((!fields || fields.includes(p)) && !errs[p]) errs[p] = i.message
    }
    setErrors(errs)
    return Object.keys(errs).length === 0
  }

  const save = async () => {
    if (!validate()) {
      notify('error', 'Please correct the highlighted fields.')
      return
    }
    setSaving(true)
    try {
      const saved = existing ? await api('company:update', { id: existing.id, data: toInput(form) }) : await api('company:create', toInput(form))
      notify('success', existing ? 'Company details saved' : `${saved.name} created with its financial year and periods`)
      onSaved(saved)
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(e.fieldErrors)
        notify('error', e.message)
      }
    } finally {
      setSaving(false)
    }
  }

  const fy = useMemo(
    () => (isValidIsoDate(form.booksStartDate) ? financialYearFor(form.booksStartDate, form.financialYearStartMonth) : null),
    [form.booksStartDate, form.financialYearStartMonth]
  )

  const text = (k: keyof FormState, label: string, opts: { required?: boolean; hint?: string; info?: Parameters<typeof Field>[0]['info']; placeholder?: string; className?: string } = {}) => (
    <Field label={label} required={opts.required} error={errors[k]} hint={opts.hint} info={opts.info} className={opts.className}>
      <input
        className={`input ${errors[k] ? 'input-error' : ''}`}
        value={String(form[k] ?? '')}
        placeholder={opts.placeholder}
        onChange={(e) => set(k, e.target.value as never)}
        aria-label={label}
        name={k}
      />
    </Field>
  )

  const sections = [
    <div key="b" className="grid grid-cols-2 gap-3">
      {text('name', 'Company name', { required: true, info: 'company', placeholder: 'e.g. Northbank Joinery Ltd', className: 'col-span-2' })}
      {text('tradingName', 'Trading name', { hint: 'Only if the business trades under a different name.' })}
      {text('companyNumber', 'Company registration number', { info: 'companyNumber', placeholder: '01234567' })}
    </div>,
    <div key="a" className="grid grid-cols-2 gap-3">
      {text('addressLine1', 'Address line 1', { required: true, className: 'col-span-2' })}
      {text('addressLine2', 'Address line 2', { className: 'col-span-2' })}
      {text('town', 'Town / City', { required: true })}
      {text('county', 'County')}
      {text('postcode', 'Postcode', { required: true, placeholder: 'e.g. M1 1AE' })}
      {text('country', 'Country', { required: true })}
      {text('phone', 'Telephone')}
      {text('email', 'Email')}
      {text('website', 'Website', { className: 'col-span-2' })}
    </div>,
    <div key="v" className="grid grid-cols-2 gap-3">
      <label className="col-span-2 flex items-center gap-2 text-[13px]">
        <input type="checkbox" checked={form.vatRegistered} onChange={(e) => set('vatRegistered', e.target.checked)} name="vatRegistered" />
        The business is VAT registered
        <InfoTip topic="vatRegistered" />
      </label>
      {form.vatRegistered && (
        <>
          {text('vatNumber', 'VAT registration number', { required: true, info: 'vatNumber', placeholder: 'GB123 4567 89' })}
          <Field label="VAT scheme" info="vatScheme" error={errors.vatScheme} required>
            <select className="input" value={form.vatScheme} onChange={(e) => set('vatScheme', e.target.value as FormState['vatScheme'])} name="vatScheme">
              <option value="STANDARD">Standard (invoice/accrual) accounting</option>
              <option value="CASH">Cash accounting</option>
              <option value="FLAT_RATE">Flat Rate Scheme</option>
            </select>
          </Field>
          <Field label="VAT return frequency" info="vatReturnFrequency" error={errors.vatReturnFrequency}>
            <select className="input" value={form.vatReturnFrequency} onChange={(e) => set('vatReturnFrequency', e.target.value as FormState['vatReturnFrequency'])}>
              <option value="QUARTERLY">Quarterly</option>
              <option value="MONTHLY">Monthly</option>
              <option value="ANNUAL">Annual</option>
            </select>
          </Field>
          {form.vatScheme === 'FLAT_RATE' && text('flatRatePercent', 'Flat rate %', { required: true, info: 'flatRate', placeholder: '16.5' })}
        </>
      )}
      {!form.vatRegistered && beginner && (
        <p className="col-span-2 text-[12px] text-slate-500">Not VAT registered: no VAT will be charged on sales and VAT on purchases cannot be reclaimed. You can change this later.</p>
      )}
    </div>,
    <div key="f" className="grid grid-cols-2 gap-3">
      <Field label="Financial year starts in" info="financialYear" error={errors.financialYearStartMonth} required>
        <select className="input" disabled={editing} value={form.financialYearStartMonth} onChange={(e) => set('financialYearStartMonth', Number(e.target.value))} name="financialYearStartMonth">
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
      </Field>
      <Field label="Books start date" info="booksStartDate" error={errors.booksStartDate} required>
        <input type="date" className={`input ${errors.booksStartDate ? 'input-error' : ''}`} disabled={editing} value={form.booksStartDate} onChange={(e) => set('booksStartDate', e.target.value)} name="booksStartDate" />
      </Field>
      <Field label="Base currency" info="baseCurrency">
        <input className="input" value="GBP — Pound sterling" disabled />
      </Field>
      {fy && (
        <div className="col-span-2 border border-slate-200 bg-slate-50 p-2 text-[12px]">
          First financial year: <b>{fy.label}</b> — {formatUkDate(fy.startDate)} to {formatUkDate(fy.endDate)}, 12 monthly periods ({fy.periods[0].name} to {fy.periods[11].name}).
        </div>
      )}
      {editing && <p className="col-span-2 text-[12px] text-slate-500">The financial year structure is fixed once a company exists, so these fields cannot be edited.</p>}
    </div>
  ]

  const review = (
    <table className="w-full text-[12.5px]">
      <tbody>
        {[
          ['Company', form.name],
          ['Trading name', form.tradingName || '—'],
          ['Company number', form.companyNumber || '—'],
          ['Address', [form.addressLine1, form.addressLine2, form.town, form.county, form.postcode].filter(Boolean).join(', ')],
          ['VAT', form.vatRegistered ? `${form.vatNumber} · ${form.vatScheme.replace('_', ' ').toLowerCase()} · ${form.vatReturnFrequency.toLowerCase()}` : 'Not registered'],
          ['Financial year', fy ? `${fy.label} (${formatUkDate(fy.startDate)} – ${formatUkDate(fy.endDate)})` : '—'],
          ['Books start', isValidIsoDate(form.booksStartDate) ? formatUkDate(form.booksStartDate) : '—']
        ].map(([k, v]) => (
          <tr key={k} className="border-b border-slate-100">
            <td className="w-40 py-1 text-slate-500">{k}</td>
            <td className="py-1 font-medium">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )

  if (editing) {
    return (
      <Modal title={`Edit company — ${existing.name}`} onClose={onClose} width={720} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={saving} onClick={save}>Save changes</button></>}>
        <div className="space-y-4">
          {STEPS.slice(0, 4).map((s, i) => (
            <fieldset key={s.title}>
              <legend className="mb-2 text-[12px] font-semibold tracking-wide text-slate-500 uppercase">{s.title}</legend>
              {sections[i]}
            </fieldset>
          ))}
        </div>
      </Modal>
    )
  }

  const last = step === STEPS.length - 1
  return (
    <Modal
      title="New company"
      onClose={onClose}
      width={720}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>Back</button>
          {last ? (
            <button className="btn btn-primary" disabled={saving} onClick={save}>Create company</button>
          ) : (
            <button className="btn btn-primary" onClick={() => validate(STEPS[step].fields) && setStep((s) => s + 1)}>Next</button>
          )}
        </>
      }
    >
      <ol className="mb-4 flex gap-1" aria-label="Steps">
        {STEPS.map((s, i) => (
          <li key={s.title} className={`flex flex-1 items-center gap-1.5 border-b-2 pb-1 text-[12px] ${i === step ? 'border-accent-600 font-semibold text-navy-900' : i < step ? 'border-emerald-500 text-slate-600' : 'border-slate-200 text-slate-400'}`}>
            <span className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] ${i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-accent-600 text-white' : 'bg-slate-200'}`}>
              {i < step ? <Check size={10} /> : i + 1}
            </span>
            {s.title}
          </li>
        ))}
      </ol>
      <div className="mb-3">
        <BeginnerNote title={`Step ${step + 1}: ${STEPS[step].title}`}>{STEPS[step].help}</BeginnerNote>
      </div>
      {last ? review : sections[step]}
    </Modal>
  )
}
