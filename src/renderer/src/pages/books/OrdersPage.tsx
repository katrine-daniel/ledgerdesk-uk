import { useState } from 'react'
import { Plus, Printer } from 'lucide-react'
import { DataTable } from '../../components/DataTable'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { addDays, ITEM_INFO } from '../../books/engine'
import {
  allowedStatuses,
  billable,
  billPurchaseOrder,
  convertQuoteToOrder,
  invoiceSalesOrder,
  ORDER_INFO,
  orderEditable,
  orderTotals,
  outstandingPurchaseOrders,
  receiveGoods,
  saveOrder,
  setOrderStatus,
  STATUS_LABEL
} from '../../books/orders'
import type { BooksData, Order, OrderKind, OrderStatus } from '../../books/types'
import { ContactSelect, DateInput, NoCompany, ReportTable, SubTabs, money, today, ukDate, useBooks } from '../../books/ui'
import { blankLine, fromStored, LineEditor, toStored, type EditLine } from './LineEditor'
import { parseQty, qty } from './ProductsPage'
import { PrintArea } from './print'

type Mode = 'SALES' | 'PURCHASE'
type Tab = 'quotes' | 'orders' | 'form' | 'outstanding'

const TONE: Record<OrderStatus, 'slate' | 'amber' | 'green' | 'red' | 'purple'> = {
  DRAFT: 'slate',
  SENT: 'purple',
  ACCEPTED: 'purple',
  PART_INVOICED: 'amber',
  PART_RECEIVED: 'amber',
  RECEIVED: 'purple',
  COMPLETED: 'green',
  CANCELLED: 'red'
}

export function OrdersPage({ mode }: { mode: Mode }) {
  const { data, ctx } = useBooks()
  const sales = mode === 'SALES'
  const [tab, setTab] = useState<Tab>(sales ? 'quotes' : 'orders')
  const [editing, setEditing] = useState<{ kind: OrderKind; order?: Order } | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  if (!data || !ctx) return <NoCompany />
  const open = (kind: OrderKind, order?: Order) => {
    setEditing({ kind, order })
    setTab('form')
  }
  const tabs: { id: Tab; label: string }[] = sales
    ? [{ id: 'quotes', label: 'Quotations' }, { id: 'orders', label: 'Sales orders' }]
    : [{ id: 'orders', label: 'Purchase orders' }, { id: 'outstanding', label: 'Outstanding POs' }]
  if (tab === 'form') tabs.push({ id: 'form', label: editing?.order ? `Edit ${editing.order.number}` : `New ${ORDER_INFO[editing?.kind ?? 'QUOTE'].label.toLowerCase()}` })
  const viewOrder = viewing ? data.orders.find((o) => o.id === viewing) : undefined
  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={sales ? 'Quotes & Sales Orders' : 'Purchase Orders'}
        info={sales ? 'quotation' : 'purchaseOrder'}
        subtitle={sales ? 'Quotations and sales orders. They do not post to the ledgers until invoiced.' : 'Orders to suppliers, goods received and turning orders into bills'}
        actions={
          sales ? (
            <>
              <button className="btn" onClick={() => open('QUOTE')}><Plus size={13} /> New quotation</button>
              <button className="btn btn-primary" onClick={() => open('SO')}><Plus size={13} /> New sales order</button>
            </>
          ) : (
            <button className="btn btn-primary" onClick={() => open('PO')}><Plus size={13} /> New purchase order</button>
          )
        }
      />
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={tabs} />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'quotes' && <OrderList data={data} kind="QUOTE" onOpen={(o) => setViewing(o.id)} />}
        {tab === 'orders' && <OrderList data={data} kind={sales ? 'SO' : 'PO'} onOpen={(o) => setViewing(o.id)} />}
        {tab === 'outstanding' && <Outstanding data={data} onOpen={(o) => setViewing(o.id)} />}
        {tab === 'form' && editing && (
          <OrderForm
            key={editing.order?.id ?? editing.kind}
            data={data}
            kind={editing.kind}
            order={editing.order}
            onDone={(saved) => {
              setTab(editing.kind === 'QUOTE' ? 'quotes' : 'orders')
              setEditing(null)
              if (saved) setViewing(saved.id)
            }}
          />
        )}
      </div>
      {viewOrder && (
        <OrderView
          data={data}
          order={viewOrder}
          onClose={() => setViewing(null)}
          onEdit={() => { setViewing(null); open(viewOrder.kind, viewOrder) }}
          onOpenOrder={(id) => { setViewing(id); setTab(data.orders.find((o) => o.id === id)?.kind === 'QUOTE' ? 'quotes' : 'orders') }}
        />
      )}
    </div>
  )
}

const NOTES: Record<OrderKind, string> = {
  QUOTE: 'A quotation tells a customer what you would charge. It does not post anything to the accounts. When the customer accepts, convert it into a sales order; the sales order is then invoiced in full or in part.',
  SO: 'A sales order records what the customer has agreed to buy. Nothing is posted until you invoice it. You can invoice part of an order (for example when only some goods are ready) and the rest later.',
  PO: 'A purchase order is what you ask a supplier to deliver. Nothing posts when you raise it. When the goods arrive, record a goods received note: stock items come into stock. When the supplier\'s bill arrives, turn the order into a bill, which posts to the purchase ledger.'
}

function OrderList({ data, kind, onOpen }: { data: BooksData; kind: OrderKind; onOpen: (o: Order) => void }) {
  const { company } = useApp()
  const [filter, setFilter] = useState<'open' | 'all'>('open')
  const contacts = new Map(data.contacts.map((c) => [c.id, c.name]))
  const rows = data.orders
    .filter((o) => o.kind === kind && (filter === 'all' || (o.status !== 'COMPLETED' && o.status !== 'CANCELLED')))
    .map((o) => ({ ...o, total: orderTotals(data, o, !!company?.vatRegistered).gross }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  const info = ORDER_INFO[kind]
  return (
    <div className="flex h-full flex-col p-3">
      <BeginnerNote title={info.label}>{NOTES[kind]}</BeginnerNote>
      <div className="my-2 flex items-center gap-2 text-[12.5px]">
        Show
        <select className="input w-48" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="open">Open only</option>
          <option value="all">Everything, including completed and cancelled</option>
        </select>
        <span className="text-slate-500">Double-click to view, print, convert or invoice.</span>
      </div>
      <div className="min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(o) => o.id}
          onOpen={onOpen}
          emptyText={`No ${info.label.toLowerCase()}s yet. Use the button at the top right to create one.`}
          columns={[
            { key: 'no', header: 'Number', width: 100, value: (o) => o.number },
            { key: 'date', header: 'Date', width: 95, value: (o) => o.date, render: (o) => ukDate(o.date) },
            { key: 'c', header: info.contact === 'CUSTOMER' ? 'Customer' : 'Supplier', width: 220, value: (o) => contacts.get(o.contactId) ?? '' },
            { key: 'ref', header: 'Reference', width: 120, value: (o) => o.reference },
            { key: 'due', header: kind === 'QUOTE' ? 'Valid until' : 'Delivery', width: 95, value: (o) => o.dueDate, render: (o) => ukDate(o.dueDate) },
            { key: 'tot', header: 'Total', width: 105, align: 'right', value: (o) => o.total, render: (o) => money(o.total) },
            {
              key: 'st', header: 'Status', width: 120, value: (o) => STATUS_LABEL[o.status],
              render: (o) => <Badge tone={kind === 'QUOTE' && o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && o.dueDate && o.dueDate < today() ? 'red' : TONE[o.status]}>{kind === 'QUOTE' && o.status === 'COMPLETED' ? 'Converted' : kind === 'QUOTE' && o.dueDate && o.dueDate < today() && o.status !== 'COMPLETED' && o.status !== 'CANCELLED' ? 'Expired' : STATUS_LABEL[o.status]}</Badge>
            }
          ]}
        />
      </div>
    </div>
  )
}

function OrderForm({ data, kind, order, onDone }: { data: BooksData; kind: OrderKind; order?: Order; onDone: (saved?: Order) => void }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canWrite = useCan('write')
  const info = ORDER_INFO[kind]
  const side = info.contact === 'CUSTOMER' ? 'SALES' : 'PURCHASES'
  const vatOn = !!company?.vatRegistered
  const [contactId, setContactId] = useState(order?.contactId ?? '')
  const [date, setDate] = useState(order?.date ?? today())
  const [dueDate, setDueDate] = useState(order?.dueDate ?? (kind === 'QUOTE' ? addDays(today(), 30) : ''))
  const [reference, setReference] = useState(order?.reference ?? '')
  const [notes, setNotes] = useState(order?.notes ?? '')
  const [lines, setLines] = useState<EditLine[]>(order ? order.lines.map(fromStored) : [blankLine(side, vatOn)])
  const contact = data.contacts.find((c) => c.id === contactId)
  const save = async () => {
    if (!ctx) return
    const saved = await run(() => saveOrder(ctx, { id: order?.id, kind, contactId, date, dueDate, reference, notes, lines: toStored(lines) }), `${info.label} saved`)
    if (saved) onDone(saved)
  }
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title={info.label}>{NOTES[kind]}</BeginnerNote>
      <div className="panel grid grid-cols-4 gap-3 p-3">
        <Field label={info.contact === 'CUSTOMER' ? 'Customer' : 'Supplier'} required className="col-span-2">
          <ContactSelect data={data} kind={info.contact} value={contactId} onChange={(id) => { setContactId(id); const c = data.contacts.find((x) => x.id === id); setLines((ls) => ls.map((l) => (l.description || l.unitPrice ? l : blankLine(side, vatOn, c)))) }} />
        </Field>
        <Field label="Date" required><DateInput value={date} onChange={setDate} /></Field>
        <Field label={kind === 'QUOTE' ? 'Valid until' : 'Delivery date'}><DateInput value={dueDate} onChange={setDueDate} /></Field>
        <Field label={kind === 'PO' ? 'Your reference' : 'Customer reference'}><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        <Field label="Notes (printed on the document)" className="col-span-3"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" /></Field>
      </div>
      <LineEditor data={data} side={side} lines={lines} onChange={setLines} date={date} vatOn={vatOn} contact={contact} />
      <div className="flex justify-end gap-2">
        <button className="btn" onClick={() => onDone()}>Cancel</button>
        <button className="btn btn-primary" disabled={!canWrite || !contactId} onClick={save}>Save {info.label.toLowerCase()}</button>
      </div>
    </div>
  )
}

function OrderView({ data, order, onClose, onEdit, onOpenOrder }: { data: BooksData; order: Order; onClose: () => void; onEdit: () => void; onOpenOrder: (id: string) => void }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canWrite = useCan('write')
  const [action, setAction] = useState<'invoice' | 'receive' | 'bill' | null>(null)
  const info = ORDER_INFO[order.kind]
  const contact = data.contacts.find((c) => c.id === order.contactId)
  const vatOn = !!company?.vatRegistered
  const totals = orderTotals(data, order, vatOn)
  const closed = order.status === 'CANCELLED' || order.status === 'COMPLETED'
  const statusButtons = allowedStatuses(order)
  const label = (s: OrderStatus) => (s === 'SENT' ? (order.kind === 'PO' ? 'Mark ordered (sent)' : 'Mark sent') : s === 'ACCEPTED' ? 'Mark accepted' : s === 'CANCELLED' ? 'Cancel' : s === 'DRAFT' ? 'Back to draft' : STATUS_LABEL[s])
  return (
    <Modal
      title={`${info.label} ${order.number}`}
      onClose={onClose}
      width={880}
      footer={
        <>
          <span className="mr-auto flex flex-wrap gap-2">
            {canWrite && orderEditable(order) && <button className="btn" onClick={onEdit}>Edit</button>}
            {canWrite && statusButtons.map((s) => (
              <button key={s} className={`btn ${s === 'CANCELLED' ? 'btn-danger' : ''}`} onClick={() => ctx && run(() => setOrderStatus(ctx, order.id, s), `${order.number}: ${STATUS_LABEL[s].toLowerCase()}`)}>{label(s)}</button>
            ))}
            {canWrite && order.kind === 'QUOTE' && !closed && (
              <button className="btn btn-primary" onClick={async () => { if (!ctx) return; const so = await run(() => convertQuoteToOrder(ctx, order.id, today()), 'Converted to a sales order'); if (so) onOpenOrder(so.id) }}>Convert to sales order</button>
            )}
            {canWrite && order.kind === 'SO' && !closed && <button className="btn btn-primary" onClick={() => setAction('invoice')}>Invoice…</button>}
            {canWrite && order.kind === 'PO' && !closed && order.lines.some((l) => l.received < l.quantity) && <button className="btn btn-primary" onClick={() => setAction('receive')}>Receive goods…</button>}
            {canWrite && order.kind === 'PO' && !closed && order.lines.some((l) => billable(l) > 0) && <button className="btn btn-primary" onClick={() => setAction('bill')}>Create bill…</button>}
          </span>
          <button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button>
          <button className="btn" onClick={onClose}>Close</button>
        </>
      }
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[12.5px]">
        <Badge tone={TONE[order.status]}>{order.kind === 'QUOTE' && order.status === 'COMPLETED' ? 'Converted' : STATUS_LABEL[order.status]}</Badge>
        <span className="text-slate-500">Not posted to the ledgers{order.invoiceIds.length ? '; the invoices/bills below are.' : '.'}</span>
        {order.fromId && <button className="text-accent-700 underline" onClick={() => onOpenOrder(order.fromId!)}>From {data.orders.find((o) => o.id === order.fromId)?.number}</button>}
        {order.toId && <button className="text-accent-700 underline" onClick={() => onOpenOrder(order.toId!)}>Became {data.orders.find((o) => o.id === order.toId)?.number}</button>}
      </div>
      <PrintArea>
        <div className="flex justify-between text-[12.5px]">
          <div>
            <div className="text-[16px] font-semibold text-navy-900">{company?.name}</div>
            <div>{company?.addressLine1}{company?.addressLine2 ? `, ${company.addressLine2}` : ''}</div>
            <div>{company?.town} {company?.postcode}</div>
            {company?.vatNumber && <div>VAT reg. {company.vatNumber}</div>}
          </div>
          <div className="text-right">
            <div className="text-[18px] font-semibold uppercase">{info.label}</div>
            <div>Number: <b>{order.number}</b></div>
            <div>Date: {ukDate(order.date)}</div>
            {order.dueDate && <div>{order.kind === 'QUOTE' ? 'Valid until' : 'Delivery'}: {ukDate(order.dueDate)}</div>}
            {order.reference && <div>Reference: {order.reference}</div>}
          </div>
        </div>
        <div className="my-3 text-[12.5px]">
          <div className="font-semibold">{info.contact === 'CUSTOMER' ? 'To' : 'Supplier'}: {contact?.name}</div>
          <div>{[contact?.addressLine1, contact?.addressLine2, contact?.town, contact?.postcode].filter(Boolean).join(', ')}</div>
        </div>
        <ReportTable
          head={['Description', 'Qty', 'Unit price', 'Net', ...(order.kind === 'PO' ? ['Received'] : []), ...(order.kind !== 'QUOTE' ? [order.kind === 'PO' ? 'Billed' : 'Invoiced'] : [])]}
          align={['l', 'r', 'r', 'r', 'r', 'r']}
          rows={order.lines.map((l) => [l.description, qty(l.quantity), money(l.unitPrice), money(Math.round((l.quantity * l.unitPrice) / 100)), ...(order.kind === 'PO' ? [qty(l.received)] : []), ...(order.kind !== 'QUOTE' ? [qty(l.invoiced)] : [])])}
        />
        <div className="mt-2 text-right text-[13px]">
          <div>Net {money(totals.net)}</div>
          {vatOn && <div>VAT {money(totals.vat)}</div>}
          <div className="text-[15px] font-semibold">Total {money(totals.gross)}</div>
        </div>
        {order.notes && <div className="mt-2 text-[12.5px]">Notes: {order.notes}</div>}
        {order.kind === 'QUOTE' && <div className="mt-3 text-[11.5px] text-slate-500">This quotation is not a VAT invoice.</div>}
      </PrintArea>
      {(order.invoiceIds.length > 0 || order.receipts.length > 0) && (
        <div className="mt-3 grid grid-cols-2 gap-3">
          {order.receipts.length > 0 && (
            <div>
              <div className="mb-1 text-[12px] font-semibold text-slate-600 uppercase">Goods received</div>
              <ReportTable head={['GRN', 'Date', 'Lines']} rows={order.receipts.map((r) => [r.number, ukDate(r.date), r.lines.map((x) => `${qty(x.quantity)} × ${order.lines[x.lineIndex]?.description}`).join('; ')])} />
            </div>
          )}
          {order.invoiceIds.length > 0 && (
            <div>
              <div className="mb-1 text-[12px] font-semibold text-slate-600 uppercase">{order.kind === 'PO' ? 'Bills' : 'Invoices'} (posted)</div>
              <ReportTable head={['Number', 'Date', 'Total']} align={['l', 'l', 'r']} rows={order.invoiceIds.map((id) => data.items.find((i) => i.id === id)).filter(Boolean).map((i) => [`${ITEM_INFO[i!.kind].label} ${i!.number}${i!.voided ? ' (void)' : ''}`, ukDate(i!.date), money(i!.gross)])} />
            </div>
          )}
        </div>
      )}
      {action && <QuantityDialog data={data} order={order} action={action} onClose={() => setAction(null)} />}
    </Modal>
  )
}

function QuantityDialog({ order, action, onClose }: { data: BooksData; order: Order; action: 'invoice' | 'receive' | 'bill'; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const remaining = (i: number) => {
    const l = order.lines[i]
    return action === 'receive' ? l.quantity - l.received : action === 'bill' ? billable(l) : l.quantity - l.invoiced
  }
  const [date, setDate] = useState(today())
  const [ref, setRef] = useState('')
  const [q, setQ] = useState<string[]>(order.lines.map((_, i) => String(Math.max(remaining(i), 0) / 100)))
  const title = action === 'invoice' ? `Invoice sales order ${order.number}` : action === 'receive' ? `Goods received against ${order.number}` : `Create supplier bill from ${order.number}`
  const go = async () => {
    if (!ctx) return
    const quantities = q.map((x) => (x.trim() ? parseQty(x) : 0))
    const ok =
      action === 'invoice'
        ? await run(() => invoiceSalesOrder(ctx, order.id, date, quantities, ref).then((i) => i.number), 'Sales invoice posted')
        : action === 'receive'
          ? await run(() => receiveGoods(ctx, order.id, date, quantities), 'Goods received')
          : await run(() => billPurchaseOrder(ctx, order.id, date, ref, quantities).then((i) => i.number), 'Supplier bill posted')
    if (ok) onClose()
  }
  return (
    <Modal
      title={title}
      onClose={onClose}
      width={720}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={go}>{action === 'receive' ? 'Record goods received' : action === 'bill' ? 'Post bill' : 'Post invoice'}</button>
        </>
      }
    >
      <BeginnerNote>
        {action === 'invoice' && 'Enter how much of each line to invoice now. Leave the full quantity for a complete invoice, or reduce it to invoice part of the order; the rest stays on the order to invoice later.'}
        {action === 'receive' && 'Enter what was actually delivered. Stock items come into stock at the order price. Nothing is posted to the ledgers until the supplier\'s bill is entered.'}
        {action === 'bill' && "Enter the supplier's invoice number and the quantities on their bill. Stock items can only be billed once received. The bill posts to the purchase ledger; stock is not added twice."}
      </BeginnerNote>
      <div className="my-3 grid grid-cols-2 gap-3">
        <Field label="Date" required><DateInput value={date} onChange={setDate} /></Field>
        {action !== 'receive' && <Field label={action === 'bill' ? "Supplier's invoice number" : 'Reference (optional)'} required={action === 'bill'}><input className="input" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>}
      </div>
      <ReportTable
        head={['Description', 'Ordered', action === 'receive' ? 'Received so far' : 'Done so far', 'Remaining', action === 'receive' ? 'Received now' : action === 'bill' ? 'Bill now' : 'Invoice now']}
        align={['l', 'r', 'r', 'r', 'r']}
        rows={order.lines.map((l, i) => [
          l.description,
          qty(l.quantity),
          qty(action === 'receive' ? l.received : l.invoiced),
          qty(Math.max(remaining(i), 0)),
          <input key="q" className="input num ml-auto w-24 text-right" value={q[i]} disabled={remaining(i) <= 0} onChange={(e) => setQ((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))} aria-label={`Quantity for ${l.description}`} />
        ])}
      />
    </Modal>
  )
}

function Outstanding({ data, onOpen }: { data: BooksData; onOpen: (o: Order) => void }) {
  const { company } = useApp()
  const rows = outstandingPurchaseOrders(data)
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Outstanding purchase orders">Every purchase order line still waiting for the goods to arrive, or for the supplier's bill. Overdue deliveries are shown in red.</BeginnerNote>
      <div className="flex justify-end"><button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button></div>
      <PrintArea>
        <div className="panel">
          <div className="panel-title">{company?.name} — Outstanding purchase orders at {ukDate(today())}</div>
          <ReportTable
            head={['PO', 'Supplier', 'Delivery', 'Item', 'Ordered', 'Received', 'Billed', 'To receive', 'Value to receive']}
            align={['l', 'l', 'l', 'l', 'r', 'r', 'r', 'r', 'r']}
            rows={rows.map((r) => [
              <button key="n" className="text-accent-700 underline" onClick={() => onOpen(r.order)}>{r.order.number}</button>,
              r.supplier,
              <span key="d" className={r.order.dueDate && r.order.dueDate < today() && r.toReceive > 0 ? 'font-semibold text-red-700' : ''}>{ukDate(r.order.dueDate)}</span>,
              r.line.description,
              qty(r.line.quantity),
              qty(r.line.received),
              qty(r.line.invoiced),
              qty(r.toReceive),
              money(r.valueToReceive)
            ])}
          />
        </div>
      </PrintArea>
    </div>
  )
}
