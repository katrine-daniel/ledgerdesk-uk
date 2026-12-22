import { useState } from 'react'
import { Plus, Printer } from 'lucide-react'
import { sumPence } from '@shared/money'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { runPayroll, saveEmployee } from '../../books/engine'
import { calculatePayslip, deductions, parseTaxCode, PAYROLL_RATES, POSTGRAD_LOAN, REGION_LABEL, STUDENT_LOANS, taxMonthStart, taxPeriodFor, yearTotals, type PayAdjustment } from '../../books/payroll'
import type { BooksData, Employee, PayRun, Payslip, StudentLoanPlan } from '../../books/types'
import { DateInput, MoneyInput, NoCompany, ReportTable, SubTabs, money, today, ukDate, useBooks } from '../../books/ui'
import { PrintArea } from './print'

type Tab = 'employees' | 'run' | 'history' | 'forms'

const blankEmployee = (): Employee => ({ id: '', code: '', name: '', niNumber: '', taxCode: '1257L', annualSalary: 0, pensionOptIn: true, startDate: today(), active: true, studentLoanPlan: 'NONE', postgraduateLoan: false })

const loanLabel = (e: Employee) => [e.studentLoanPlan && e.studentLoanPlan !== 'NONE' ? STUDENT_LOANS[e.studentLoanPlan].label : '', e.postgraduateLoan ? 'PG' : ''].filter(Boolean).join(' + ') || '—'

function regionOf(code: string): string {
  try {
    return REGION_LABEL[parseTaxCode(code).region]
  } catch {
    return 'Invalid code'
  }
}

export function PayrollPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('employees')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Payroll (Training)" info="taxCode" subtitle="Practise monthly payroll: PAYE, National Insurance, student loans, statutory pay, pensions, payslips, P45 and P60" />
      <div className="border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-[12px] text-amber-900">
        Training payroll only, using 2025/26 rates. Calculations are simplified (England/NI, Scottish S and Welsh C tax codes, NI category A, monthly pay, student loans, SSP and SMP basics, auto-enrolment on qualifying earnings) and must not be used to pay real employees.
      </div>
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'employees', label: 'Employees' }, { id: 'run', label: 'Run payroll' }, { id: 'history', label: 'Pay runs and payslips' }, { id: 'forms', label: 'P45 and P60 (training)' }]} />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'employees' && <Employees data={data} />}
        {tab === 'run' && <RunPayroll data={data} onDone={() => setTab('history')} />}
        {tab === 'history' && <History data={data} />}
        {tab === 'forms' && <Forms data={data} />}
      </div>
    </div>
  )
}

function Employees({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [editing, setEditing] = useState<Employee | null>(null)
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote>
        Add each employee with their tax code (from their P45 or HMRC; 1257L is the usual code, S1257L in Scotland and C1257L in Wales) and annual salary. LedgerDesk pays one twelfth of the salary each month. Choose a student loan plan if the employee's starter checklist or HMRC says so. When someone leaves, enter their leaving date to print a P45.
      </BeginnerNote>
      <button className="btn btn-primary" disabled={!canWrite} onClick={() => setEditing(blankEmployee())}><Plus size={13} /> Add employee</button>
      <div className="panel">
        <ReportTable
          head={['Ref', 'Name', 'NI number', 'Tax code', 'Tax region', 'Annual salary', 'Loans', 'Pension', 'Start date', 'Status', '']}
          align={['l', 'l', 'l', 'l', 'l', 'r', 'l', 'l', 'l', 'l', 'l']}
          rows={data.employees.map((e) => [
            e.code,
            e.name,
            e.niNumber,
            e.taxCode,
            regionOf(e.taxCode),
            money(e.annualSalary),
            loanLabel(e),
            e.pensionOptIn ? 'Enrolled' : 'Opted out',
            ukDate(e.startDate),
            e.leaveDate ? <Badge key="s" tone="slate">Left {ukDate(e.leaveDate)}</Badge> : e.active ? <Badge key="s" tone="green">Active</Badge> : <Badge key="s" tone="slate">Inactive</Badge>,
            <button key="e" className="btn" disabled={!canWrite} onClick={() => setEditing(e)}>Edit</button>
          ])}
        />
      </div>
      {editing && <EmployeeForm initial={editing} onClose={() => setEditing(null)} onSave={async (e) => { if (ctx && (await run(() => saveEmployee(ctx, e).then(() => true), 'Employee saved'))) setEditing(null) }} />}
    </div>
  )
}

function EmployeeForm({ initial, onClose, onSave }: { initial: Employee; onClose: () => void; onSave: (e: Employee) => void }) {
  const [e, setE] = useState(initial)
  const set = <K extends keyof Employee>(k: K, v: Employee[K]) => setE((x) => ({ ...x, [k]: v }))
  return (
    <Modal title={initial.id ? `Edit ${initial.name}` : 'Add employee'} onClose={onClose} width={600} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={() => onSave(e)}>Save</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Employee reference" required><input className="input uppercase" value={e.code} onChange={(x) => set('code', x.target.value.toUpperCase())} autoFocus /></Field>
        <Field label="Full name" required><input className="input" value={e.name} onChange={(x) => set('name', x.target.value)} /></Field>
        <Field label="National Insurance number" hint="e.g. QQ123456C (QQ numbers are for examples)"><input className="input uppercase" value={e.niNumber} onChange={(x) => set('niNumber', x.target.value.toUpperCase())} /></Field>
        <Field label="Tax code" required info="taxCode" hint={`1257L, S1257L (Scotland), C1257L (Wales), BR, SD0, 0T, K100; add M1 for non-cumulative. ${regionOf(e.taxCode)}`}><input className="input uppercase" value={e.taxCode} onChange={(x) => set('taxCode', x.target.value.toUpperCase())} /></Field>
        <Field label="Annual salary" required><MoneyInput value={e.annualSalary || null} onChange={(v) => set('annualSalary', v ?? 0)} /></Field>
        <Field label="Start date"><DateInput value={e.startDate} onChange={(v) => set('startDate', v)} /></Field>
        <Field label="Student loan" info="studentLoan">
          <select className="input" value={e.studentLoanPlan ?? 'NONE'} onChange={(x) => set('studentLoanPlan', x.target.value as StudentLoanPlan)}>
            <option value="NONE">None</option>
            {Object.entries(STUDENT_LOANS).map(([k, v]) => <option key={k} value={k}>{v.label} – 9% over {money(v.annualThreshold)} a year</option>)}
          </select>
        </Field>
        <label className="flex items-center gap-1.5 self-end pb-2 text-[12.5px]"><input type="checkbox" checked={!!e.postgraduateLoan} onChange={(x) => set('postgraduateLoan', x.target.checked)} /> Postgraduate loan (6% over {money(POSTGRAD_LOAN.annualThreshold)})</label>
        <Field label="Leaving date" hint="Enter when the employee leaves; prints a P45"><DateInput value={e.leaveDate ?? ''} onChange={(v) => set('leaveDate', v || undefined)} /></Field>
        <div className="space-y-2 self-end pb-1">
          <label className="flex items-center gap-1.5 text-[12.5px]"><input type="checkbox" checked={e.pensionOptIn} onChange={(x) => set('pensionOptIn', x.target.checked)} /> Workplace pension (5% employee, 3% employer)</label>
          <label className="flex items-center gap-1.5 text-[12.5px]"><input type="checkbox" checked={!e.active} onChange={(x) => set('active', !x.target.checked)} /> Inactive (not paid)</label>
        </div>
      </div>
    </Modal>
  )
}

type AdjText = { unpaidDays: string; sickDays: string; smpWeeks: string; smpStartWeek: string }
const toAdj = (a?: AdjText): PayAdjustment => ({ unpaidDays: Number(a?.unpaidDays) || 0, sickDays: Number(a?.sickDays) || 0, smpWeeks: Number(a?.smpWeeks) || 0, smpStartWeek: Number(a?.smpStartWeek) || 1 })

function RunPayroll({ data, onDone }: { data: BooksData; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [payDate, setPayDate] = useState(today())
  const [adj, setAdj] = useState<Record<string, AdjText>>({})
  const { taxYear, taxMonth } = taxPeriodFor(payDate)
  const monthStart = taxMonthStart(taxYear, taxMonth)
  const employees = data.employees.filter((e) => e.active && e.startDate <= payDate && (!e.leaveDate || e.leaveDate >= monthStart))
  let preview: Payslip[] = []
  let error = ''
  try {
    preview = employees.map((e) => calculatePayslip(e, taxMonth, data.payRuns.filter((r) => r.taxYear === taxYear && r.taxMonth < taxMonth).flatMap((r) => r.payslips.filter((p) => p.employeeId === e.id)), toAdj(adj[e.id])))
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  const done = data.payRuns.some((r) => r.taxYear === taxYear && r.taxMonth === taxMonth)
  const setA = (id: string, k: keyof AdjText, v: string) => setAdj((x) => ({ ...x, [id]: { ...(x[id] ?? { unpaidDays: '', sickDays: '', smpWeeks: '', smpStartWeek: '1' }), [k]: v.replace(/[^\d]/g, '') } }))
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Running payroll">
        Choose the pay date. LedgerDesk works out the tax month and each employee's tax, NI, student loan and pension, then posts the wages journal: gross pay and employer costs as expenses; tax, NI and student loans owed to HMRC (2200), pensions owed (2220) and net pay owed to staff (2210). Use the adjustments for unpaid days, sickness (SSP) and maternity leave (SMP) this month. Pay the staff and HMRC afterwards with Bank payments to those accounts.
      </BeginnerNote>
      <div className="flex items-end gap-3">
        <Field label="Pay date"><DateInput value={payDate} onChange={setPayDate} /></Field>
        <div className="pb-1 text-[12.5px]">Tax year <b>{taxYear}</b>, month <b>{taxMonth}</b>{done && <span className="ml-2 text-red-700">already paid</span>}</div>
        <button className="btn btn-primary ml-auto" disabled={!canWrite || done || !preview.length || !!error} onClick={async () => { if (ctx && (await run(() => runPayroll(ctx, payDate, Object.fromEntries(employees.map((e) => [e.id, toAdj(adj[e.id])]))), 'Payroll posted'))) onDone() }}>Post payroll</button>
      </div>
      {error && <div className="text-[12.5px] text-red-700">{error}</div>}
      {employees.length > 0 && (
        <div className="panel">
          <div className="panel-title">Adjustments this month (optional)</div>
          <ReportTable
            head={['Employee', 'Unpaid days', 'Days off sick (SSP)', 'SMP weeks paid', 'Starting at SMP week no.']}
            align={['l', 'r', 'r', 'r', 'r']}
            rows={employees.map((e) => [
              e.name,
              ...(['unpaidDays', 'sickDays', 'smpWeeks', 'smpStartWeek'] as const).map((k) => <input key={k} className="input num ml-auto w-20 text-right" value={adj[e.id]?.[k] ?? (k === 'smpStartWeek' ? '1' : '')} onChange={(x) => setA(e.id, k, x.target.value)} aria-label={`${k} for ${e.name}`} />)
            ])}
          />
          <div className="p-2 text-[11.5px] text-slate-500">
            Training rules: unpaid days reduce salary by 1/260 of annual pay a day. SSP is £{(PAYROLL_RATES.sspWeekly / 100).toFixed(2)} a week (five qualifying days) after {PAYROLL_RATES.sspWaitingDays} waiting days, for a spell of at least 4 days. SMP is 90% of average weekly earnings for 6 weeks, then £{(PAYROLL_RATES.smpStandardWeekly / 100).toFixed(2)} (or 90% if lower) up to week 39; 92% is recovered from HMRC. Both need average weekly earnings of at least £{(PAYROLL_RATES.lowerEarningsWeekly / 100).toFixed(2)}.
          </div>
        </div>
      )}
      <PayslipTable slips={preview} />
    </div>
  )
}

function PayslipTable({ slips }: { slips: Payslip[] }) {
  const t = (f: (s: Payslip) => number) => money(sumPence(slips.map(f)))
  return (
    <div className="panel">
      <ReportTable
        head={['Employee', 'Tax code', 'Gross', 'of which SSP/SMP', 'PAYE tax', 'Employee NI', 'Student loans', 'Employee pension', 'Net pay', 'Employer NI', 'Employer pension']}
        align={['l', 'l', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r']}
        rows={slips.map((s) => [s.name, s.taxCode, money(s.gross), money((s.ssp ?? 0) + (s.smp ?? 0)), money(s.tax), money(s.employeeNi), money((s.studentLoan ?? 0) + (s.postgradLoan ?? 0)), money(s.employeePension), money(s.net), money(s.employerNi), money(s.employerPension)])}
        foot={['Totals', '', t((s) => s.gross), t((s) => (s.ssp ?? 0) + (s.smp ?? 0)), t((s) => s.tax), t((s) => s.employeeNi), t((s) => (s.studentLoan ?? 0) + (s.postgradLoan ?? 0)), t((s) => s.employeePension), t((s) => s.net), t((s) => s.employerNi), t((s) => s.employerPension)]}
      />
    </div>
  )
}

function History({ data }: { data: BooksData }) {
  const { company } = useApp()
  const [slip, setSlip] = useState<{ run: PayRun; slip: Payslip } | null>(null)
  const runs = [...data.payRuns].sort((a, b) => b.payDate.localeCompare(a.payDate))
  const s = slip?.slip
  return (
    <div className="space-y-3 p-3">
      {runs.map((r) => (
        <div key={r.id} className="panel">
          <div className="panel-title">
            {r.taxYear} month {r.taxMonth} – paid {ukDate(r.payDate)}
            {r.rti ? <Badge tone="purple">RTI {r.rti.receipt}</Badge> : <Badge tone="amber">RTI not sent (Simulated Services)</Badge>}
          </div>
          <ReportTable
            head={['Employee', 'Gross', 'Deductions', 'Net pay', '']}
            align={['l', 'r', 'r', 'r', 'l']}
            rows={r.payslips.map((p) => [p.name, money(p.gross), money(deductions(p)), money(p.net), <button key="p" className="btn" onClick={() => setSlip({ run: r, slip: p })}>Payslip</button>])}
          />
        </div>
      ))}
      {!runs.length && <div className="text-[12.5px] text-slate-500">No payroll has been run yet.</div>}
      {slip && s && (
        <Modal title={`Payslip – ${s.name}`} onClose={() => setSlip(null)} width={520} footer={<button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button>}>
          <PrintArea>
            <div className="mb-2 flex justify-between text-[12.5px]">
              <div><b>{company?.name}</b><div>TRAINING PAYSLIP – not a real payslip</div></div>
              <div className="text-right">Pay date {ukDate(slip.run.payDate)}<div>Tax year {slip.run.taxYear}, month {slip.run.taxMonth}</div><div>Tax code {s.taxCode}</div></div>
            </div>
            <ReportTable
              head={['', 'Amount']}
              align={['l', 'r']}
              rows={[
                ['Basic pay', money(s.basicPay ?? s.gross)],
                ...(s.ssp ? [['Statutory Sick Pay', money(s.ssp)]] : []),
                ...(s.smp ? [['Statutory Maternity Pay', money(s.smp)]] : []),
                ['Gross pay', money(s.gross)],
                ['PAYE income tax', `-${money(s.tax)}`],
                ['National Insurance', `-${money(s.employeeNi)}`],
                ...(s.studentLoan ? [['Student loan', `-${money(s.studentLoan)}`]] : []),
                ...(s.postgradLoan ? [['Postgraduate loan', `-${money(s.postgradLoan)}`]] : []),
                ['Pension contribution', `-${money(s.employeePension)}`]
              ]}
              foot={['Net pay', money(s.net)]}
            />
            <div className="mt-2 text-[11.5px] text-slate-500">Employer costs (not deducted): NI {money(s.employerNi)}, pension {money(s.employerPension)}.</div>
          </PrintArea>
        </Modal>
      )}
    </div>
  )
}

function Forms({ data }: { data: BooksData }) {
  const { company } = useApp()
  const years = [...new Set(data.payRuns.map((r) => r.taxYear))].sort().reverse()
  const [employeeId, setEmployeeId] = useState(data.employees[0]?.id ?? '')
  const [taxYear, setTaxYear] = useState(years[0] ?? taxPeriodFor(today()).taxYear)
  const [form, setForm] = useState<'P60' | 'P45'>('P60')
  const e = data.employees.find((x) => x.id === employeeId)
  const leaveYear = e?.leaveDate ? taxPeriodFor(e.leaveDate) : null
  const year = form === 'P45' && leaveYear ? leaveYear.taxYear : taxYear
  const totals = e ? (form === 'P45' && leaveYear ? yearTotals(data, e.id, leaveYear.taxYear, leaveYear.taxMonth) : yearTotals(data, e.id, taxYear)) : null
  const rows: [string, string][] = e && totals
    ? [
        ['Employee', e.name],
        ['National Insurance number', e.niNumber || '—'],
        ['Employee reference (works number)', e.code],
        ...(form === 'P45' ? [['Leaving date', ukDate(e.leaveDate ?? '')] as [string, string]] : []),
        [form === 'P45' ? 'Tax code at leaving date' : 'Final tax code', `${totals.lastTaxCode}${form === 'P45' ? ` (month ${totals.lastTaxMonth})` : ''}`],
        [form === 'P45' ? 'Total pay to date in this employment' : 'Pay in this employment', money(totals.gross)],
        [form === 'P45' ? 'Total tax to date' : 'Tax deducted in this employment', money(totals.tax)],
        ...(form === 'P60' ? [["Employee's NI contributions (category A)", money(totals.employeeNi)] as [string, string]] : []),
        ['Student loan deductions', money(totals.studentLoan)],
        ['Postgraduate loan deductions', money(totals.postgradLoan)],
        ...(form === 'P60' && (totals.ssp > 0 || totals.smp > 0) ? [['Statutory payments included (SSP / SMP)', `${money(totals.ssp)} / ${money(totals.smp)}`] as [string, string]] : [])
      ]
    : []
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="P45 and P60">
        A <b>P60</b> is given to every employee still employed at the end of the tax year (5 April). It shows their total pay and tax for the year in this job. A <b>P45</b> is given when someone leaves: part 1A goes to the employee and parts 2 and 3 to their new employer, so the right tax code and pay to date carry on. These are training versions, not HMRC forms.
      </BeginnerNote>
      <div className="panel grid grid-cols-4 gap-3 p-3">
        <Field label="Form">
          <select className="input" value={form} onChange={(x) => setForm(x.target.value as 'P60' | 'P45')}><option value="P60">P60 end of year certificate</option><option value="P45">P45 details of employee leaving</option></select>
        </Field>
        <Field label="Employee">
          <select className="input" value={employeeId} onChange={(x) => setEmployeeId(x.target.value)}>{data.employees.map((x) => <option key={x.id} value={x.id}>{x.code} – {x.name}</option>)}</select>
        </Field>
        {form === 'P60' && (
          <Field label="Tax year">
            <select className="input" value={taxYear} onChange={(x) => setTaxYear(x.target.value)}>{(years.length ? years : [taxYear]).map((y) => <option key={y}>{y}</option>)}</select>
          </Field>
        )}
        <div className="flex items-end"><button className="btn" disabled={!totals} onClick={() => window.print()}><Printer size={13} /> Print / save as PDF</button></div>
      </div>
      {e && form === 'P45' && !e.leaveDate && <div className="text-[12.5px] text-amber-800">Enter a leaving date for {e.name} in Employees to produce a P45.</div>}
      {e && totals && (form === 'P60' || e.leaveDate) && (
        <PrintArea>
          <div className="panel max-w-2xl p-4 text-[12.5px]">
            <div className="flex justify-between">
              <div>
                <div className="text-[18px] font-semibold">{form === 'P60' ? 'P60 End of Year Certificate' : 'P45 Details of employee leaving work'}</div>
                <div className="font-semibold text-red-700">TRAINING VERSION – not an HMRC form</div>
              </div>
              <div className="text-right">Tax year {year}<div>to 5 April {Number(year.slice(0, 4)) + 1}</div></div>
            </div>
            <table className="my-3 w-full">
              <tbody>
                {rows.map(([label, value]) => (
                  <tr key={label} className="border-b border-slate-200"><td className="py-1 pr-3 text-slate-600">{label}</td><td className="num py-1 text-right font-semibold">{value}</td></tr>
                ))}
              </tbody>
            </table>
            <div>Employer: <b>{company?.name}</b>, {company?.addressLine1}, {company?.town} {company?.postcode}</div>
            <div className="mt-2 text-[10.5px] text-slate-500">
              {form === 'P60' ? 'Keep this certificate: it shows the pay and tax for the year in this employment.' : 'Part 1A: keep for your records. Parts 2 and 3: give to your new employer.'} Produced by LedgerDesk UK for training – not for statutory filing.
            </div>
          </div>
        </PrintArea>
      )}
      {e && !totals && <div className="text-[12.5px] text-slate-500">{e.name} has not been paid in this tax year yet.</div>}
    </div>
  )
}
