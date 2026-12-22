import { useMemo, useState } from 'react'
import { Ban, Plus, Printer, Trash2 } from 'lucide-react'
import { applyBasisPoints, sumPence, type Pence } from '@shared/money'
import { DataTable } from '../../components/DataTable'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { addDays, allocate, contactBalance, createItem, ITEM_INFO, itemOutstanding, lineNet, vatRate, voidItem, type ItemLineInput } from '../../books/engine'
import type { BooksData, Contact, Item, ItemKind } from '../../books/types'
import { DepartmentSelect, AccountSelect, BankSelect, ContactSelect, DateInput, MoneyInput, NoCompany, ReportTable, SubTabs, VatSelect, money, moneyOrBlank, today, ukDate, useBooks } from '../../books/ui'
import { PrintArea } from './print'
import { stockPosition } from '../../books/stock'
import { qty as fmtQty } from './ProductsPage'

type Side = 'SALES' | 'PURCHASES'
type Tab = 'list' | 'invoice' | 'credit' | 'money' | 'refund' | 'allocate'

const KINDS: Record<Side, { invoice: ItemKind; credit: ItemKind; money: ItemKind; refund: ItemKind }> = {
  SALES: { invoice: 'SI', credit: 'SC', money: 'SR', refund: 'SF' },
  PURCHASES: { invoice: 'PI', credit: 'PC', money: 'PP', refund: 'PF' }
}

export function DocumentsPage({ side }: { side: Side }) {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('list')
  const [viewing, setViewing] = useState<Item | null>(null)
  if (!data || !ctx) return <NoCompany />
  const k = KINDS[side]
  const sales = side === 'SALES'
  return (
    <div className="flex h-full flex-col">
      <PageHeader title={sales ? 'Sales & Invoicing' : 'Purchases'} subtitle={sales ? 'Invoices, credit notes and money received from customers' : 'Supplier bills, credit notes and payments to suppliers'} />
      <SubTabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'list', label: sales ? 'All sales documents' : 'All purchase documents' },
          { id: 'invoice', label: sales ? 'New invoice' : 'Enter bill' },
          { id: 'credit', label: 'New credit note' },
          { id: 'money', label: sales ? 'Receive payment' : 'Pay supplier' },
          { id: 'refund', label: sales ? 'Refund customer' : 'Refund from supplier' },
          { id: 'allocate', label: 'Allocate' }
        ]}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'list' && <ItemList data={data} side={side} onOpen={setViewing} />}
        {tab === 'invoice' && <DocumentForm key="inv" data={data} kind={k.invoice} onDone={() => setTab('list')} />}
        {tab === 'credit' && <DocumentForm key="cr" data={data} kind={k.credit} onDone={() => setTab('list')} />}
        {tab === 'money' && <MoneyForm key="m" data={data} kind={k.money} onDone={() => setTab('list')} />}
        {tab === 'refund' && <MoneyForm key="r" data={data} kind={k.refund} onDone={() => setTab('list')} />}
        {tab === 'allocate' && <AllocateForm data={data} side={side} />}
      </div>
      {viewing && <ItemView data={data} item={viewing} onClose={() => setViewing(null)} />}
    </div>
  )
}

function ItemList({ data, side, onOpen }: { data: BooksData; side: Side; onOpen: (i: Item) => void }) {
  const [filter, setFilter] = useState<'all' | 'outstanding' | 'overdue'>('all')
  const kinds = Object.values(KINDS[side])
  const contacts = new Map(data.contacts.map((c) => [c.id, c]))
  const rows = data.items
    .filter((i) => kinds.includes(i.kind))
    .map((i) => ({ ...i, outstanding: itemOutstanding(data, i) }))
    .filter((i) => filter === 'all' || (i.outstanding > 0 && (filter === 'outstanding' || (ITEM_INFO[i.kind].charge && i.dueDate < today()))))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  return (
    <div className="flex h-full flex-col p-3">
      <div className="mb-2 flex items-center gap-2 text-[12.5px]">
        Show
        <select className="input w-48" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">Everything</option>
          <option value="outstanding">Not fully allocated</option>
          <option value="overdue">Overdue</option>
        </select>
        <span className="text-slate-500">Double-click a document to view, print or void it.</span>
      </div>
      <div className="min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(i) => i.id}
          onOpen={onOpen}
          emptyText="Nothing here yet. Use the tabs above to enter your first document."
          columns={[
            { key: 'date', header: 'Date', width: 95, value: (i) => i.date, render: (i) => ukDate(i.date) },
            { key: 'type', header: 'Type', width: 140, value: (i) => ITEM_INFO[i.kind].label },
            { key: 'no', header: 'Number', width: 100, value: (i) => i.number },
            { key: 'contact', header: side === 'SALES' ? 'Customer' : 'Supplier', width: 220, value: (i) => contacts.get(i.contactId)?.name ?? '' },
            { key: 'ref', header: 'Reference', width: 120, value: (i) => i.reference },
            { key: 'net', header: 'Net', width: 100, align: 'right', value: (i) => i.net, render: (i) => (ITEM_INFO[i.kind].money ? '' : money(i.net)) },
            { key: 'vat', header: 'VAT', width: 90, align: 'right', value: (i) => i.vat, render: (i) => (ITEM_INFO[i.kind].money ? '' : money(i.vat)) },
            { key: 'gross', header: 'Total', width: 105, align: 'right', value: (i) => i.gross, render: (i) => money(i.gross) },
            { key: 'out', header: 'Outstanding', width: 105, align: 'right', value: (i) => i.outstanding, render: (i) => moneyOrBlank(i.outstanding) },
            {
              key: 'st', header: 'Status', width: 110, value: (i) => (i.voided ? 'Void' : i.outstanding ? 'Open' : 'Settled'),
              render: (i) =>
                i.voided ? <Badge tone="slate">Void</Badge> : i.outstanding === 0 ? <Badge tone="green">Settled</Badge> : ITEM_INFO[i.kind].charge && i.dueDate < today() ? <Badge tone="red">Overdue</Badge> : <Badge tone="amber">{ITEM_INFO[i.kind].charge ? (i.outstanding < i.gross ? 'Part paid' : 'Unpaid') : i.outstanding < i.gross ? 'Part allocated' : 'Unallocated'}</Badge>
            }
          ]}
        />
      </div>
    </div>
  )
}

interface Line {
  productId: string
  description: string
  quantity: string
  unitPrice: Pence | null
  accountCode: string
  vatCode: string
  departmentCode?: string
}

function DocumentForm({ data, kind, onDone }: { data: BooksData; kind: ItemKind; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canWrite = useCan('write')
  const info = ITEM_INFO[kind]
  const customer = info.contact === 'CUSTOMER'
  const [contactId, setContactId] = useState('')
  const [date, setDate] = useState(today())
  const [dueDate, setDueDate] = useState('')
  const [reference, setReference] = useState('')
  const [description, setDescription] = useState('')
  const contact = data.contacts.find((c) => c.id === contactId)
  const depts = data.departments.some((x) => x.active)
  const blank = (c?: Contact): Line => ({ productId: '', description: '', quantity: '1', unitPrice: null, accountCode: c?.defaultAccount ?? (customer ? '4000' : '5000'), vatCode: company?.vatRegistered ? c?.defaultVatCode ?? 'S' : 'O' })
  const [lines, setLines] = useState<Line[]>([blank()])
  const vatOn = !!company?.vatRegistered

  const calc = lines.map((l) => {
    const q = Math.round(Number(l.quantity) * 100)
    const ok = Number.isFinite(q) && q > 0 && l.unitPrice !== null
    const net = ok ? lineNet(q, l.unitPrice!) : 0
    let vat = 0
    try {
      vat = vatOn && ok ? applyBasisPoints(net, vatRate(data, l.vatCode, date)) : 0
    } catch {
      vat = 0
    }
    return { q, net, vat }
  })
  const net = sumPence(calc.map((c) => c.net))
  const vat = sumPence(calc.map((c) => c.vat))
  const set = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const pickContact = (id: string) => {
    setContactId(id)
    const c = data.contacts.find((x) => x.id === id)
    if (c) {
      setLines((ls) => ls.map((l) => (l.description || l.unitPrice ? l : blank(c))))
      if (info.charge) setDueDate(addDays(date, c.paymentTermsDays))
    }
  }
  const products = data.products.filter((p) => p.active).sort((a, b) => a.code.localeCompare(b.code))
  const pickProduct = (i: number, id: string) => {
    const p = products.find((x) => x.id === id)
    if (!p) return set(i, { productId: '' })
    set(i, { productId: id, description: p.description, unitPrice: customer ? p.salesPrice : p.costPrice, accountCode: customer ? p.salesAccount : p.purchaseAccount, vatCode: vatOn ? p.vatCode : 'O' })
  }
  const shortages = kind === 'SI'
    ? lines
        .map((l, i) => {
          const p = products.find((x) => x.id === l.productId)
          if (!p || p.type !== 'STOCK') return null
          const wanted = lines.reduce((s, x, j) => s + (x.productId === p.id ? calc[j].q : 0), 0)
          const have = stockPosition(data, p.id).quantity
          return wanted > have && lines.findIndex((x) => x.productId === p.id) === i ? `${p.code}: ${fmtQty(have)} ${p.unit} in stock, ${fmtQty(wanted)} on this invoice` : null
        })
        .filter(Boolean)
    : []
  const overLimit = customer && contact && contact.creditLimit > 0 && info.charge && contactBalance(data, contact.id) + net + vat > contact.creditLimit

  const save = async () => {
    if (!ctx) return
    const input: ItemLineInput[] = lines.map((l, i) => ({ productId: l.productId || undefined, description: l.description, quantity: calc[i].q, unitPrice: l.unitPrice ?? 0, accountCode: l.accountCode, vatCode: l.vatCode, departmentCode: l.departmentCode || undefined }))
    const item = await run(() => createItem(ctx, { kind, contactId, date, dueDate: info.charge ? dueDate : undefined, reference, description, lines: input }), `${info.label} posted`)
    if (item) onDone()
  }

  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title={info.label}>
        {kind === 'SI' && 'Raise an invoice when you sell goods or services on credit. Posting it increases what the customer owes (Trade debtors), records the sale and the VAT charged.'}
        {kind === 'SC' && 'A credit note cancels all or part of an invoice, for example for returned goods. It reduces what the customer owes. Afterwards, use Allocate to set it against the invoice.'}
        {kind === 'PI' && "Enter a supplier's bill when you receive it. It increases what you owe them (Trade creditors), records the cost and the VAT you can reclaim. Put their invoice number in Reference."}
        {kind === 'PC' && 'Enter a credit note received from a supplier. It reduces what you owe them. Afterwards, use Allocate to set it against their bill.'}
      </BeginnerNote>
      <div className="panel grid grid-cols-4 gap-3 p-3">
        <Field label={customer ? 'Customer' : 'Supplier'} required className="col-span-2"><ContactSelect data={data} kind={info.contact} value={contactId} onChange={pickContact} /></Field>
        <Field label="Date" required><DateInput value={date} onChange={(d) => { setDate(d); if (contact && info.charge) setDueDate(addDays(d, contact.paymentTermsDays)) }} /></Field>
        {info.charge ? <Field label="Due date" hint="From the payment terms"><DateInput value={dueDate} onChange={setDueDate} /></Field> : <div />}
        <Field label={customer ? 'Customer order number' : "Supplier's invoice number"}><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Notes" className="col-span-3"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional" /></Field>
      </div>
      {shortages.length > 0 && <div className="border border-amber-300 bg-amber-50 px-3 py-1.5 text-[12.5px] text-amber-900">Not enough stock — {shortages.join('; ')}. You can still post the invoice; stock will show a negative quantity until more is received.</div>}
      {overLimit && <div className="border border-amber-300 bg-amber-50 px-3 py-1.5 text-[12.5px] text-amber-900">This invoice takes {contact!.name} over their credit limit of {money(contact!.creditLimit)}. You can still post it.</div>}
      <div className="panel">
        <table className="w-full text-[12.5px]">
          <thead className="bg-slate-100 text-slate-600">
            <tr>
              {products.length > 0 && <th className="w-40 px-2 py-1 text-left">Product</th>}
              <th className="px-2 py-1 text-left">Description</th>
              <th className="w-20 px-2 py-1 text-right">Qty</th>
              <th className="w-28 px-2 py-1 text-right">Unit price</th>
              <th className="w-56 px-2 py-1 text-left">Account</th>
              {depts && <th className="w-32 px-2 py-1 text-left">Department</th>}
              {vatOn && <th className="w-36 px-2 py-1 text-left">VAT code</th>}
              <th className="w-24 px-2 py-1 text-right">Net</th>
              {vatOn && <th className="w-20 px-2 py-1 text-right">VAT</th>}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                {products.length > 0 && (
                  <td className="px-1 py-0.5">
                    <select className="input" value={l.productId} onChange={(e) => pickProduct(i, e.target.value)} aria-label="Product">
                      <option value="">—</option>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
                    </select>
                  </td>
                )}
                <td className="px-1 py-0.5"><input className="input" value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="What was sold or bought" /></td>
                <td className="px-1 py-0.5"><input className="input num text-right" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} /></td>
                <td className="px-1 py-0.5"><MoneyInput value={l.unitPrice} onChange={(v) => set(i, { unitPrice: v })} /></td>
                <td className="px-1 py-0.5"><AccountSelect data={data} value={l.accountCode} onChange={(v) => set(i, { accountCode: v })} filter={(a) => (customer ? a.type === 'INCOME' : a.type === 'EXPENSE' || a.group === 'FIXED_ASSET' || a.group === 'CURRENT_ASSET')} /></td>
                {depts && <td className="px-1 py-0.5"><DepartmentSelect data={data} value={l.departmentCode ?? ''} onChange={(v) => set(i, { departmentCode: v })} /></td>}
                {vatOn && <td className="px-1 py-0.5"><VatSelect data={data} value={l.vatCode} onChange={(v) => set(i, { vatCode: v })} /></td>}
                <td className="num px-2 text-right">{money(calc[i].net)}</td>
                {vatOn && <td className="num px-2 text-right">{money(calc[i].vat)}</td>}
                <td className="text-center"><button className="text-slate-400 hover:text-red-700 disabled:opacity-30" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex items-start justify-between border-t border-slate-200 p-2">
          <button className="btn" onClick={() => setLines((ls) => [...ls, blank(contact)])}><Plus size={13} /> Add line</button>
          <table className="text-[13px]">
            <tbody>
              <tr><td className="pr-6 text-slate-600">Net</td><td className="num text-right">{money(net)}</td></tr>
              {vatOn && <tr><td className="pr-6 text-slate-600">VAT</td><td className="num text-right">{money(vat)}</td></tr>}
              <tr className="font-semibold"><td className="pr-6">Total</td><td className="num text-right">{money(net + vat)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onDone}>Cancel</button>
        <button className="btn btn-primary" disabled={!canWrite || !contactId || net + vat <= 0} onClick={save}>Post {info.label.toLowerCase()}</button>
      </div>
    </div>
  )
}

function MoneyForm({ data, kind, onDone }: { data: BooksData; kind: ItemKind; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const info = ITEM_INFO[kind]
  const customer = info.contact === 'CUSTOMER'
  const [contactId, setContactId] = useState('')
  const [bankCode, setBankCode] = useState(data.accounts.find((a) => a.group === 'BANK')?.code ?? '')
  const [date, setDate] = useState(today())
  const [amount, setAmount] = useState<Pence | null>(null)
  const [reference, setReference] = useState('')
  const [alloc, setAlloc] = useState<Record<string, Pence | null>>({})
  // A receipt/payment settles invoices; a refund settles credit notes and payments on account.
  const targets = useMemo(
    () =>
      data.items
        .filter((i) => i.contactId === contactId && !i.voided && ITEM_INFO[i.kind].charge !== info.charge && itemOutstanding(data, i) > 0)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [data, contactId, info.charge]
  )
  const allocated = sumPence(Object.values(alloc).map((v) => v ?? 0))
  const autoAllocate = () => {
    let left = amount ?? 0
    const next: Record<string, Pence | null> = {}
    for (const t of targets) {
      const take = Math.min(left, itemOutstanding(data, t))
      next[t.id] = take || null
      left -= take
    }
    setAlloc(next)
  }
  const save = async () => {
    if (!ctx) return
    const item = await run(
      () => createItem(ctx, { kind, contactId, date, reference, description: '', amount: amount ?? 0, bankCode, allocate: Object.entries(alloc).filter(([, v]) => v).map(([itemId, v]) => ({ itemId, amount: v! })) }),
      `${info.label} posted`
    )
    if (item) onDone()
  }
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title={info.label}>
        {kind === 'SR' && 'Record money received from a customer. Choose the bank account it went into, then tick which invoices it pays (Auto-allocate pays the oldest first). Anything not allocated stays on their account as a payment on account.'}
        {kind === 'PP' && 'Record money paid to a supplier. Choose the bank account it left from, then set which bills it pays.'}
        {kind === 'SF' && 'Pay money back to a customer, for example after a credit note. Allocate the refund against the credit note it settles.'}
        {kind === 'PF' && 'Record money a supplier paid back to you, for example for a credit note. Allocate it against that credit note.'}
      </BeginnerNote>
      <div className="panel grid grid-cols-4 gap-3 p-3">
        <Field label={customer ? 'Customer' : 'Supplier'} required className="col-span-2"><ContactSelect data={data} kind={info.contact} value={contactId} onChange={(v) => { setContactId(v); setAlloc({}) }} /></Field>
        <Field label="Bank account" required><BankSelect data={data} value={bankCode} onChange={setBankCode} /></Field>
        <Field label="Date" required><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Amount" required><MoneyInput value={amount} onChange={setAmount} /></Field>
        <Field label="Reference" className="col-span-3"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. BACS reference or cheque number" /></Field>
      </div>
      {contactId && (
        <div className="panel">
          <div className="panel-title">
            Allocate to {info.charge ? 'credit notes and payments on account' : 'outstanding invoices'}
            <button className="btn" disabled={!amount} onClick={autoAllocate}>Auto-allocate</button>
          </div>
          <ReportTable
            head={['Date', 'Type', 'Number', 'Due', 'Outstanding', 'Allocate']}
            align={['l', 'l', 'l', 'l', 'r', 'r']}
            rows={targets.map((t) => [
              ukDate(t.date),
              ITEM_INFO[t.kind].label,
              t.number,
              ukDate(t.dueDate),
              money(itemOutstanding(data, t)),
              <div key="a" className="ml-auto w-32"><MoneyInput value={alloc[t.id] ?? null} onChange={(v) => setAlloc((a) => ({ ...a, [t.id]: v }))} /></div>
            ])}
            foot={['', '', '', 'Allocated', '', money(allocated)]}
          />
          <div className={`px-3 py-1.5 text-right text-[12.5px] ${allocated > (amount ?? 0) ? 'text-red-700' : 'text-slate-600'}`}>
            {allocated > (amount ?? 0) ? 'You have allocated more than the amount.' : `Left on account: ${money((amount ?? 0) - allocated)}`}
          </div>
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onDone}>Cancel</button>
        <button className="btn btn-primary" disabled={!canWrite || !contactId || !amount || allocated > (amount ?? 0)} onClick={save}>Post {info.label.toLowerCase()}</button>
      </div>
    </div>
  )
}

function AllocateForm({ data, side }: { data: BooksData; side: Side }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const kind = side === 'SALES' ? 'CUSTOMER' : 'SUPPLIER'
  const [contactId, setContactId] = useState('')
  const [chargeId, setChargeId] = useState('')
  const [settlementId, setSettlementId] = useState('')
  const [amount, setAmount] = useState<Pence | null>(null)
  const open = data.items.filter((i) => i.contactId === contactId && !i.voided && itemOutstanding(data, i) > 0)
  const charges = open.filter((i) => ITEM_INFO[i.kind].charge)
  const settlements = open.filter((i) => !ITEM_INFO[i.kind].charge)
  const c = charges.find((i) => i.id === chargeId)
  const s = settlements.find((i) => i.id === settlementId)
  const max = c && s ? Math.min(itemOutstanding(data, c), itemOutstanding(data, s)) : 0
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Allocation">
        Allocation links a payment or credit note to the invoice it settles, so you can see exactly which invoices are still unpaid. It does not post anything new to the ledger.
      </BeginnerNote>
      <div className="panel grid grid-cols-2 gap-3 p-3">
        <Field label={side === 'SALES' ? 'Customer' : 'Supplier'} className="col-span-2"><ContactSelect data={data} kind={kind} value={contactId} onChange={(v) => { setContactId(v); setChargeId(''); setSettlementId('') }} /></Field>
        <Field label={side === 'SALES' ? 'Invoice or refund to settle' : 'Bill or refund to settle'}>
          <select className="input" value={chargeId} onChange={(e) => setChargeId(e.target.value)}>
            <option value="">Choose…</option>
            {charges.map((i) => <option key={i.id} value={i.id}>{i.number} {ukDate(i.date)} – outstanding {money(itemOutstanding(data, i))}</option>)}
          </select>
        </Field>
        <Field label="Payment or credit note to use">
          <select className="input" value={settlementId} onChange={(e) => setSettlementId(e.target.value)}>
            <option value="">Choose…</option>
            {settlements.map((i) => <option key={i.id} value={i.id}>{i.number} {ITEM_INFO[i.kind].label} – unallocated {money(itemOutstanding(data, i))}</option>)}
          </select>
        </Field>
        <Field label="Amount" hint={max ? `Up to ${money(max)}` : undefined}><MoneyInput value={amount} onChange={setAmount} /></Field>
        <div className="flex items-end gap-2">
          <button className="btn" disabled={!max} onClick={() => setAmount(max)}>Use maximum</button>
          <button
            className="btn btn-primary"
            disabled={!canWrite || !c || !s || !amount}
            onClick={async () => {
              if (ctx && c && s && amount && (await run(() => allocate(ctx, c.id, s.id, amount).then(() => true), 'Allocated'))) {
                setChargeId('')
                setSettlementId('')
                setAmount(null)
              }
            }}
          >
            Allocate
          </button>
        </div>
      </div>
      {contactId && !charges.length && !settlements.length && <div className="text-[12.5px] text-slate-500">Everything on this account is fully allocated.</div>}
    </div>
  )
}

function ItemView({ data, item, onClose }: { data: BooksData; item: Item; onClose: () => void }) {
  const { company, run } = useApp()
  const { ctx } = useBooks()
  const canWrite = useCan('write')
  const [voidDate, setVoidDate] = useState(today())
  const contact = data.contacts.find((c) => c.id === item.contactId)
  const info = ITEM_INFO[item.kind]
  const allocations = data.allocations.filter((a) => a.chargeId === item.id || a.settlementId === item.id)
  const vatOn = !!company?.vatRegistered
  return (
    <Modal
      title={`${info.label} ${item.number}`}
      onClose={onClose}
      width={800}
      footer={
        <>
          {!item.voided && !allocations.length && (
            <span className="mr-auto flex items-center gap-2">
              <DateInput value={voidDate} onChange={setVoidDate} className="w-36" />
              <button className="btn" disabled={!canWrite} onClick={async () => { if (ctx && (await run(() => voidItem(ctx, item.id, voidDate).then(() => true), `${item.number} voided`))) onClose() }}><Ban size={13} /> Void</button>
            </span>
          )}
          <button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button>
          <button className="btn" onClick={onClose}>Close</button>
        </>
      }
    >
      {item.voided && <div className="mb-2 border border-slate-300 bg-slate-100 px-3 py-1 text-[12.5px]">This document is void. Its postings have been reversed.</div>}
      <PrintArea>
        <div className="flex justify-between text-[12.5px]">
          <div>
            <div className="text-[16px] font-semibold text-navy-900">{company?.name}</div>
            <div>{company?.addressLine1}{company?.addressLine2 ? `, ${company.addressLine2}` : ''}</div>
            <div>{company?.town} {company?.postcode}</div>
            {company?.vatNumber && <div>VAT reg. {company.vatNumber}</div>}
            {company?.companyNumber && <div>Company no. {company.companyNumber}</div>}
          </div>
          <div className="text-right">
            <div className="text-[18px] font-semibold uppercase">{info.label}</div>
            <div>Number: <b>{item.number}</b></div>
            <div>Date: {ukDate(item.date)}</div>
            {info.charge && !info.money && <div>Due: {ukDate(item.dueDate)}</div>}
            {item.reference && <div>Reference: {item.reference}</div>}
          </div>
        </div>
        <div className="my-3 text-[12.5px]">
          <div className="font-semibold">{info.contact === 'CUSTOMER' ? 'To' : 'From'}: {contact?.name}</div>
          <div>{[contact?.addressLine1, contact?.addressLine2, contact?.town, contact?.postcode].filter(Boolean).join(', ')}</div>
        </div>
        {info.money ? (
          <div className="text-[13px]">Amount: <b>{money(item.gross)}</b> via bank account {item.bankCode}</div>
        ) : (
          <ReportTable
            head={vatOn ? ['Description', 'Qty', 'Unit price', 'Net', 'VAT code', 'VAT'] : ['Description', 'Qty', 'Unit price', 'Amount']}
            align={vatOn ? ['l', 'r', 'r', 'r', 'l', 'r'] : ['l', 'r', 'r', 'r']}
            rows={item.lines.map((l) => (vatOn ? [l.description, (l.quantity / 100).toString(), money(l.unitPrice), money(l.net), l.vatCode, money(l.vat)] : [l.description, (l.quantity / 100).toString(), money(l.unitPrice), money(l.net)]))}
            foot={vatOn ? ['Total', '', '', money(item.net), '', money(item.vat)] : ['Total', '', '', money(item.net)]}
          />
        )}
        {!info.money && vatOn && <div className="mt-2 text-right text-[15px] font-semibold">Total due {money(item.gross)}</div>}
        {item.description && <div className="mt-2 text-[12.5px]">Notes: {item.description}</div>}
      </PrintArea>
      {allocations.length > 0 && (
        <div className="mt-3">
          <div className="mb-1 text-[12px] font-semibold text-slate-600 uppercase">Allocations</div>
          <ReportTable
            head={['Date', 'Linked document', 'Amount']}
            align={['l', 'l', 'r']}
            rows={allocations.map((a) => {
              const other = data.items.find((i) => i.id === (a.chargeId === item.id ? a.settlementId : a.chargeId))
              return [ukDate(a.date), other ? `${ITEM_INFO[other.kind].label} ${other.number}` : '', money(a.amount)]
            })}
            foot={['', 'Outstanding', money(itemOutstanding(data, item))]}
          />
        </div>
      )}
    </Modal>
  )
}
