/**
 * Quotations, sales orders and purchase orders. None of these post to the ledgers: a quote becomes a
 * sales order, a sales order is invoiced (in full or in part), and a purchase order is received into
 * stock (goods received note) and then billed. Only the invoice or bill posts.
 */
import { applyBasisPoints, sumPence, type Pence } from '@shared/money'
import { BooksError, changeBooks, newId, nextCounter, readBooks } from './store'
import { addDays, assertOpen, audit, can, createItemInside, lineNet, requireAccount, vatRate, type BooksCtx, type ItemLineInput } from './engine'
import { moveStockInside } from './stock'
import type { BooksData, Item, Order, OrderKind, OrderLine, OrderStatus } from './types'

export const ORDER_INFO: Record<OrderKind, { label: string; prefix: string; contact: 'CUSTOMER' | 'SUPPLIER' }> = {
  QUOTE: { label: 'Quotation', prefix: 'QUO', contact: 'CUSTOMER' },
  SO: { label: 'Sales order', prefix: 'SO', contact: 'CUSTOMER' },
  PO: { label: 'Purchase order', prefix: 'PO', contact: 'SUPPLIER' }
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  DRAFT: 'Draft',
  SENT: 'Sent',
  ACCEPTED: 'Accepted',
  PART_INVOICED: 'Part-invoiced',
  PART_RECEIVED: 'Part-received',
  RECEIVED: 'Received',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled'
}

export interface OrderInput {
  id?: string
  kind: OrderKind
  contactId: string
  date: string
  dueDate: string
  reference: string
  notes: string
  lines: Omit<OrderLine, 'invoiced' | 'received'>[]
}

export function orderTotals(d: BooksData, o: { date: string; lines: Omit<OrderLine, 'invoiced' | 'received'>[] }, vatRegistered: boolean): { net: Pence; vat: Pence; gross: Pence } {
  const nets = o.lines.map((l) => lineNet(l.quantity, l.unitPrice))
  const vats = o.lines.map((l, i) => {
    if (!vatRegistered) return 0
    try {
      return applyBasisPoints(nets[i], vatRate(d, l.vatCode, o.date))
    } catch {
      return 0
    }
  })
  const net = sumPence(nets)
  const vat = sumPence(vats)
  return { net, vat, gross: net + vat }
}

function cleanLines(d: BooksData, lines: OrderInput['lines'], old?: OrderLine[]): OrderLine[] {
  const out: OrderLine[] = []
  lines.forEach((l, i) => {
    if (!l.description.trim() && !l.unitPrice && !l.productId) return
    if (!l.description.trim()) throw new BooksError('Every line needs a description')
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new BooksError('Quantity must be more than zero')
    if (l.unitPrice < 0) throw new BooksError('Unit price cannot be negative')
    requireAccount(d, l.accountCode)
    if (!d.vatCodes.some((v) => v.code === l.vatCode)) throw new BooksError(`Unknown VAT code ${l.vatCode}`)
    if (l.productId && !d.products.some((p) => p.id === l.productId)) throw new BooksError('A line refers to a product that does not exist')
    const line: OrderLine = { description: l.description.trim(), quantity: l.quantity, unitPrice: l.unitPrice, accountCode: l.accountCode, vatCode: l.vatCode, invoiced: old?.[i]?.invoiced ?? 0, received: old?.[i]?.received ?? 0 }
    if (l.productId) line.productId = l.productId
    if (l.departmentCode) line.departmentCode = l.departmentCode
    out.push(line)
  })
  if (!out.length) throw new BooksError('Add at least one line')
  return out
}

function requireOrder(d: BooksData, id: string): Order {
  const o = d.orders.find((x) => x.id === id)
  if (!o) throw new BooksError('Order not found')
  return o
}

/** Can the lines still be edited? Only while nothing has been invoiced, received or converted. */
export function orderEditable(o: Order): boolean {
  if (o.status === 'CANCELLED' || o.status === 'COMPLETED') return false
  return !o.lines.some((l) => l.invoiced || l.received) && !o.toId
}

export async function saveOrder(ctx: BooksCtx, input: OrderInput): Promise<Order> {
  can(ctx, 'write')
  const info = ORDER_INFO[input.kind]
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new BooksError('Enter the date')
  if (input.dueDate && input.dueDate < input.date) throw new BooksError(`The ${input.kind === 'QUOTE' ? 'valid until' : 'delivery'} date is before the ${info.label.toLowerCase()} date`)
  const saved = changeBooks(ctx.company.id, (d) => {
    const contact = d.contacts.find((c) => c.id === input.contactId)
    if (!contact || contact.kind !== info.contact) throw new BooksError(`Choose a ${info.contact.toLowerCase()}`)
    if (!contact.active) throw new BooksError(`${contact.name} is inactive`)
    const now = new Date().toISOString()
    if (input.id) {
      const o = requireOrder(d, input.id)
      if (!orderEditable(o)) throw new BooksError(`${o.number} can no longer be changed: it has been ${o.toId ? 'converted' : o.status === 'CANCELLED' ? 'cancelled' : 'invoiced or received'}`)
      Object.assign(o, { contactId: input.contactId, date: input.date, dueDate: input.dueDate, reference: input.reference.trim(), notes: input.notes.trim(), lines: cleanLines(d, input.lines, o.lines), updatedAt: now })
      return o
    }
    const o: Order = {
      id: newId(),
      kind: input.kind,
      number: `${info.prefix}-${String(nextCounter(d, input.kind)).padStart(5, '0')}`,
      contactId: input.contactId,
      date: input.date,
      dueDate: input.dueDate,
      reference: input.reference.trim(),
      notes: input.notes.trim(),
      lines: cleanLines(d, input.lines),
      status: 'DRAFT',
      invoiceIds: [],
      receipts: [],
      createdBy: ctx.user.displayName,
      createdAt: now,
      updatedAt: now
    }
    d.orders.push(o)
    return o
  })
  await audit(ctx, input.id ? 'UPDATE' : 'CREATE', info.label, `${input.id ? 'Updated' : 'Created'} ${info.label.toLowerCase()} ${saved.number} (not posted to the ledgers)`, saved.id)
  return saved
}

const MANUAL: Record<OrderKind, Partial<Record<OrderStatus, OrderStatus[]>>> = {
  QUOTE: { DRAFT: ['SENT', 'ACCEPTED', 'CANCELLED'], SENT: ['ACCEPTED', 'CANCELLED', 'DRAFT'], ACCEPTED: ['CANCELLED', 'SENT'] },
  SO: { DRAFT: ['SENT', 'ACCEPTED', 'CANCELLED'], SENT: ['ACCEPTED', 'CANCELLED'], ACCEPTED: ['CANCELLED'] },
  PO: { DRAFT: ['SENT', 'CANCELLED'], SENT: ['CANCELLED', 'DRAFT'] }
}

export function allowedStatuses(o: Order): OrderStatus[] {
  if (o.lines.some((l) => l.invoiced || l.received) || o.toId) return []
  return MANUAL[o.kind][o.status] ?? []
}

export async function setOrderStatus(ctx: BooksCtx, id: string, status: OrderStatus): Promise<void> {
  can(ctx, 'write')
  const o = changeBooks(ctx.company.id, (d) => {
    const order = requireOrder(d, id)
    if (!allowedStatuses(order).includes(status)) throw new BooksError(`${order.number} cannot go from ${STATUS_LABEL[order.status]} to ${STATUS_LABEL[status]}`)
    order.status = status
    order.updatedAt = new Date().toISOString()
    return order
  })
  await audit(ctx, 'STATUS', ORDER_INFO[o.kind].label, `${ORDER_INFO[o.kind].label} ${o.number} marked ${STATUS_LABEL[status].toLowerCase()}`, id)
}

/** Turn a quotation into a sales order with the same lines. The quote is then completed. */
export async function convertQuoteToOrder(ctx: BooksCtx, quoteId: string, date: string): Promise<Order> {
  can(ctx, 'write')
  const so = changeBooks(ctx.company.id, (d) => {
    const q = requireOrder(d, quoteId)
    if (q.kind !== 'QUOTE') throw new BooksError('Only a quotation can be converted to a sales order')
    if (q.status === 'CANCELLED' || q.status === 'COMPLETED') throw new BooksError(`${q.number} is ${STATUS_LABEL[q.status].toLowerCase()}`)
    if (q.dueDate && q.dueDate < date && q.status !== 'ACCEPTED') throw new BooksError(`${q.number} expired on ${q.dueDate}. Mark it accepted first if the customer has agreed to it.`)
    const now = new Date().toISOString()
    const order: Order = {
      ...structuredClone(q),
      id: newId(),
      kind: 'SO',
      number: `SO-${String(nextCounter(d, 'SO')).padStart(5, '0')}`,
      date,
      dueDate: '',
      status: 'ACCEPTED',
      fromId: q.id,
      toId: undefined,
      invoiceIds: [],
      receipts: [],
      lines: q.lines.map((l) => ({ ...l, invoiced: 0, received: 0 })),
      createdBy: ctx.user.displayName,
      createdAt: now,
      updatedAt: now
    }
    d.orders.push(order)
    q.status = 'COMPLETED'
    q.toId = order.id
    q.updatedAt = now
    return order
  })
  await audit(ctx, 'CONVERT', 'Quotation', `Converted quotation to sales order ${so.number}`, quoteId)
  return so
}

function updateProgress(o: Order): void {
  const all = (f: (l: OrderLine) => boolean) => o.lines.every(f)
  const any = (f: (l: OrderLine) => boolean) => o.lines.some(f)
  if (all((l) => l.invoiced >= l.quantity) && (o.kind !== 'PO' || all((l) => l.received >= l.quantity || !l.productId))) o.status = 'COMPLETED'
  else if (any((l) => l.invoiced > 0)) o.status = 'PART_INVOICED'
  else if (o.kind === 'PO' && all((l) => l.received >= l.quantity)) o.status = 'RECEIVED'
  else if (o.kind === 'PO' && any((l) => l.received > 0)) o.status = 'PART_RECEIVED'
}

/** Invoice all or part of a sales order. quantities[i] is the quantity to invoice on line i (hundredths). */
export async function invoiceSalesOrder(ctx: BooksCtx, orderId: string, date: string, quantities: number[], reference = ''): Promise<Item> {
  can(ctx, 'write')
  await assertOpen(ctx, date)
  const result = changeBooks(ctx.company.id, (d) => {
    const o = requireOrder(d, orderId)
    if (o.kind !== 'SO') throw new BooksError('Only a sales order can be invoiced')
    if (o.status === 'CANCELLED' || o.status === 'COMPLETED') throw new BooksError(`${o.number} is ${STATUS_LABEL[o.status].toLowerCase()}`)
    const lines: ItemLineInput[] = []
    o.lines.forEach((l, i) => {
      const q = quantities[i] ?? 0
      if (!q) return
      if (!Number.isInteger(q) || q < 0) throw new BooksError('Quantities must be positive')
      if (q > l.quantity - l.invoiced) throw new BooksError(`Line "${l.description}": only ${(l.quantity - l.invoiced) / 100} left to invoice`)
      lines.push({ productId: l.productId, description: l.description, quantity: q, unitPrice: l.unitPrice, accountCode: l.accountCode, vatCode: l.vatCode, departmentCode: l.departmentCode })
    })
    if (!lines.length) throw new BooksError('Enter a quantity to invoice on at least one line')
    const contact = d.contacts.find((c) => c.id === o.contactId)!
    const item = createItemInside(d, ctx, { kind: 'SI', contactId: o.contactId, date, dueDate: addDays(date, contact.paymentTermsDays), reference: reference || o.reference || o.number, description: `From sales order ${o.number}`, lines })
    o.lines.forEach((l, i) => (l.invoiced += quantities[i] ?? 0))
    o.invoiceIds.push(item.id)
    updateProgress(o)
    o.updatedAt = new Date().toISOString()
    return { item, order: o }
  })
  await audit(ctx, 'POST', 'Sales invoice', `Posted sales invoice ${result.item.number} from sales order ${result.order.number} (${STATUS_LABEL[result.order.status].toLowerCase()})`, result.item.id)
  return result.item
}

/** Record goods received against a purchase order: stock items come into stock at the order price. */
export async function receiveGoods(ctx: BooksCtx, orderId: string, date: string, quantities: number[]): Promise<string> {
  can(ctx, 'write')
  await assertOpen(ctx, date)
  const grn = changeBooks(ctx.company.id, (d) => {
    const o = requireOrder(d, orderId)
    if (o.kind !== 'PO') throw new BooksError('Goods can only be received against a purchase order')
    if (o.status === 'CANCELLED' || o.status === 'COMPLETED') throw new BooksError(`${o.number} is ${STATUS_LABEL[o.status].toLowerCase()}`)
    const supplier = d.contacts.find((c) => c.id === o.contactId)
    const number = `GRN-${String(nextCounter(d, 'GRN')).padStart(5, '0')}`
    const id = newId()
    const lines: { lineIndex: number; quantity: number }[] = []
    o.lines.forEach((l, i) => {
      const q = quantities[i] ?? 0
      if (!q) return
      if (!Number.isInteger(q) || q < 0) throw new BooksError('Quantities must be positive')
      if (q > l.quantity - l.received) throw new BooksError(`Line "${l.description}": only ${(l.quantity - l.received) / 100} still to be delivered`)
      l.received += q
      lines.push({ lineIndex: i, quantity: q })
      if (l.productId) moveStockInside(d, ctx, { productId: l.productId, date, type: 'GOODS_RECEIVED', quantity: q, inCost: lineNet(q, l.unitPrice), reference: number, reason: `${o.number} – ${supplier?.name ?? ''}`, sourceId: id })
    })
    if (!lines.length) throw new BooksError('Enter the quantity delivered on at least one line')
    o.receipts.push({ id, number, date, lines, createdBy: ctx.user.displayName })
    updateProgress(o)
    o.updatedAt = new Date().toISOString()
    return { number, order: o.number }
  })
  await audit(ctx, 'RECEIVE', 'Purchase order', `Goods received ${grn.number} against ${grn.order}`, orderId)
  return grn.number
}

/** Quantity of a purchase order line that can be billed now. Stock items must be received first. */
export function billable(l: OrderLine): number {
  return (l.productId ? l.received : l.quantity) - l.invoiced
}

/** Turn received goods (and any services) on a purchase order into a supplier bill. */
export async function billPurchaseOrder(ctx: BooksCtx, orderId: string, date: string, supplierRef: string, quantities: number[]): Promise<Item> {
  can(ctx, 'write')
  if (!supplierRef.trim()) throw new BooksError("Enter the supplier's invoice number")
  await assertOpen(ctx, date)
  const result = changeBooks(ctx.company.id, (d) => {
    const o = requireOrder(d, orderId)
    if (o.kind !== 'PO') throw new BooksError('Only a purchase order can be turned into a bill')
    if (o.status === 'CANCELLED' || o.status === 'COMPLETED') throw new BooksError(`${o.number} is ${STATUS_LABEL[o.status].toLowerCase()}`)
    const lines: ItemLineInput[] = []
    o.lines.forEach((l, i) => {
      const q = quantities[i] ?? 0
      if (!q) return
      if (!Number.isInteger(q) || q < 0) throw new BooksError('Quantities must be positive')
      if (q > billable(l)) throw new BooksError(`Line "${l.description}": only ${billable(l) / 100} can be billed${l.productId ? ' (receive the goods first)' : ''}`)
      // Stock was already brought in by the goods received note, so the bill must not add it again.
      lines.push({ productId: l.productId, description: l.description, quantity: q, unitPrice: l.unitPrice, accountCode: l.accountCode, vatCode: l.vatCode, departmentCode: l.departmentCode, skipStock: true })
    })
    if (!lines.length) throw new BooksError('Enter a quantity to bill on at least one line')
    const supplier = d.contacts.find((c) => c.id === o.contactId)!
    const item = createItemInside(d, ctx, { kind: 'PI', contactId: o.contactId, date, dueDate: addDays(date, supplier.paymentTermsDays), reference: supplierRef.trim(), description: `From purchase order ${o.number}`, lines })
    o.lines.forEach((l, i) => (l.invoiced += quantities[i] ?? 0))
    o.invoiceIds.push(item.id)
    updateProgress(o)
    o.updatedAt = new Date().toISOString()
    return { item, order: o }
  })
  await audit(ctx, 'POST', 'Supplier bill', `Posted supplier bill ${result.item.number} from purchase order ${result.order.number}`, result.item.id)
  return result.item
}

export interface OutstandingPoRow {
  order: Order
  supplier: string
  line: OrderLine
  toReceive: number
  toBill: number
  valueToReceive: Pence
}

/** Purchase order lines still waiting for delivery or for the supplier's bill. */
export function outstandingPurchaseOrders(d: BooksData): OutstandingPoRow[] {
  const names = new Map(d.contacts.map((c) => [c.id, c.name]))
  const rows: OutstandingPoRow[] = []
  for (const o of d.orders.filter((x) => x.kind === 'PO' && x.status !== 'CANCELLED' && x.status !== 'COMPLETED')) {
    for (const l of o.lines) {
      const toReceive = l.productId ? l.quantity - l.received : 0
      const toBill = l.quantity - l.invoiced
      if (toReceive <= 0 && toBill <= 0) continue
      rows.push({ order: o, supplier: names.get(o.contactId) ?? '', line: l, toReceive, toBill, valueToReceive: lineNet(Math.max(toReceive, 0), l.unitPrice) })
    }
  }
  return rows.sort((a, b) => (a.order.dueDate || a.order.date).localeCompare(b.order.dueDate || b.order.date))
}

export function ordersOf(companyId: string, kind: OrderKind): Order[] {
  return readBooks(companyId).orders.filter((o) => o.kind === kind)
}
