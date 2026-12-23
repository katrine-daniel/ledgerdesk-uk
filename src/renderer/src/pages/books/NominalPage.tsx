import { useMemo, useState } from 'react'
import { Plus, RotateCcw, Trash2 } from 'lucide-react'
import { sumPence, type Pence } from '@shared/money'
import { DataTable } from '../../components/DataTable'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { postJournal, reverseTxn, saveAccount, setAccountActive } from '../../books/engine'
import { accountActivity, accountBalance } from '../../books/reports'
import type { Department, Account, AccountGroup, AccountType, BooksData, Txn } from '../../books/types'
import { saveDepartment, setDepartmentActive } from '../../books/departments'
import { AccountSelect, DateInput, DepartmentSelect, MoneyInput, NoCompany, ReportTable, SubTabs, money, moneyOrBlank, today, ukDate, useBooks, yearRange } from '../../books/ui'

const GROUPS: { group: AccountGroup; type: AccountType; label: string }[] = [
  { group: 'FIXED_ASSET', type: 'ASSET', label: 'Fixed asset' },
  { group: 'CURRENT_ASSET', type: 'ASSET', label: 'Current asset' },
  { group: 'BANK', type: 'ASSET', label: 'Bank or cash' },
  { group: 'CURRENT_LIABILITY', type: 'LIABILITY', label: 'Current liability' },
  { group: 'LONG_TERM_LIABILITY', type: 'LIABILITY', label: 'Long-term liability' },
  { group: 'EQUITY', type: 'EQUITY', label: 'Capital and reserves' },
  { group: 'SALES', type: 'INCOME', label: 'Sales' },
  { group: 'OTHER_INCOME', type: 'INCOME', label: 'Other income' },
  { group: 'COST_OF_SALES', type: 'EXPENSE', label: 'Cost of sales' },
  { group: 'OVERHEAD', type: 'EXPENSE', label: 'Overhead' }
]
export const groupLabel = (g: AccountGroup) => GROUPS.find((x) => x.group === g)?.label ?? g

export const TXN_LABELS: Record<Txn['type'], string> = {
  JOURNAL: 'Journal',
  SALES_INVOICE: 'Sales invoice',
  SALES_CREDIT: 'Sales credit',
  CUSTOMER_RECEIPT: 'Customer receipt',
  CUSTOMER_REFUND: 'Customer refund',
  PURCHASE_BILL: 'Supplier bill',
  PURCHASE_CREDIT: 'Supplier credit',
  SUPPLIER_PAYMENT: 'Supplier payment',
  SUPPLIER_REFUND: 'Supplier refund',
  BANK_PAYMENT: 'Bank payment',
  BANK_RECEIPT: 'Bank receipt',
  BANK_TRANSFER: 'Bank transfer',
  VAT_SETTLEMENT: 'VAT return',
  DEPRECIATION: 'Depreciation',
  ASSET_DISPOSAL: 'Asset disposal',
  PAYROLL: 'Payroll',
  ACCRUAL: 'Accrual',
  PREPAYMENT: 'Prepayment',
  YEAR_END: 'Year end',
  REVERSAL: 'Reversal',
  STOCK_JOURNAL: 'Stock journal',
  OPENING_BALANCE: 'Opening balance',
  BAD_DEBT_RELIEF: 'VAT bad debt relief'
}

type Tab = 'chart' | 'journal' | 'txns' | 'activity' | 'departments'

export function NominalPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('chart')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Nominal Ledger" subtitle="Chart of accounts, journals and every posted transaction (double entry: debits always equal credits)" />
      <SubTabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'chart', label: 'Chart of accounts' },
          { id: 'journal', label: 'New journal' },
          { id: 'txns', label: 'Transactions' },
          { id: 'activity', label: 'Account activity' },
          { id: 'departments', label: 'Departments' }
        ]}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'chart' && <ChartOfAccounts data={data} />}
        {tab === 'journal' && <JournalForm data={data} onPosted={() => setTab('txns')} />}
        {tab === 'txns' && <TransactionList data={data} />}
        {tab === 'activity' && <AccountActivity data={data} />}
        {tab === 'departments' && <Departments data={data} />}
      </div>
    </div>
  )
}

function ChartOfAccounts({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canManage = useCan('manage')
  const [editing, setEditing] = useState<{ account: Account; isNew: boolean } | null>(null)
  const [selected, setSelected] = useState<Account | null>(null)
  const rows = data.accounts.map((a) => ({ ...a, balance: accountBalance(data, a.code) }))
  return (
    <div className="flex h-full flex-col p-3">
      <BeginnerNote title="Chart of accounts">
        Every amount the business records goes to one of these accounts. Assets and expenses normally have a <b>debit</b> balance; liabilities, capital and income normally have a <b>credit</b> balance. Accounts marked <i>system</i> are used automatically (for example Trade debtors when you raise a sales invoice).
      </BeginnerNote>
      <div className="my-2 flex gap-1.5">
        <button className="btn btn-primary" disabled={!canManage} onClick={() => setEditing({ isNew: true, account: { code: '', name: '', type: 'EXPENSE', group: 'OVERHEAD', active: true } })}>
          <Plus size={13} /> New account
        </button>
        <button className="btn" disabled={!canManage || !selected} onClick={() => selected && setEditing({ isNew: false, account: selected })}>Edit</button>
        <button className="btn" disabled={!canManage || !selected} onClick={() => selected && ctx && run(() => setAccountActive(ctx, selected.code, !selected.active), selected.active ? 'Account made inactive' : 'Account re-activated')}>
          {selected && !selected.active ? 'Re-activate' : 'Make inactive'}
        </button>
        {!canManage && <span className="self-center text-[12px] text-slate-500">Only Administrators and Accountants can change the chart of accounts.</span>}
      </div>
      <div className="min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(a) => a.code}
          onSelect={setSelected}
          onOpen={(a) => canManage && setEditing({ isNew: false, account: a })}
          columns={[
            { key: 'code', header: 'Code', width: 70, value: (a) => a.code },
            { key: 'name', header: 'Name', width: 330, value: (a) => a.name, render: (a) => <span className={a.active ? '' : 'text-slate-400 line-through'}>{a.name}</span> },
            { key: 'group', header: 'Category', width: 150, value: (a) => groupLabel(a.group) },
            { key: 'dr', header: 'Debit', width: 110, align: 'right', value: (a) => (a.balance > 0 ? a.balance : 0), render: (a) => (a.balance > 0 ? money(a.balance) : '') },
            { key: 'cr', header: 'Credit', width: 110, align: 'right', value: (a) => (a.balance < 0 ? -a.balance : 0), render: (a) => (a.balance < 0 ? money(-a.balance) : '') },
            { key: 'flags', header: '', width: 120, value: (a) => a.system ?? '', render: (a) => <span className="flex gap-1">{a.system && <Badge tone="purple">System</Badge>}{!a.active && <Badge tone="slate">Inactive</Badge>}</span> }
          ]}
        />
      </div>
      {editing && ctx && <AccountForm initial={editing.account} isNew={editing.isNew} onClose={() => setEditing(null)} onSave={async (a) => { if (await run(() => saveAccount(ctx, a, editing.isNew).then(() => true), 'Account saved')) setEditing(null) }} />}
    </div>
  )
}

function AccountForm({ initial, isNew, onClose, onSave }: { initial: Account; isNew: boolean; onClose: () => void; onSave: (a: Account) => void }) {
  const [a, setA] = useState(initial)
  return (
    <Modal
      title={isNew ? 'New nominal account' : `Edit account ${a.code}`}
      onClose={onClose}
      width={460}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => onSave(a)}>Save</button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Code" required hint="4 digits. Keep related accounts together, e.g. overheads 6000–6999.">
          <input className="input" value={a.code} disabled={!isNew} maxLength={4} onChange={(e) => setA({ ...a, code: e.target.value.replace(/\D/g, '') })} autoFocus={isNew} />
        </Field>
        <Field label="Name" required>
          <input className="input" value={a.name} onChange={(e) => setA({ ...a, name: e.target.value })} />
        </Field>
        <Field label="Category" required hint="Decides where the account appears in the Profit and Loss or Balance Sheet.">
          <select className="input" value={a.group} disabled={!!a.system} onChange={(e) => { const g = GROUPS.find((x) => x.group === e.target.value)!; setA({ ...a, group: g.group, type: g.type }) }}>
            {GROUPS.map((g) => <option key={g.group} value={g.group}>{g.label}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  )
}

interface JLine {
  accountCode: string
  description: string
  debit: Pence | null
  credit: Pence | null
  departmentCode?: string
}

const blankLine = (): JLine => ({ accountCode: '', description: '', debit: null, credit: null })

function JournalForm({ data, onPosted }: { data: BooksData; onPosted: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [date, setDate] = useState(today())
  const [reference, setReference] = useState('')
  const [description, setDescription] = useState('')
  const [lines, setLines] = useState<JLine[]>([blankLine(), blankLine()])
  const depts = data.departments.some((x) => x.active)
  const dr = sumPence(lines.map((l) => l.debit ?? 0))
  const cr = sumPence(lines.map((l) => l.credit ?? 0))
  const set = (i: number, patch: Partial<JLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  const postIt = async () => {
    if (!ctx) return
    const ok = await run(
      () => postJournal(ctx, { date, reference, description, lines: lines.filter((l) => l.accountCode).map((l) => ({ accountCode: l.accountCode, description: l.description, debit: l.debit ?? 0, credit: l.credit ?? 0, departmentCode: l.departmentCode || undefined })) }),
      'Journal posted'
    )
    if (ok) {
      setLines([blankLine(), blankLine()])
      setDescription('')
      setReference('')
      onPosted()
    }
  }
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Journal entry">
        A journal moves amounts between accounts when no other screen fits, for example correcting a posting to the wrong account or recording opening balances. Each line is either a debit or a credit, and the totals must match before you can post. Example: to move £50 of stationery wrongly posted to Sundry expenses, debit 6200 Stationery £50 and credit 6990 Sundry £50.
      </BeginnerNote>
      <div className="panel grid grid-cols-[160px_160px_1fr] gap-3 p-3">
        <Field label="Date" required><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Reference"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. JNL01" /></Field>
        <Field label="Description" required><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Why is this journal needed?" /></Field>
      </div>
      <div className="panel">
        <table className="w-full text-[12.5px]">
          <thead className="bg-slate-100 text-slate-600">
            <tr>
              <th className="w-[38%] px-2 py-1 text-left">Account</th>
              <th className="px-2 py-1 text-left">Line detail</th>
              {depts && <th className="w-32 px-2 py-1 text-left">Department</th>}
              <th className="w-32 px-2 py-1 text-right">Debit</th>
              <th className="w-32 px-2 py-1 text-right">Credit</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="px-1 py-0.5"><AccountSelect data={data} value={l.accountCode} onChange={(v) => set(i, { accountCode: v })} /></td>
                <td className="px-1 py-0.5"><input className="input" value={l.description} onChange={(e) => set(i, { description: e.target.value })} /></td>
                {depts && <td className="px-1 py-0.5"><DepartmentSelect data={data} value={l.departmentCode ?? ''} onChange={(v) => set(i, { departmentCode: v })} /></td>}
                <td className="px-1 py-0.5"><MoneyInput value={l.debit} onChange={(v) => set(i, { debit: v, credit: v ? null : l.credit })} /></td>
                <td className="px-1 py-0.5"><MoneyInput value={l.credit} onChange={(v) => set(i, { credit: v, debit: v ? null : l.debit })} /></td>
                <td className="px-1 text-center">
                  <button className="text-slate-400 hover:text-red-700 disabled:opacity-30" disabled={lines.length <= 2} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-300 font-semibold">
              <td className="px-2 py-1"><button className="btn" onClick={() => setLines((ls) => [...ls, blankLine()])}><Plus size={13} /> Add line</button></td>
              {depts && <td />}
              <td className="px-2 text-right">Totals</td>
              <td className="num px-2 text-right">{money(dr)}</td>
              <td className="num px-2 text-right">{money(cr)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex items-center justify-end gap-3">
        <span className={`text-[12.5px] ${dr === cr && dr > 0 ? 'text-emerald-700' : 'text-red-700'}`}>{dr === cr ? (dr > 0 ? 'Balanced' : 'Enter amounts') : `Out of balance by ${money(Math.abs(dr - cr))}`}</span>
        <button className="btn btn-primary" disabled={!canWrite || dr !== cr || dr === 0} onClick={postIt}>Post journal</button>
      </div>
    </div>
  )
}

export function TxnDetail({ data, txn, onClose }: { data: BooksData; txn: Txn; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [revDate, setRevDate] = useState(today())
  const name = (code: string) => data.accounts.find((a) => a.code === code)?.name ?? ''
  const reversible = ['JOURNAL', 'BANK_PAYMENT', 'BANK_RECEIPT', 'BANK_TRANSFER', 'ACCRUAL', 'PREPAYMENT'].includes(txn.type) && !txn.reversedById && !txn.reversesId
  return (
    <Modal title={`Transaction ${txn.number} – ${TXN_LABELS[txn.type]}`} onClose={onClose} width={720}>
      <div className="mb-2 grid grid-cols-3 gap-2 text-[12.5px]">
        <div><b>Date:</b> {ukDate(txn.date)}</div>
        <div><b>Reference:</b> {txn.reference || '—'}</div>
        <div><b>Entered by:</b> {txn.createdBy}</div>
        <div className="col-span-3"><b>Description:</b> {txn.description}</div>
        {txn.reversedById && <div className="col-span-3 text-amber-800">Reversed by transaction {data.txns.find((t) => t.id === txn.reversedById)?.number}</div>}
        {txn.reversesId && <div className="col-span-3 text-amber-800">Reverses transaction {data.txns.find((t) => t.id === txn.reversesId)?.number}</div>}
      </div>
      <ReportTable
        head={['Account', 'Detail', 'Debit', 'Credit']}
        align={['l', 'l', 'r', 'r']}
        rows={txn.lines.map((l) => [`${l.accountCode} ${name(l.accountCode)}`, l.description ?? '', moneyOrBlank(l.debit), moneyOrBlank(l.credit)])}
        foot={['', 'Totals', money(sumPence(txn.lines.map((l) => l.debit))), money(sumPence(txn.lines.map((l) => l.credit)))]}
      />
      {reversible && (
        <div className="mt-3 flex items-end justify-end gap-2 border-t border-slate-200 pt-3">
          <Field label="Reversal date"><DateInput value={revDate} onChange={setRevDate} /></Field>
          <button className="btn" disabled={!canWrite} onClick={async () => { if (ctx && (await run(() => reverseTxn(ctx, txn.id, revDate).then(() => true), 'Transaction reversed'))) onClose() }}>
            <RotateCcw size={13} /> Reverse transaction
          </button>
        </div>
      )}
    </Modal>
  )
}

function TransactionList({ data }: { data: BooksData }) {
  const [open, setOpen] = useState<Txn | null>(null)
  const [type, setType] = useState('')
  const rows = useMemo(() => [...data.txns].filter((t) => !type || t.type === type).sort((a, b) => b.number - a.number), [data.txns, type])
  return (
    <div className="flex h-full flex-col p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[12px] text-slate-600">Show</span>
        <select className="input w-56" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All transaction types</option>
          {Object.entries(TXN_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <span className="text-[12px] text-slate-500">Double-click a transaction to see its debits and credits{' '}or to reverse a journal or bank entry.</span>
      </div>
      <div className="min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(t) => t.id}
          onOpen={setOpen}
          emptyText="No transactions yet. Raise an invoice, record a bank payment or post a journal."
          columns={[
            { key: 'no', header: 'No.', width: 60, align: 'right', value: (t) => t.number },
            { key: 'date', header: 'Date', width: 95, value: (t) => t.date, render: (t) => ukDate(t.date) },
            { key: 'type', header: 'Type', width: 130, value: (t) => TXN_LABELS[t.type] },
            { key: 'ref', header: 'Reference', width: 120, value: (t) => t.reference },
            { key: 'desc', header: 'Description', width: 330, value: (t) => t.description },
            { key: 'amt', header: 'Amount', width: 110, align: 'right', value: (t) => sumPence(t.lines.map((l) => l.debit)), render: (t) => money(sumPence(t.lines.map((l) => l.debit))) },
            { key: 'st', header: '', width: 90, value: (t) => (t.reversedById ? 'Reversed' : ''), render: (t) => (t.reversedById ? <Badge tone="amber">Reversed</Badge> : null) }
          ]}
        />
      </div>
      {open && <TxnDetail data={data} txn={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

function AccountActivity({ data }: { data: BooksData }) {
  const { company } = useApp()
  const def = yearRange(company?.financialYearStartMonth ?? 4)
  const [code, setCode] = useState(data.accounts.find((a) => a.group === 'BANK')?.code ?? '')
  const [from, setFrom] = useState(def.from)
  const [to, setTo] = useState(def.to)
  const [open, setOpen] = useState<Txn | null>(null)
  const act = code ? accountActivity(data, code, from, to) : null
  return (
    <div className="space-y-2 p-3">
      <div className="panel flex flex-wrap items-end gap-3 p-3">
        <Field label="Account" className="w-96"><AccountSelect data={data} value={code} onChange={setCode} /></Field>
        <Field label="From"><DateInput value={from} onChange={setFrom} /></Field>
        <Field label="To"><DateInput value={to} onChange={setTo} /></Field>
      </div>
      {act && (
        <div className="panel">
          <ReportTable
            head={['Date', 'No.', 'Type', 'Reference', 'Description', 'Debit', 'Credit', 'Balance']}
            align={['l', 'r', 'l', 'l', 'l', 'r', 'r', 'r']}
            rows={[
              [ukDate(from), '', '', '', 'Opening balance', '', '', money(act.opening)],
              ...act.rows.map((r) => [
                ukDate(r.txn.date),
                <button key="n" className="text-accent-700 underline" onClick={() => setOpen(r.txn)}>{r.txn.number}</button>,
                TXN_LABELS[r.txn.type],
                r.txn.reference,
                r.description,
                moneyOrBlank(r.debit),
                moneyOrBlank(r.credit),
                money(r.balance)
              ])
            ]}
            foot={['', '', '', '', 'Closing balance (debit positive)', money(sumPence(act.rows.map((r) => r.debit))), money(sumPence(act.rows.map((r) => r.credit))), money(act.closing)]}
          />
        </div>
      )}
      {open && <TxnDetail data={data} txn={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

export function Departments({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canManage = useCan('manage')
  const [editing, setEditing] = useState<{ dept: Department; isNew: boolean } | null>(null)
  const [selected, setSelected] = useState<Department | null>(null)
  const current = selected ? data.departments.find((x) => x.code === selected.code) ?? null : null
  const used = (code: string) => data.txns.reduce((n, t) => n + t.lines.filter((l) => l.departmentCode === code).length, 0)
  return (
    <div className="flex h-full flex-col p-3">
      <BeginnerNote title="Departments (cost centres)">
        A department is an optional label on a transaction line, for example RETAIL, ONLINE or INSTALL, so you can see the profit or loss of each part of the business. Once at least one department exists, a Department column appears on invoices, bills, credit notes, bank entries, journals and recurring entries. Leave it blank for lines that belong to the whole business. Run the Profit and Loss or Budget vs Actual report for one department from Reports. You can also manage departments in Settings, and import them from a CSV file in Backup & Import.
      </BeginnerNote>
      <div className="my-2 flex gap-1.5">
        <button className="btn btn-primary" disabled={!canManage} onClick={() => setEditing({ isNew: true, dept: { code: '', name: '', active: true } })}><Plus size={13} /> New department</button>
        <button className="btn" disabled={!canManage || !current} onClick={() => current && setEditing({ isNew: false, dept: current })}>Edit</button>
        <button className="btn" disabled={!canManage || !current} onClick={() => current && ctx && run(() => setDepartmentActive(ctx, current.code, !current.active), current.active ? 'Department made inactive' : 'Department re-activated')}>{current && !current.active ? 'Re-activate' : 'Make inactive'}</button>
        {!canManage && <span className="self-center text-[12px] text-slate-500">Only Administrators and Accountants can change departments.</span>}
      </div>
      <div className="min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={data.departments}
          rowKey={(x) => x.code}
          onSelect={setSelected}
          onOpen={(x) => canManage && setEditing({ isNew: false, dept: x })}
          emptyText="No departments yet. They are optional: add some if you want profit and loss by part of the business."
          columns={[
            { key: 'code', header: 'Code', width: 110, value: (x) => x.code },
            { key: 'name', header: 'Name', width: 280, value: (x) => x.name, render: (x) => <span className={x.active ? '' : 'text-slate-400 line-through'}>{x.name}</span> },
            { key: 'used', header: 'Lines posted', width: 110, align: 'right', value: (x) => used(x.code) },
            { key: 'st', header: '', width: 100, value: (x) => (x.active ? 1 : 0), render: (x) => (x.active ? null : <Badge tone="slate">Inactive</Badge>) }
          ]}
        />
      </div>
      {editing && ctx && <DepartmentForm initial={editing.dept} isNew={editing.isNew} onClose={() => setEditing(null)} onSave={async (x) => { if (await run(() => saveDepartment(ctx, x, editing.isNew).then(() => true), 'Department saved')) setEditing(null) }} />}
    </div>
  )
}

function DepartmentForm({ initial, isNew, onClose, onSave }: { initial: Department; isNew: boolean; onClose: () => void; onSave: (d: Department) => void }) {
  const [x, setX] = useState(initial)
  return (
    <Modal title={isNew ? 'New department' : `Edit department ${x.code}`} onClose={onClose} width={420} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={() => onSave(x)}>Save</button></>}>
      <div className="grid gap-3">
        <Field label="Code" required hint="Up to 10 letters or numbers, e.g. RETAIL"><input className="input" value={x.code} disabled={!isNew} maxLength={10} onChange={(e) => setX({ ...x, code: e.target.value.toUpperCase() })} autoFocus={isNew} /></Field>
        <Field label="Name" required><input className="input" value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} /></Field>
      </div>
    </Modal>
  )
}
