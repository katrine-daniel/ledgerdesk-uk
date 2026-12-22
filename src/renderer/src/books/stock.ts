/**
 * Products and stock. Stock quantities and values are tracked per product using weighted average
 * cost (AVCO): every receipt into stock re-averages the cost, and every issue out of stock is costed
 * at the average at that moment, in the order movements are entered.
 *
 * As in Sage 50, stock movements do not post to the nominal ledger by themselves: purchases go to
 * the purchases account and sales to the sales account. "Post stock valuation" then moves the
 * difference between the stock valuation and the balance of 1000 Stock to 5200 (closing stock).
 */
import { sumPence, type Pence } from '@shared/money'
import { SYSTEM } from './defaults'
import { accountBalance } from './reports'
import { BooksError, changeBooks, newId, nextCounter, readBooks } from './store'
import { assertOpen, audit, can, lineNet, mulDiv, post, requireAccount, sysCode, type BooksCtx } from './engine'
import type { BooksData, Product, StockMove, StockMoveType } from './types'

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

/** Difference between the stock valuation and the 1000 Stock account, as at a date. */
export function stockJournalNeeded(d: BooksData, asAt: string): { valuation: Pence; ledger: Pence; difference: Pence } {
  const valuation = stockValuation(d, asAt).total
  const ledger = accountBalance(d, sysCode(d, SYSTEM.stock), { to: asAt })
  return { valuation, ledger, difference: valuation - ledger }
}

/** Post the closing stock adjustment: Dr 1000 Stock / Cr 5200 when stock has gone up, the opposite when it has gone down. */
export async function postStockValuation(ctx: BooksCtx, date: string): Promise<Pence> {
  can(ctx, 'write')
  await assertOpen(ctx, date)
  const diff = changeBooks(ctx.company.id, (d) => {
    const { difference, valuation } = stockJournalNeeded(d, date)
    if (!difference) throw new BooksError('The stock account already agrees with the stock valuation. Nothing to post.')
    const stock = sysCode(d, SYSTEM.stock)
    const movement = sysCode(d, SYSTEM.stockMovement)
    post(d, ctx, {
      type: 'STOCK_JOURNAL',
      date,
      reference: `STOCK ${date}`,
      description: `Stock valuation ${(valuation / 100).toFixed(2)} at ${date}`,
      lines: [
        { accountCode: stock, debit: difference > 0 ? difference : 0, credit: difference < 0 ? -difference : 0 },
        { accountCode: movement, debit: difference < 0 ? -difference : 0, credit: difference > 0 ? difference : 0 }
      ]
    })
    return difference
  })
  await audit(ctx, 'POST', 'Stock', `Posted stock valuation adjustment of ${(diff / 100).toFixed(2)} on ${date}`)
  return diff
}

/** Product quantity in stock now (hundredths); null for non-stock products. */
export function quantityInStock(productId: string | undefined, companyId: string): number | null {
  if (!productId) return null
  const d = readBooks(companyId)
  const p = d.products.find((x) => x.id === productId)
  return p && p.type === 'STOCK' ? stockPosition(d, productId).quantity : null
}
