import { useMemo, useRef, useState } from 'react'
import { Link2, Plus, Trash2, Unlink, Upload } from 'lucide-react'
import { applyBasisPoints, parsePounds, sumPence, type Pence } from '@shared/money'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { addStatementLines, bankAccounts, bankEntry, bankMovement, bankTransfer, deleteStatementLine, matchStatementLine, reconcile, reconciledBalance, vatRate } from '../../books/engine'
import { accountBalance } from '../../books/reports'
import type { BooksData, StatementLine, Txn } from '../../books/types'
import { AccountSelect, BankSelect, DepartmentSelect, DateInput, Figure, MoneyInput, NoCompany, ReportTable, SubTabs, VatSelect, money, today, ukDate, useBooks } from '../../books/ui'
import { TXN_LABELS, TxnDetail } from './NominalPage'

type Tab = 'accounts' | 'payment' | 'receipt' | 'transfer' | 'statement' | 'reconcile'

export function BankPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('accounts')
  const [bank, setBank] = useState('')
  const [prefill, setPrefill] = useState<StatementLine | null>(null)
  if (!data || !ctx) return <NoCompany />
  const bankCode = bank || bankAccounts(data)[0]?.code || ''
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Bank"
        subtitle="Bank and cash accounts, payments, receipts, statements and reconciliation"
        actions={<><span className="text-[12px] text-slate-600">Bank account</span><BankSelect data={data} value={bankCode} onChange={setBank} className="w-64" /></>}
      />
      <SubTabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'accounts', label: 'Account register' },
          { id: 'payment', label: 'Bank payment' },
          { id: 'receipt', label: 'Bank receipt' },
          { id: 'transfer', label: 'Transfer' },
          { id: 'statement', label: 'Statement lines' },
          { id: 'reconcile', label: 'Reconcile' }
        ]}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'accounts' && <Register data={data} bankCode={bankCode} />}
        {tab === 'payment' && <BankEntryForm key={`p${prefill?.id ?? ''}`} data={data} kind="PAYMENT" bankCode={bankCode} prefill={prefill} onDone={() => { setPrefill(null); setTab(prefill ? 'statement' : 'accounts') }} />}
        {tab === 'receipt' && <BankEntryForm key={`r${prefill?.id ?? ''}`} data={data} kind="RECEIPT" bankCode={bankCode} prefill={prefill} onDone={() => { setPrefill(null); setTab(prefill ? 'statement' : 'accounts') }} />}
        {tab === 'transfer' && <TransferForm data={data} bankCode={bankCode} onDone={() => setTab('accounts')} />}
        {tab === 'statement' && <Statement data={data} bankCode={bankCode} onCreate={(l) => { setPrefill(l); setTab(l.amount < 0 ? 'payment' : 'receipt') }} />}
        {tab === 'reconcile' && <Reconcile data={data} bankCode={bankCode} />}
      </div>
    </div>
  )
}

function bankLines(data: BooksData, bankCode: string) {
  const out: { key: string; txn: Txn; amount: Pence; reconciled: boolean }[] = []
  for (const t of data.txns) {
    t.lines.forEach((l, i) => {
      if (l.accountCode === bankCode) out.push({ key: `${t.id}#${i}`, txn: t, amount: l.debit - l.credit, reconciled: !!l.reconciliationId })
    })
  }
  return out.sort((a, b) => a.txn.date.localeCompare(b.txn.date) || a.txn.number - b.txn.number)
}

function Register({ data, bankCode }: { data: BooksData; bankCode: string }) {
  const [open, setOpen] = useState<Txn | null>(null)
  const lines = bankLines(data, bankCode)
  let bal = 0
  const rows = lines.map((l) => {
    bal += l.amount
    return { ...l, balance: bal }
  })
  return (
    <div className="space-y-3 p-3">
      <div className="grid grid-cols-4 gap-3">
        {bankAccounts(data).map((b) => (
          <Figure key={b.code} label={`${b.code} ${b.name}`} value={money(accountBalance(data, b.code))} tone={accountBalance(data, b.code) < 0 ? 'red' : undefined} />
        ))}
      </div>
      <BeginnerNote>
        This is the bank account as the business has recorded it. Money in comes from customer receipts and bank receipts; money out from supplier payments and bank payments. Use <b>Reconcile</b> to tick it off against the real bank statement. Add more bank accounts in Nominal Ledger (category "Bank or cash").
      </BeginnerNote>
      <div className="panel">
        <ReportTable
          head={['Date', 'No.', 'Type', 'Reference', 'Description', 'Money in', 'Money out', 'Balance', '']}
          align={['l', 'r', 'l', 'l', 'l', 'r', 'r', 'r', 'l']}
          rows={[...rows].reverse().map((r) => [
            ukDate(r.txn.date),
            <button key="n" className="text-accent-700 underline" onClick={() => setOpen(r.txn)}>{r.txn.number}</button>,
            TXN_LABELS[r.txn.type],
            r.txn.reference,
            r.txn.description,
            r.amount > 0 ? money(r.amount) : '',
            r.amount < 0 ? money(-r.amount) : '',
            money(r.balance),
            r.reconciled ? <Badge key="b" tone="green">Reconciled</Badge> : ''
          ])}
        />
      </div>
      {open && <TxnDetail data={data} txn={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

interface BLine {
  accountCode: string
  description: string
  net: Pence | null
  vatCode: string
  vat: Pence | null
  vatEdited: boolean
  departmentCode?: string
}

function BankEntryForm({ data, kind, bankCode, prefill, onDone }: { data: BooksData; kind: 'PAYMENT' | 'RECEIPT'; bankCode: string; prefill: StatementLine | null; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canWrite = useCan('write')
  const vatOn = !!company?.vatRegistered
  const [date, setDate] = useState(prefill?.date ?? today())
  const [reference, setReference] = useState('')
  const [description, setDescription] = useState(prefill?.description ?? '')
  const depts = data.departments.some((x) => x.active)
  const blank = (): BLine => ({ accountCode: kind === 'PAYMENT' ? '6990' : '4100', description: '', net: null, vatCode: vatOn ? 'S' : 'O', vat: null, vatEdited: false })
  const [lines, setLines] = useState<BLine[]>(() => {
    const l = blank()
    if (prefill && !vatOn) l.net = Math.abs(prefill.amount)
    return [l]
  })
  const autoVat = (l: BLine) => {
    if (!vatOn || l.net === null) return 0
    try {
      return applyBasisPoints(l.net, vatRate(data, l.vatCode, date))
    } catch {
      return 0
    }
  }
  const vatOf = (l: BLine) => (l.vatEdited ? l.vat ?? 0 : autoVat(l))
  const total = sumPence(lines.map((l) => (l.net ?? 0) + vatOf(l)))
  const set = (i: number, p: Partial<BLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const save = async () => {
    if (!ctx) return
    const ok = await run(
      () =>
        bankEntry(ctx, {
          kind,
          bankCode,
          date,
          reference,
          description,
          statementLineId: prefill?.id,
          lines: lines.map((l) => ({ accountCode: l.accountCode, description: l.description, net: l.net ?? 0, vatCode: l.vatCode, vatOverride: l.vatEdited ? l.vat ?? 0 : undefined, departmentCode: l.departmentCode || undefined }))
        }),
      kind === 'PAYMENT' ? 'Bank payment posted' : 'Bank receipt posted'
    )
    if (ok) onDone()
  }
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title={kind === 'PAYMENT' ? 'Bank payment' : 'Bank receipt'}>
        {kind === 'PAYMENT'
          ? 'Use this for money paid out that did not come from a supplier bill, for example a card payment for fuel, bank charges, or paying HMRC (choose 2120 VAT due to HMRC or 2200 PAYE). Enter the net amount and VAT code; the VAT is worked out for you and can be changed to match the receipt.'
          : 'Use this for money received that is not from a customer invoice, for example bank interest, a grant or a director putting money in (2400 Directors loan account).'}
      </BeginnerNote>
      {prefill && <div className="border border-accent-100 bg-accent-50 px-3 py-1.5 text-[12.5px]">Creating from statement line {ukDate(prefill.date)} “{prefill.description}” {money(Math.abs(prefill.amount))}. The total must equal this amount.</div>}
      <div className="panel grid grid-cols-[160px_160px_1fr] gap-3 p-3">
        <Field label="Date" required><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Reference"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label={kind === 'PAYMENT' ? 'Paid to' : 'Received from'} required><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
      <div className="panel">
        <table className="w-full text-[12.5px]">
          <thead className="bg-slate-100 text-slate-600">
            <tr>
              <th className="w-72 px-2 py-1 text-left">Account</th>
              <th className="px-2 py-1 text-left">Details</th>
              {depts && <th className="w-32 px-2 py-1 text-left">Department</th>}
              <th className="w-28 px-2 py-1 text-right">Net</th>
              {vatOn && <th className="w-40 px-2 py-1 text-left">VAT code</th>}
              {vatOn && <th className="w-28 px-2 py-1 text-right">VAT</th>}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="px-1 py-0.5"><AccountSelect data={data} value={l.accountCode} onChange={(v) => set(i, { accountCode: v })} filter={(a) => a.group !== 'BANK' && a.system !== 'DEBTORS' && a.system !== 'CREDITORS'} /></td>
                <td className="px-1 py-0.5"><input className="input" value={l.description} onChange={(e) => set(i, { description: e.target.value })} /></td>
                {depts && <td className="px-1 py-0.5"><DepartmentSelect data={data} value={l.departmentCode ?? ''} onChange={(v) => set(i, { departmentCode: v })} /></td>}
                <td className="px-1 py-0.5"><MoneyInput value={l.net} onChange={(v) => set(i, { net: v })} /></td>
                {vatOn && <td className="px-1 py-0.5"><VatSelect data={data} value={l.vatCode} onChange={(v) => set(i, { vatCode: v, vatEdited: false })} /></td>}
                {vatOn && <td className="px-1 py-0.5"><MoneyInput value={vatOf(l)} onChange={(v) => set(i, { vat: v, vatEdited: true })} /></td>}
                <td className="text-center"><button className="text-slate-400 hover:text-red-700 disabled:opacity-30" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-center justify-between border-t border-slate-200 p-2">
          <button className="btn" onClick={() => setLines((ls) => [...ls, blank()])}><Plus size={13} /> Add line</button>
          <div className="text-[13px] font-semibold">Total {money(total)}{prefill && total !== Math.abs(prefill.amount) && <span className="ml-2 text-red-700">(statement line is {money(Math.abs(prefill.amount))})</span>}</div>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onDone}>Cancel</button>
        <button className="btn btn-primary" disabled={!canWrite || !bankCode || total <= 0} onClick={save}>Post {kind === 'PAYMENT' ? 'payment' : 'receipt'}</button>
      </div>
    </div>
  )
}

function TransferForm({ data, bankCode, onDone }: { data: BooksData; bankCode: string; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [from, setFrom] = useState(bankCode)
  const [to, setTo] = useState(bankAccounts(data).find((b) => b.code !== bankCode)?.code ?? '')
  const [date, setDate] = useState(today())
  const [amount, setAmount] = useState<Pence | null>(null)
  const [reference, setReference] = useState('')
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote>A transfer moves money between two of the business's own bank or cash accounts, for example to top up petty cash. It is not income or an expense.</BeginnerNote>
      <div className="panel grid max-w-3xl grid-cols-2 gap-3 p-3">
        <Field label="From" required><BankSelect data={data} value={from} onChange={setFrom} /></Field>
        <Field label="To" required><BankSelect data={data} value={to} onChange={setTo} /></Field>
        <Field label="Date" required><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Amount" required><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Reference" className="col-span-2"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
      </div>
      <div className="flex max-w-3xl justify-end gap-2">
        <button className="btn btn-primary" disabled={!canWrite || !amount} onClick={async () => { if (ctx && (await run(() => bankTransfer(ctx, { from, to, date, amount: amount ?? 0, reference, description: '' }).then(() => true), 'Transfer posted'))) onDone() }}>Post transfer</button>
      </div>
    </div>
  )
}

/** Parse a bank CSV: needs a date column (YYYY-MM-DD or DD/MM/YYYY), a description and either an amount column or money in/out columns. */
export function parseStatementCsv(text: string): { date: string; description: string; amount: Pence }[] {
  const rows = text.split(/\r?\n/).filter((r) => r.trim()).map(splitCsv)
  if (rows.length < 2) throw new Error('The file has no data rows')
  const head = rows[0].map((h) => h.trim().toLowerCase())
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.includes(n)))
  const iDate = col('date')
  const iDesc = col('description', 'details', 'narrative', 'payee', 'memo')
  const iAmt = col('amount', 'value')
  const exact = (...names: string[]) => head.findIndex((h) => names.includes(h))
  const iIn = exact('paid in', 'money in', 'credit', 'in', 'credits')
  const iOut = exact('paid out', 'money out', 'debit', 'out', 'debits')
  if (iDate < 0 || iDesc < 0 || (iAmt < 0 && (iIn < 0 || iOut < 0))) throw new Error('Columns needed: Date, Description and Amount (or Money in and Money out)')
  return rows.slice(1).map((r, n) => {
    const raw = r[iDate]?.trim() ?? ''
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw)
    const date = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : raw
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Row ${n + 2}: date "${raw}" is not DD/MM/YYYY or YYYY-MM-DD`)
    let amount: Pence
    try {
      amount = iAmt >= 0 ? parsePounds(r[iAmt] || '0') : parsePounds(r[iIn] || '0') - parsePounds(r[iOut] || '0')
    } catch {
      throw new Error(`Row ${n + 2}: the amount is not a number`)
    }
    return { date, description: (r[iDesc] ?? '').trim(), amount }
  }).filter((r) => r.amount !== 0)
}

function splitCsv(line: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') { out.push(cur); cur = '' } else cur += ch
  }
  out.push(cur)
  return out
}

function Statement({ data, bankCode, onCreate }: { data: BooksData; bankCode: string; onCreate: (l: StatementLine) => void }) {
  const { ctx } = useBooks()
  const { run, notify } = useApp()
  const canWrite = useCan('write')
  const file = useRef<HTMLInputElement>(null)
  const [matching, setMatching] = useState<StatementLine | null>(null)
  const lines = data.statementLines.filter((s) => s.bankCode === bankCode).sort((a, b) => b.date.localeCompare(a.date))
  const onFile = async (f: File) => {
    if (!ctx) return
    try {
      const parsed = parseStatementCsv(await f.text())
      const added = await run(() => addStatementLines(ctx, bankCode, parsed, 'CSV'))
      if (added !== undefined) notify('success', `${added} new statement line(s) imported${parsed.length - added ? `, ${parsed.length - added} duplicate(s) skipped` : ''}`)
    } catch (e) {
      notify('error', e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Bank statement lines">
        Import the CSV file downloaded from online banking (columns Date, Description and Amount, or Money in / Money out). Then, for each line, either <b>match</b> it to a transaction already entered or <b>create</b> the payment or receipt from it. Lines from the DEMO bank feed in Simulated Services appear here too.
      </BeginnerNote>
      <div className="flex gap-2">
        <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = '' }} />
        <button className="btn btn-primary" disabled={!canWrite || !bankCode} onClick={() => file.current?.click()}><Upload size={13} /> Import CSV statement</button>
      </div>
      <div className="panel">
        <ReportTable
          head={['Date', 'Description', 'Money in', 'Money out', 'Source', 'Status', '']}
          align={['l', 'l', 'r', 'r', 'l', 'l', 'l']}
          rows={lines.map((l) => {
            const txn = data.txns.find((t) => t.id === l.matchedTxnId)
            return [
              ukDate(l.date),
              l.description,
              l.amount > 0 ? money(l.amount) : '',
              l.amount < 0 ? money(-l.amount) : '',
              l.source === 'DEMO_FEED' ? <Badge key="s" tone="purple">DEMO feed</Badge> : 'CSV',
              txn ? <Badge key="m" tone="green">Matched to {txn.number}</Badge> : <Badge key="m" tone="amber">Unmatched</Badge>,
              <span key="a" className="flex gap-1">
                {txn ? (
                  <button className="btn" disabled={!canWrite} onClick={() => ctx && run(() => matchStatementLine(ctx, l.id, null))}><Unlink size={12} /> Unmatch</button>
                ) : (
                  <>
                    <button className="btn" disabled={!canWrite} onClick={() => setMatching(l)}><Link2 size={12} /> Match</button>
                    <button className="btn" disabled={!canWrite} onClick={() => onCreate(l)}><Plus size={12} /> Create</button>
                    <button className="btn" disabled={!canWrite} onClick={() => ctx && run(() => deleteStatementLine(ctx, l.id))} aria-label="Delete line"><Trash2 size={12} /></button>
                  </>
                )}
              </span>
            ]
          })}
        />
      </div>
      {matching && <MatchModal data={data} line={matching} onClose={() => setMatching(null)} />}
    </div>
  )
}

function MatchModal({ data, line, onClose }: { data: BooksData; line: StatementLine; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const used = new Set(data.statementLines.map((s) => s.matchedTxnId).filter(Boolean))
  const candidates = data.txns.filter((t) => !used.has(t.id) && bankMovement(t, line.bankCode) === line.amount).sort((a, b) => Math.abs(Date.parse(a.date) - Date.parse(line.date)) - Math.abs(Date.parse(b.date) - Date.parse(line.date)))
  return (
    <Modal title="Match statement line" onClose={onClose} width={720}>
      <div className="mb-2 text-[12.5px]">{ukDate(line.date)} – {line.description} – <b>{money(line.amount)}</b></div>
      <ReportTable
        head={['Date', 'No.', 'Type', 'Description', 'Amount', '']}
        align={['l', 'r', 'l', 'l', 'r', 'l']}
        rows={candidates.map((t) => [ukDate(t.date), t.number, TXN_LABELS[t.type], t.description, money(bankMovement(t, line.bankCode)), <button key="m" className="btn btn-primary" onClick={async () => { if (ctx && (await run(() => matchStatementLine(ctx, line.id, t.id).then(() => true), 'Matched'))) onClose() }}>Match</button>])}
      />
      {!candidates.length && <div className="pt-2 text-[12.5px] text-slate-500">No unmatched transaction on this bank account has exactly this amount. Close this and use Create instead.</div>}
    </Modal>
  )
}

function Reconcile({ data, bankCode }: { data: BooksData; bankCode: string }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [statementDate, setStatementDate] = useState(today())
  const [statementBalance, setStatementBalance] = useState<Pence | null>(null)
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const opening = reconciledBalance(data, bankCode)
  const open = useMemo(() => bankLines(data, bankCode).filter((l) => !l.reconciled && l.txn.date <= statementDate), [data, bankCode, statementDate])
  const tickedTotal = sumPence(open.filter((l) => ticked.has(l.key)).map((l) => l.amount))
  const difference = (statementBalance ?? 0) - (opening + tickedTotal)
  const history = data.reconciliations.filter((r) => r.bankCode === bankCode).sort((a, b) => b.statementDate.localeCompare(a.statementDate))
  const matchedKeys = new Set(open.filter((l) => data.statementLines.some((s) => s.matchedTxnId === l.txn.id)).map((l) => l.key))
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Bank reconciliation">
        Check the books against the bank statement. Enter the statement's closing balance and date, then tick every transaction that appears on the statement. When the difference is 0.00 the books agree with the bank. Unticked items are timing differences (for example a cheque not yet cleared) and stay for next time.
      </BeginnerNote>
      <div className="grid grid-cols-5 gap-3">
        <Field label="Statement date"><DateInput value={statementDate} onChange={setStatementDate} /></Field>
        <Field label="Statement closing balance"><MoneyInput value={statementBalance} onChange={setStatementBalance} allowNegative /></Field>
        <Figure label="Last reconciled balance" value={money(opening)} />
        <Figure label="Ticked items" value={money(tickedTotal)} />
        <Figure label="Difference" value={money(difference)} tone={difference === 0 && statementBalance !== null ? 'green' : 'red'} />
      </div>
      <div className="flex gap-2">
        <button className="btn" onClick={() => setTicked(new Set(open.map((l) => l.key)))}>Tick all</button>
        <button className="btn" disabled={!matchedKeys.size} onClick={() => setTicked(new Set(matchedKeys))}>Tick matched statement lines</button>
        <button className="btn" onClick={() => setTicked(new Set())}>Clear</button>
        <button
          className="btn btn-primary ml-auto"
          disabled={!canWrite || statementBalance === null || difference !== 0 || !ticked.size}
          onClick={async () => {
            if (ctx && (await run(() => reconcile(ctx, { bankCode, statementDate, statementBalance: statementBalance ?? 0, lineKeys: [...ticked].filter((k) => open.some((l) => l.key === k)) }).then(() => true), 'Bank reconciled'))) setTicked(new Set())
          }}
        >
          Finish reconciliation
        </button>
      </div>
      <div className="panel">
        <ReportTable
          head={['', 'Date', 'No.', 'Type', 'Description', 'Money in', 'Money out']}
          align={['l', 'l', 'r', 'l', 'l', 'r', 'r']}
          rows={open.map((l) => [
            <input key="c" type="checkbox" checked={ticked.has(l.key)} onChange={(e) => setTicked((s) => { const n = new Set(s); if (e.target.checked) n.add(l.key); else n.delete(l.key); return n })} />,
            ukDate(l.txn.date),
            l.txn.number,
            TXN_LABELS[l.txn.type],
            l.txn.description,
            l.amount > 0 ? money(l.amount) : '',
            l.amount < 0 ? money(-l.amount) : ''
          ])}
        />
      </div>
      {history.length > 0 && (
        <div className="panel">
          <div className="panel-title">Previous reconciliations</div>
          <ReportTable head={['Statement date', 'Statement balance', 'Items', 'By', 'When']} align={['l', 'r', 'r', 'l', 'l']} rows={history.map((r) => [ukDate(r.statementDate), money(r.statementBalance), r.lineCount, r.reconciledBy, new Date(r.reconciledAt).toLocaleString('en-GB')])} />
        </div>
      )}
    </div>
  )
}

