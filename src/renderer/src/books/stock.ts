/**
 * Products and stock. Stock quantities and values are tracked per product using weighted average
 * cost (AVCO): every receipt into stock re-averages the cost, and every issue out of stock is costed
 * at the average at that moment, in the order movements are entered.
 *
 * As in Sage 50, stock movements do not post to the nominal ledger by themselves: purchases go to
 * the purchases account and sales to the sales account. At each period end the accountant posts a
 * closing stock journal (Dr 1000 / Cr 5201), carried forward the next day as opening stock
 * (Dr 5200 / Cr 1000), so cost of sales = opening stock + purchases − closing stock.
 */
import { sumPence, type Pence } from '@shared/money'
import { SYSTEM } from './defaults'
import { accountBalance } from './reports'
import { BooksError, changeBooks, newId, nextCounter, readBooks } from './store'
import { addDays, assertOpen, audit, can, lineNet, mulDiv, post, requireAccount, reverseInside, sysCode, type BooksCtx } from './engine'
import { api } from '../lib/api'
import type { BooksData, Product, StockMove, StockMoveType, Txn, TxnLine } from './types'

export function emptyProduct(): Product {
  return {
    id: '',
    code: '',
    description: '',
    type: 'STOCK',
    unit: 'each',
    salesPrice: 0,
    costPrice: 0,
    vatCode: 'S',
    salesAccount: '4000',
    purchaseAccount: '5000',
    reorderLevel: 0,
    reorderQuantity: 0,
    active: true,
    createdAt: ''
  }
}

export const PRODUCT_TYPE_LABEL: Record<Product['type'], string> = { STOCK: 'Stock item', NON_STOCK: 'Non-stock item', SERVICE: 'Service' }

export const MOVE_LABEL: Record<StockMoveType, string> = {
  OPENING: 'Opening stock',
  ADJ_IN: 'Adjustment in',
  ADJ_OUT: 'Adjustment out',
  SALE: 'Sale',
  SALE_RETURN: 'Customer return',
  PURCHASE: 'Purchase',
  PURCHASE_RETURN: 'Return to supplier',
  GOODS_RECEIVED: 'Goods received',
  VOID: 'Void (reversal)'
}

/** Quantity (hundredths) and value (pence) of a product in stock, optionally as at a date. */
export function stockPosition(d: BooksData, productId: string, asAt?: string): { quantity: number; value: Pence } {
  let quantity = 0
  let value = 0
  for (const m of d.stockMoves) {
    if (m.productId !== productId || (asAt && m.date > asAt)) continue
    quantity += m.quantity
    value += m.cost
  }
  return { quantity, value }
}

/** Average unit cost in pence (rounded), or the product's cost price when nothing is in stock. */
export function averageCost(d: BooksData, product: Product, asAt?: string): Pence {
  const p = stockPosition(d, product.id, asAt)
  return p.quantity > 0 ? mulDiv(p.value, 100, p.quantity) : product.costPrice
}

/** Cost of issuing a quantity out of stock at the current average cost. */
export function issueCost(d: BooksData, product: Product, quantity: number): Pence {
  const p = stockPosition(d, product.id)
  if (p.quantity <= 0) return lineNet(quantity, product.costPrice)
  if (quantity <= p.quantity) return mulDiv(p.value, quantity, p.quantity)
  return p.value + lineNet(quantity - p.quantity, product.costPrice)
}

export function requireProduct(d: BooksData, productId: string): Product {
  const p = d.products.find((x) => x.id === productId)
  if (!p) throw new BooksError('Product not found')
  return p
}

/** Record a movement. Quantity is positive in, negative out; cost for issues is worked out here. */
export function moveStockInside(
  d: BooksData,
  ctx: BooksCtx,
  input: { productId: string; date: string; type: StockMoveType; quantity: number; inCost?: Pence; reference: string; reason: string; sourceId?: string }
): StockMove | null {
  const product = requireProduct(d, input.productId)
  if (product.type !== 'STOCK') return null
  if (!Number.isInteger(input.quantity) || input.quantity === 0) throw new BooksError('Enter a quantity')
  const cost = input.quantity > 0 ? (input.inCost ?? lineNet(input.quantity, product.costPrice)) : -issueCost(d, product, -input.quantity)
  const move: StockMove = {
    id: newId(),
    seq: nextCounter(d, 'stockMove'),
    productId: product.id,
    date: input.date,
    type: input.type,
    quantity: input.quantity,
    cost,
    reference: input.reference,
    reason: input.reason,
    sourceId: input.sourceId,
    createdBy: ctx.user.displayName,
    createdAt: new Date().toISOString()
  }
  d.stockMoves.push(move)
  return move
}

/** Undo every stock movement made by a document (used when it is voided). */
export function reverseStockForSource(d: BooksData, ctx: BooksCtx, sourceId: string, date: string): void {
  for (const m of d.stockMoves.filter((x) => x.sourceId === sourceId && !x.reversed && x.type !== 'VOID')) {
    m.reversed = true
    d.stockMoves.push({ ...m, id: newId(), seq: nextCounter(d, 'stockMove'), date, type: 'VOID', quantity: -m.quantity, cost: -m.cost, reason: `Reverses ${m.reference}`, reversed: true, createdBy: ctx.user.displayName, createdAt: new Date().toISOString() })
  }
}

export async function saveProduct(ctx: BooksCtx, p: Product): Promise<Product> {
  can(ctx, 'write')
  const code = p.code.trim().toUpperCase()
  if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(code)) throw new BooksError('Product code: up to 20 letters, digits or dashes, e.g. CHAIR-01')
  if (!p.description.trim()) throw new BooksError('Enter a description')
  if (p.salesPrice < 0 || p.costPrice < 0) throw new BooksError('Prices cannot be negative')
  if (p.reorderLevel < 0 || p.reorderQuantity < 0) throw new BooksError('Re-order figures cannot be negative')
  const saved = changeBooks(ctx.company.id, (d) => {
    requireAccount(d, p.salesAccount)
    requireAccount(d, p.purchaseAccount)
    if (!d.vatCodes.some((v) => v.code === p.vatCode)) throw new BooksError('Choose a VAT code')
    if (d.products.some((x) => x.code === code && x.id !== p.id)) throw new BooksError(`Product code ${code} is already used`)
    if (p.id) {
      const existing = d.products.find((x) => x.id === p.id)
      if (!existing) throw new BooksError('Product not found')
      if (existing.type === 'STOCK' && p.type !== 'STOCK' && stockPosition(d, p.id).quantity !== 0) throw new BooksError('Bring the stock quantity to zero before changing this to a non-stock item')
      Object.assign(existing, { ...p, code, description: p.description.trim() })
      return existing
    }
    const created = { ...p, id: newId(), code, description: p.description.trim(), createdAt: new Date().toISOString() }
    d.products.push(created)
    return created
  })
  await audit(ctx, p.id ? 'UPDATE' : 'CREATE', 'Product', `${p.id ? 'Updated' : 'Created'} product ${code} ${saved.description}`, saved.id)
  return saved
}

export async function setProductActive(ctx: BooksCtx, id: string, active: boolean): Promise<void> {
  can(ctx, 'write')
  const p = changeBooks(ctx.company.id, (d) => {
    const product = requireProduct(d, id)
    if (!active && stockPosition(d, id).quantity !== 0) throw new BooksError('Only a product with no stock can be made inactive')
    product.active = active
    return product
  })
  await audit(ctx, 'UPDATE', 'Product', `${active ? 'Re-activated' : 'Deactivated'} product ${p.code}`, id)
}

/** Manual stock adjustment (stock take, damage, opening stock). Does not post to the nominal ledger. */
export async function adjustStock(ctx: BooksCtx, input: { productId: string; date: string; type: 'OPENING' | 'ADJ_IN' | 'ADJ_OUT'; quantity: number; unitCost?: Pence; reason: string }): Promise<void> {
  can(ctx, 'write')
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) throw new BooksError('Enter a quantity more than zero')
  if (!input.reason.trim()) throw new BooksError('Give a reason for the adjustment (for example "Stock take 31/03" or "Damaged in storage")')
  await assertOpen(ctx, input.date)
  const move = changeBooks(ctx.company.id, (d) => {
    const product = requireProduct(d, input.productId)
    if (product.type !== 'STOCK') throw new BooksError('Only stock items have quantities to adjust')
    if (!product.active) throw new BooksError(`${product.code} is inactive`)
    const out = input.type === 'ADJ_OUT'
    if (out && input.quantity > stockPosition(d, product.id).quantity) throw new BooksError(`Only ${stockPosition(d, product.id).quantity / 100} ${product.unit} in stock`)
    const unit = input.unitCost ?? product.costPrice
    if (unit < 0) throw new BooksError('Cost cannot be negative')
    const id = newId()
    return moveStockInside(d, ctx, {
      productId: product.id,
      date: input.date,
      type: input.type,
      quantity: out ? -input.quantity : input.quantity,
      inCost: out ? undefined : lineNet(input.quantity, unit),
      reference: `ADJ-${String(nextCounter(d, 'stockAdj')).padStart(5, '0')}`,
      reason: input.reason.trim(),
      sourceId: id
    })!
  })
  await audit(ctx, 'ADJUST', 'Stock', `Stock ${input.type === 'ADJ_OUT' ? 'out' : 'in'} ${input.quantity / 100} of product (${move.reference}): ${input.reason.trim()}`, move.productId)
}

export interface ValuationRow {
  product: Product
  quantity: number
  averageCost: Pence
  value: Pence
}

export function stockValuation(d: BooksData, asAt: string): { rows: ValuationRow[]; total: Pence } {
  const rows = d.products
    .filter((p) => p.type === 'STOCK')
    .map((p) => {
      const pos = stockPosition(d, p.id, asAt)
      return { product: p, quantity: pos.quantity, averageCost: pos.quantity > 0 ? mulDiv(pos.value, 100, pos.quantity) : 0, value: pos.value }
    })
    .filter((r) => r.quantity !== 0 || r.value !== 0 || r.product.active)
    .sort((a, b) => a.product.code.localeCompare(b.product.code))
  return { rows, total: sumPence(rows.map((r) => r.value)) }
}

export function lowStock(d: BooksData): { product: Product; quantity: number; shortBy: number }[] {
  return d.products
    .filter((p) => p.type === 'STOCK' && p.active)
    .map((p) => ({ product: p, quantity: stockPosition(d, p.id).quantity }))
    .filter((r) => r.quantity <= r.product.reorderLevel)
    .map((r) => ({ ...r, shortBy: r.product.reorderLevel - r.quantity }))
    .sort((a, b) => a.product.code.localeCompare(b.product.code))
}

/** A closing stock journal and the opening stock entry that reverses it on the next day. */
export interface StockJournal {
  closing: Txn
  opening?: Txn
  value: Pence
}
const CLOSING_REF = 'CLOSING STOCK'
const OPENING_REF = 'OPENING STOCK'

/** Closing stock journals still in force (not cancelled), newest first. */
export function stockJournals(d: BooksData): StockJournal[] {
  const stock = d.accounts.find((a) => a.system === SYSTEM.stock)?.code
  return d.txns
    .filter((t) => t.type === 'STOCK_JOURNAL' && t.reference === CLOSING_REF && !t.reversedById)
    .map((closing) => ({
      closing,
      opening: d.txns.find((t) => t.type === 'STOCK_JOURNAL' && t.reference === OPENING_REF && t.sourceId === closing.sourceId),
      value: closing.lines.filter((l) => l.accountCode === stock && l.description !== OPENING_RELEASE).reduce((s, l) => s + l.debit, 0)
    }))
    .sort((a, b) => b.closing.date.localeCompare(a.closing.date) || b.closing.number - a.closing.number)
}

/** The closing stock journal already posted for a date, if any. */
export function stockJournalOn(d: BooksData, date: string): StockJournal | undefined {
  return stockJournals(d).find((j) => j.closing.date === date)
}

const OPENING_RELEASE = 'Stock brought forward released to opening stock'

/** What posting closing stock on a date would do: the suggested value and any older balance on 1000 Stock. */
export function closingStockPreview(d: BooksData, date: string): { valuation: Pence; ledger: Pence; existing?: StockJournal } {
  const existing = stockJournalOn(d, date)
  const stock = sysCode(d, SYSTEM.stock)
  let ledger = accountBalance(d, stock, { to: date })
  // Leave out the journal already posted for the date: it would be cancelled if replaced.
  if (existing) ledger -= existing.closing.lines.filter((l) => l.accountCode === stock).reduce((s, l) => s + l.debit - l.credit, 0)
  return { valuation: stockValuation(d, date).total, ledger, existing }
}

/**
 * Sage-style periodic stock. On the period end: Dr 1000 Stock / Cr 5201 Closing stock with the value
 * counted. On the next day it is carried forward as opening stock: Dr 5200 Opening stock / Cr 1000
 * Stock. Any balance already on 1000 (opening balances, older journals) is first released to 5200, so
 * the stock account shows exactly the closing value. Replacing cancels the journal already posted
 * for the date (both halves) with reversing entries.
 */
export async function postClosingStock(ctx: BooksCtx, input: { date: string; value: Pence; note?: string; replace?: boolean }): Promise<StockJournal> {
  can(ctx, 'write')
  if (!Number.isInteger(input.value) || input.value < 0) throw new BooksError('Enter the closing stock value (zero or more)')
  const note = (input.note ?? '').trim()
  const reverseOn = addDays(input.date, 1)
  const d0 = readBooks(ctx.company.id)
  const valuation = stockValuation(d0, input.date).total
  if (input.value !== valuation && !note) throw new BooksError(`The value differs from the stock valuation (${(valuation / 100).toFixed(2)}). Add a note explaining why, e.g. "Stock take 31/03 found damaged chairs".`)
  if (stockJournalOn(d0, input.date) && !input.replace) throw new BooksError(`A closing stock journal already exists for ${input.date}. Tick "Replace it" to cancel the old one and post this value instead.`)
  // The opening stock entry needs an open period the day after; create the next year if there is none.
  const years = await api('company:financialYears', { companyId: ctx.company.id })
  if (!years.some((y) => y.startDate <= reverseOn && y.endDate >= reverseOn) && years.some((y) => y.endDate === input.date)) await api('company:addFinancialYear', { companyId: ctx.company.id })
  await assertOpen(ctx, input.date, reverseOn)
  const journal = changeBooks(ctx.company.id, (d) => {
    const old = stockJournalOn(d, input.date)
    if (old) {
      reverseInside(d, ctx, old.closing, old.closing.date)
      if (old.opening && !old.opening.reversedById) reverseInside(d, ctx, old.opening, old.opening.date)
    }
    const stock = sysCode(d, SYSTEM.stock)
    const opening = sysCode(d, SYSTEM.stockMovement)
    const closingAcc = sysCode(d, SYSTEM.closingStock)
    const brought = accountBalance(d, stock, { to: input.date })
    const sourceId = newId()
    const lines: TxnLine[] = []
    if (brought) {
      lines.push({ accountCode: opening, debit: brought > 0 ? brought : 0, credit: brought < 0 ? -brought : 0, description: OPENING_RELEASE })
      lines.push({ accountCode: stock, debit: brought < 0 ? -brought : 0, credit: brought > 0 ? brought : 0, description: OPENING_RELEASE })
    }
    lines.push({ accountCode: stock, debit: input.value, credit: 0, description: 'Closing stock' })
    lines.push({ accountCode: closingAcc, debit: 0, credit: input.value, description: 'Closing stock' })
    if (!lines.some((l) => l.debit || l.credit)) throw new BooksError('Nothing to post: the closing stock value is zero and the stock account is already clear')
    const closing = post(d, ctx, { type: 'STOCK_JOURNAL', date: input.date, reference: CLOSING_REF, description: `Closing stock at ${ukDateShort(input.date)}${note ? ` – ${note}` : ''}`, lines, sourceId })
    const openingTxn = input.value
      ? post(d, ctx, {
          type: 'STOCK_JOURNAL',
          date: reverseOn,
          reference: OPENING_REF,
          description: `Opening stock brought forward from ${ukDateShort(input.date)}`,
          lines: [
            { accountCode: opening, debit: input.value, credit: 0, description: 'Opening stock' },
            { accountCode: stock, debit: 0, credit: input.value, description: 'Opening stock' }
          ],
          sourceId
        })
      : undefined
    return { closing, opening: openingTxn, value: input.value }
  })
  const pounds = (input.value / 100).toFixed(2)
  await audit(ctx, 'POST', 'Stock journal', `${input.replace ? 'Replaced' : 'Posted'} closing stock of ${pounds} on ${input.date} (Dr 1000 / Cr 5201)${journal.opening ? `, carried forward as opening stock on ${reverseOn} (Dr 5200 / Cr 1000)` : ''}${input.value !== valuation ? `; valuation was ${(valuation / 100).toFixed(2)}, note: ${note}` : ''}`, journal.closing.id)
  return journal
}

function ukDateShort(iso: string): string {
  const [y, m, dd] = iso.split('-')
  return `${dd}/${m}/${y}`
}

/** Product quantity in stock now (hundredths); null for non-stock products. */
export function quantityInStock(productId: string | undefined, companyId: string): number | null {
  if (!productId) return null
  const d = readBooks(companyId)
  const p = d.products.find((x) => x.id === productId)
  return p && p.type === 'STOCK' ? stockPosition(d, productId).quantity : null
}
