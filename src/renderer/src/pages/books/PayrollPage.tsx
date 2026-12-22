import { useState } from 'react'
import { Plus, Printer } from 'lucide-react'
import { sumPence } from '@shared/money'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { runPayroll, saveEmployee } from '../../books/engine'
import { calculatePayslip, taxPeriodFor } from '../../books/payroll'
import type { BooksData, Employee, PayRun, Payslip } from '../../books/types'
import { DateInput, MoneyInput, NoCompany, ReportTable, SubTabs, money, today, ukDate, useBooks } from '../../books/ui'
import { PrintArea } from './print'

type Tab = 'employees' | 'run' | 'history'

const blankEmployee = (): Employee => ({ id: '', code: '', name: '', niNumber: '', taxCode: '1257L', annualSalary: 0, pensionOptIn: true, startDate: today(), active: true })

export function PayrollPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('employees')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Payroll (Training)" subtitle="Practise monthly payroll: PAYE, National Insurance, pensions and payslips" />
      <div className="border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-[12px] text-amber-900">
        Training payroll only. Calculations are simplified (England/NI tax bands, NI category A, monthly pay, auto-enrolment on qualifying earnings) and must not be used to pay real employees.
      </div>
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'employees', label: 'Employees' }, { id: 'run', label: 'Run payroll' }, { id: 'history', label: 'Pay runs and payslips' }]} />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'employees' && <Employees data={data} />}
        {tab === 'run' && <RunPayroll data={data} onDone={() => setTab('history')} />}
        {tab === 'history' && <History data={data} />}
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
      <BeginnerNote>Add each employee with their tax code (from their P45 or HMRC; 1257L is the usual code) and annual salary. LedgerDesk pays one twelfth of the salary each month.</BeginnerNote>
      <button className="btn btn-primary" disabled={!canWrite} onClick={() => setEditing(blankEmployee())}><Plus size={13} /> Add employee</button>
      <div className="panel">
        <ReportTable
          head={['Ref', 'Name', 'NI number', 'Tax code', 'Annual salary', 'Pension', 'Start date', 'Status', '']}
          align={['l', 'l', 'l', 'l', 'r', 'l', 'l', 'l', 'l']}
          rows={data.employees.map((e) => [e.code, e.name, e.niNumber, e.taxCode, money(e.annualSalary), e.pensionOptIn ? 'Enrolled' : 'Opted out', ukDate(e.startDate), e.active ? <Badge key="s" tone="green">Active</Badge> : <Badge key="s" tone="slate">Left</Badge>, <button key="e" className="btn" disabled={!canWrite} onClick={() => setEditing(e)}>Edit</button>])}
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
    <Modal title={initial.id ? `Edit ${initial.name}` : 'Add employee'} onClose={onClose} width={560} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={() => onSave(e)}>Save</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Employee reference" required><input className="input uppercase" value={e.code} onChange={(x) => set('code', x.target.value.toUpperCase())} autoFocus /></Field>
        <Field label="Full name" required><input className="input" value={e.name} onChange={(x) => set('name', x.target.value)} /></Field>
        <Field label="National Insurance number" hint="e.g. QQ123456C (QQ numbers are for examples)"><input className="input uppercase" value={e.niNumber} onChange={(x) => set('niNumber', x.target.value.toUpperCase())} /></Field>
        <Field label="Tax code" required hint="1257L, BR, 0T, K100; add M1 for non-cumulative"><input className="input uppercase" value={e.taxCode} onChange={(x) => set('taxCode', x.target.value.toUpperCase())} /></Field>
        <Field label="Annual salary" required><MoneyInput value={e.annualSalary || null} onChange={(v) => set('annualSalary', v ?? 0)} /></Field>
        <Field label="Start date"><DateInput value={e.startDate} onChange={(v) => set('startDate', v)} /></Field>
        <label className="flex items-center gap-1.5 text-[12.5px]"><input type="checkbox" checked={e.pensionOptIn} onChange={(x) => set('pensionOptIn', x.target.checked)} /> Workplace pension (5% employee, 3% employer)</label>
        <label className="flex items-center gap-1.5 text-[12.5px]"><input type="checkbox" checked={!e.active} onChange={(x) => set('active', !x.target.checked)} /> Has left</label>
      </div>
    </Modal>
  )
}

function RunPayroll({ data, onDone }: { data: BooksData; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [payDate, setPayDate] = useState(today())
  const { taxYear, taxMonth } = taxPeriodFor(payDate)
  const employees = data.employees.filter((e) => e.active && e.startDate <= payDate)
  let preview: Payslip[] = []
  let error = ''
  try {
    preview = employees.map((e) => calculatePayslip(e, taxMonth, data.payRuns.filter((r) => r.taxYear === taxYear && r.taxMonth < taxMonth).flatMap((r) => r.payslips.filter((p) => p.employeeId === e.id))))
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
  }
  const done = data.payRuns.some((r) => r.taxYear === taxYear && r.taxMonth === taxMonth)
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Running payroll">
        Choose the pay date. LedgerDesk works out the tax month and each employee's tax, NI and pension, then posts the wages journal: gross pay and employer costs as expenses; tax and NI owed to HMRC (2200), pensions owed (2220) and net pay owed to staff (2210). Pay the staff and HMRC afterwards with Bank payments to those accounts.
      </BeginnerNote>
      <div className="flex items-end gap-3">
        <Field label="Pay date"><DateInput value={payDate} onChange={setPayDate} /></Field>
        <div className="pb-1 text-[12.5px]">Tax year <b>{taxYear}</b>, month <b>{taxMonth}</b>{done && <span className="ml-2 text-red-700">already paid</span>}</div>
        <button className="btn btn-primary ml-auto" disabled={!canWrite || done || !preview.length || !!error} onClick={async () => { if (ctx && (await run(() => runPayroll(ctx, payDate), 'Payroll posted'))) onDone() }}>Post payroll</button>
      </div>
      {error && <div className="text-[12.5px] text-red-700">{error}</div>}
      <PayslipTable slips={preview} />
    </div>
  )
}

function PayslipTable({ slips }: { slips: Payslip[] }) {
  const t = (k: keyof Payslip) => money(sumPence(slips.map((s) => s[k] as number)))
  return (
    <div className="panel">
      <ReportTable
        head={['Employee', 'Tax code', 'Gross', 'PAYE tax', 'Employee NI', 'Employee pension', 'Net pay', 'Employer NI', 'Employer pension']}
        align={['l', 'l', 'r', 'r', 'r', 'r', 'r', 'r', 'r']}
        rows={slips.map((s) => [s.name, s.taxCode, money(s.gross), money(s.tax), money(s.employeeNi), money(s.employeePension), money(s.net), money(s.employerNi), money(s.employerPension)])}
        foot={['Totals', '', t('gross'), t('tax'), t('employeeNi'), t('employeePension'), t('net'), t('employerNi'), t('employerPension')]}
      />
    </div>
  )
}

function History({ data }: { data: BooksData }) {
  const { company } = useApp()
  const [slip, setSlip] = useState<{ run: PayRun; slip: Payslip } | null>(null)
  const runs = [...data.payRuns].sort((a, b) => b.payDate.localeCompare(a.payDate))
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
            rows={r.payslips.map((s) => [s.name, money(s.gross), money(s.tax + s.employeeNi + s.employeePension), money(s.net), <button key="p" className="btn" onClick={() => setSlip({ run: r, slip: s })}>Payslip</button>])}
          />
        </div>
      ))}
      {!runs.length && <div className="text-[12.5px] text-slate-500">No payroll has been run yet.</div>}
      {slip && (
        <Modal title={`Payslip – ${slip.slip.name}`} onClose={() => setSlip(null)} width={520} footer={<button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button>}>
          <PrintArea>
            <div className="mb-2 flex justify-between text-[12.5px]">
              <div><b>{company?.name}</b><div>TRAINING PAYSLIP – not a real payslip</div></div>
              <div className="text-right">Pay date {ukDate(slip.run.payDate)}<div>Tax year {slip.run.taxYear}, month {slip.run.taxMonth}</div><div>Tax code {slip.slip.taxCode}</div></div>
            </div>
            <ReportTable
              head={['', 'Amount']}
              align={['l', 'r']}
              rows={[
                ['Basic pay', money(slip.slip.gross)],
                ['PAYE income tax', `-${money(slip.slip.tax)}`],
                ['National Insurance', `-${money(slip.slip.employeeNi)}`],
                ['Pension contribution', `-${money(slip.slip.employeePension)}`]
              ]}
              foot={['Net pay', money(slip.slip.net)]}
            />
            <div className="mt-2 text-[11.5px] text-slate-500">Employer costs (not deducted): NI {money(slip.slip.employerNi)}, pension {money(slip.slip.employerPension)}.</div>
          </PrintArea>
        </Modal>
      )}
    </div>
  )
}
