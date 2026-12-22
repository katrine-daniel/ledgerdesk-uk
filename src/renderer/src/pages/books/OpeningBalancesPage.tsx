import { useState } from 'react'
import { CheckCircle2, Plus, Trash2, XCircle } from 'lucide-react'
import { sumPence, type Pence } from '@shared/money'
import { BeginnerNote, Confirm, Field, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { addDays } from '../../books/engine'
import { openingDate, openingStatus, postOpeningBank, postOpeningItems, postOpeningNominal, reservedAccounts } from '../../books/opening'
import type { BooksData } from '../../books/types'
import { AccountSelect, BankSelect, ContactSelect, DateInput, Figure, MoneyInput, NoCompany, ReportTable, SubTabs, money, ukDate, useBooks } from '../../books/ui'

type Step = 'nominal' | 'customers' | 'suppliers' | 'bank' | 'check'

export function OpeningBalancesPage() {
  const { data, ctx } = useBooks()
  const [step, setStep] = useState<Step>('nominal')
  if (!data || !ctx) return <NoCompany />
  const start = openingDate(ctx)
  const st = openingStatus(data, start)
  const tick = (done: boolean) => (done ? ' ✓' : '')
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Opening Balances" info="openingBalance" subtitle={`Bring in the figures from your previous system as at the books start date, ${ukDate(start)}`} />
      <SubTabs<Step>
        value={step}
        onChange={setStep}
        tabs={[
          { id: 'nominal', label: `1. Nominal balances${tick(st.nominal.length > 0)}` },
          { id: 'customers', label: `2. Customers${tick(st.customers.length > 0)}` },
          { id: 'suppliers', label: `3. Suppliers${tick(st.suppliers.length > 0)}` },
          { id: 'bank', label: `4. Bank${tick(st.banks.length > 0)}` },
          { id: 'check', label: '5. Check' }
        ]}
      />
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <BeginnerNote title="How opening balances work">
          When a business moves to new accounting software, its balances on the switch-over date are copied in from the old system's closing trial balance, aged debtors and aged creditors. Each figure is posted against <b>9999 Suspense</b>. Customers and suppliers are entered <b>invoice by invoice</b> (not as one total) so that later payments can be matched to them and the aged reports are right. When every step is done, suspense comes back to zero and the trial balance balances. Do not enter debtors, creditors or bank in step 1: they have their own steps.
        </BeginnerNote>
        <div className="mt-3">
          {step === 'nominal' && <NominalStep data={data} onDone={() => setStep('customers')} />}
          {step === 'customers' && <ItemsStep key="SI" data={data} kind="SI" onDone={() => setStep('suppliers')} />}
          {step === 'suppliers' && <ItemsStep key="PI" data={data} kind="PI" onDone={() => setStep('bank')} />}
          {step === 'bank' && <BankStep data={data} onDone={() => setStep('check')} />}
          {step === 'check' && <CheckStep data={data} start={start} />}
        </div>
      </div>
    </div>
  )
}

interface NLine { accountCode: string; debit: Pence | null; credit: Pence | null }

function NominalStep({ data, onDone }: { data: BooksData; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const reserved = reservedAccounts(data)
  const [lines, setLines] = useState<NLine[]>(Array.from({ length: 5 }, () => ({ accountCode: '', debit: null, credit: null })))
  const [confirm, setConfirm] = useState(false)
  const dr = sumPence(lines.map((l) => l.debit ?? 0))
  const cr = sumPence(lines.map((l) => l.credit ?? 0))
  const set = (i: number, patch: Partial<NLine>) => setLines((ls) => ls.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="space-y-3">
      <div className="text-[12.5px] text-slate-600">
        Copy each balance from the old trial balance: fixed assets, stock, VAT, loans, capital, retained profit and so on. Debits on the left, credits on the right. Any difference goes to suspense and should disappear once customers, suppliers and banks are in.
      </div>
      <div className="panel">
        <ReportTable
          head={['Account', 'Debit', 'Credit', '']}
          align={['l', 'r', 'r', 'l']}
          rows={lines.map((l, i) => [
            <AccountSelect key="a" data={data} value={l.accountCode} onChange={(v) => set(i, { accountCode: v })} filter={(a) => !reserved.has(a.code)} />,
            <MoneyInput key="d" value={l.debit} onChange={(v) => set(i, { debit: v, credit: v ? null : l.credit })} />,
            <MoneyInput key="c" value={l.credit} onChange={(v) => set(i, { credit: v, debit: v ? null : l.debit })} />,
            <button key="x" className="text-slate-400 hover:text-red-700" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button>
          ])}
          foot={['Totals (difference goes to 9999 Suspense)', money(dr), money(cr), '']}
        />
        <div className="border-t border-slate-200 p-2"><button className="btn" onClick={() => setLines((ls) => [...ls, { accountCode: '', debit: null, credit: null }])}><Plus size={13} /> Add line</button></div>
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onDone}>Skip to customers</button>
        <button className="btn btn-primary" disabled={!canWrite || (!dr && !cr)} onClick={() => setConfirm(true)}>Post nominal balances</button>
      </div>
      {confirm && (
        <Confirm
          title="Post nominal opening balances"
          confirmLabel="Post"
          message={`Post ${lines.filter((l) => l.accountCode && (l.debit || l.credit)).length} balances (debits ${money(dr)}, credits ${money(cr)})${dr !== cr ? `, with ${money(Math.abs(dr - cr))} to suspense` : ''}?`}
          onConfirm={async () => {
            setConfirm(false)
            if (!ctx) return
            const ok = await run(() => postOpeningNominal(ctx, lines.filter((l) => l.accountCode).map((l) => ({ accountCode: l.accountCode, debit: l.debit ?? 0, credit: l.credit ?? 0 }))).then((t) => t.number), 'Nominal opening balances posted')
            if (ok) { setLines(Array.from({ length: 5 }, () => ({ accountCode: '', debit: null, credit: null }))); onDone() }
          }}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  )
}

interface IRow { contactId: string; date: string; dueDate: string; reference: string; amount: Pence | null }

function ItemsStep({ data, kind, onDone }: { data: BooksData; kind: 'SI' | 'PI'; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const customer = kind === 'SI'
  const blank = (): IRow => ({ contactId: '', date: '', dueDate: '', reference: '', amount: null })
  const [rows, setRows] = useState<IRow[]>([blank(), blank(), blank()])
  const st = ctx ? openingStatus(data, openingDate(ctx)) : null
  const existing = customer ? st?.customers ?? [] : st?.suppliers ?? []
  const names = new Map(data.contacts.map((c) => [c.id, c.name]))
  const total = sumPence(rows.map((r) => r.amount ?? 0))
  const set = (i: number, patch: Partial<IRow>) => setRows((rs) => rs.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div className="space-y-3">
      <div className="text-[12.5px] text-slate-600">
        Enter each {customer ? 'invoice your customers still owe' : 'bill you still owe your suppliers'} at the start date, from the old aged {customer ? 'debtors' : 'creditors'} report. Use the original date and due date so the ageing is right, and the amount still unpaid (including VAT). Part-paid ones: enter only what is left. No VAT is posted again.
        {data.contacts.filter((c) => c.kind === (customer ? 'CUSTOMER' : 'SUPPLIER')).length === 0 && <b> Add your {customer ? 'customers' : 'suppliers'} first in the {customer ? 'Customers' : 'Suppliers'} screen.</b>}
      </div>
      <div className="panel">
        <ReportTable
          head={[customer ? 'Customer' : 'Supplier', 'Original date', 'Due date', customer ? 'Invoice no.' : "Supplier's ref", 'Unpaid amount', '']}
          align={['l', 'l', 'l', 'l', 'r', 'l']}
          rows={rows.map((r, i) => [
            <ContactSelect key="c" data={data} kind={customer ? 'CUSTOMER' : 'SUPPLIER'} value={r.contactId} onChange={(v) => set(i, { contactId: v })} />,
            <DateInput key="d" value={r.date} onChange={(v) => { const c = data.contacts.find((x) => x.id === r.contactId); set(i, { date: v, dueDate: r.dueDate || (v ? addDays(v, c?.paymentTermsDays ?? 30) : '') }) }} />,
            <DateInput key="u" value={r.dueDate} onChange={(v) => set(i, { dueDate: v })} />,
            <input key="r" className="input" value={r.reference} onChange={(e) => set(i, { reference: e.target.value })} />,
            <MoneyInput key="a" value={r.amount} onChange={(v) => set(i, { amount: v })} />,
            <button key="x" className="text-slate-400 hover:text-red-700" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button>
          ])}
          foot={['', '', '', 'Total', money(total), '']}
        />
        <div className="border-t border-slate-200 p-2"><button className="btn" onClick={() => setRows((rs) => [...rs, blank()])}><Plus size={13} /> Add line</button></div>
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onDone}>Next step</button>
        <button
          className="btn btn-primary"
          disabled={!canWrite || !total}
          onClick={async () => {
            if (!ctx) return
            const ok = await run(() => postOpeningItems(ctx, kind, rows.filter((r) => r.contactId || r.amount).map((r) => ({ ...r, amount: r.amount ?? 0 }))).then((x) => x.length), `${customer ? 'Customer' : 'Supplier'} opening balances posted`)
            if (ok) setRows([blank(), blank(), blank()])
          }}
        >
          Post {customer ? 'customer' : 'supplier'} balances
        </button>
      </div>
      {existing.length > 0 && (
        <div className="panel">
          <div className="panel-title">Already entered</div>
          <ReportTable
            head={['Number', customer ? 'Customer' : 'Supplier', 'Original date', 'Due', 'Reference', 'Amount']}
            align={['l', 'l', 'l', 'l', 'l', 'r']}
            rows={existing.map((i) => [i.number, names.get(i.contactId) ?? '', ukDate(i.date), ukDate(i.dueDate), i.reference, money(i.gross)])}
            foot={['', '', '', '', 'Total', money(sumPence(existing.map((i) => i.gross)))]}
          />
          <div className="p-2 text-[12px] text-slate-500">A wrong one can be voided from {customer ? 'Sales & Invoicing' : 'Purchases'} like any other {customer ? 'invoice' : 'bill'}.</div>
        </div>
      )}
    </div>
  )
}

function BankStep({ data, onDone }: { data: BooksData; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [bankCode, setBankCode] = useState(data.accounts.find((a) => a.group === 'BANK')?.code ?? '')
  const [amount, setAmount] = useState<Pence | null>(null)
  const st = ctx ? openingStatus(data, openingDate(ctx)) : null
  return (
    <div className="space-y-3">
      <div className="text-[12.5px] text-slate-600">Enter each bank account's balance at the start date from the bank statement (or the old system's reconciled balance). Use a minus sign if the account was overdrawn.</div>
      <div className="panel grid max-w-xl grid-cols-2 gap-3 p-3">
        <Field label="Bank account" required><BankSelect data={data} value={bankCode} onChange={setBankCode} /></Field>
        <Field label="Balance" required hint="Minus for overdrawn"><MoneyInput value={amount} onChange={setAmount} allowNegative /></Field>
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onDone}>Go to check</button>
        <button className="btn btn-primary" disabled={!canWrite || !amount} onClick={async () => { if (!ctx || !amount) return; if (await run(() => postOpeningBank(ctx, bankCode, amount).then((t) => t.number), 'Bank opening balance posted')) setAmount(null) }}>Post bank balance</button>
      </div>
      {st && st.banks.length > 0 && (
        <div className="panel">
          <div className="panel-title">Already entered</div>
          <ReportTable head={['Txn', 'Bank', 'Amount']} align={['l', 'l', 'r']} rows={st.banks.map((t) => { const l = t.lines.find((x) => data.accounts.find((a) => a.code === x.accountCode)?.group === 'BANK')!; return [String(t.number), l.accountCode, money(l.debit - l.credit)] })} />
        </div>
      )}
    </div>
  )
}

function CheckStep({ data, start }: { data: BooksData; start: string }) {
  const st = openingStatus(data, start)
  const balanced = st.tbDebit === st.tbCredit
  const clear = st.suspense === 0
  const Row = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => (
    <div className="flex items-center gap-2 text-[13px]">{ok ? <CheckCircle2 size={16} className="text-emerald-600" /> : <XCircle size={16} className="text-red-600" />}{children}</div>
  )
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-3">
        <Figure label="Suspense (9999) balance" value={money(st.suspense)} tone={clear ? 'green' : 'red'} />
        <Figure label={`Trial balance debits at ${ukDate(start)}`} value={money(st.tbDebit)} />
        <Figure label="Trial balance credits" value={money(st.tbCredit)} />
        <Figure label="Opening entries posted" value={String(st.txns.length)} />
      </div>
      <div className="panel space-y-2 p-3">
        <Row ok={st.nominal.length > 0}>Nominal balances entered</Row>
        <Row ok={st.customers.length > 0}>Customer unpaid invoices entered ({st.customers.length}, {money(sumPence(st.customers.map((i) => i.gross)))})</Row>
        <Row ok={st.suppliers.length > 0}>Supplier unpaid bills entered ({st.suppliers.length}, {money(sumPence(st.suppliers.map((i) => i.gross)))})</Row>
        <Row ok={st.banks.length > 0}>Bank balances entered ({st.banks.length})</Row>
        <Row ok={balanced}>Trial balance balances: debits {money(st.tbDebit)} = credits {money(st.tbCredit)}</Row>
        <Row ok={clear}>Suspense account is clear{clear ? '' : `: ${money(Math.abs(st.suspense))} ${st.suspense > 0 ? 'debit' : 'credit'} still to explain`}</Row>
      </div>
      <BeginnerNote title="If suspense is not zero">
        {clear
          ? 'Everything agrees with the old trial balance. You can now start entering new transactions.'
          : 'A debit on suspense means more debits than credits were entered (for example a missing loan, capital or supplier balance); a credit means a missing asset, customer or bank balance. Compare each figure with the old trial balance. Wrong nominal or bank entries can be reversed from the Nominal Ledger, and wrong invoices or bills voided.'}
      </BeginnerNote>
    </div>
  )
}
