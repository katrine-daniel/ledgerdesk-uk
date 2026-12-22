import { describe, expect, it } from 'vitest'
import { createItem, emptyContact, saveContact, voidItem } from '../../../src/renderer/src/books/engine'
import { adjustStock, emptyProduct, lowStock, postStockValuation, saveProduct, stockJournalNeeded, stockPosition, stockValuation } from '../../../src/renderer/src/books/stock'
import { assertAllBalanced, balance, books, freshCtx } from './harness'

async function setup() {
  const ctx = freshCtx()
  const cust = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'CUST01', name: 'Customer' })
  const supp = await saveContact(ctx, { ...emptyContact('SUPPLIER'), code: 'SUPP01', name: 'Supplier' })
  const chair = await saveProduct(ctx, { ...emptyProduct(), code: 'chair-01', description: 'Office chair', salesPrice: 15000, costPrice: 8000, reorderLevel: 500 })
  return { ctx, cust, supp, chair }
}

describe('products and stock (average cost)', () => {
  it('re-averages cost on receipts and issues at the average', async () => {
    const { ctx, cust, supp, chair } = await setup()
    expect(chair.code).toBe('CHAIR-01')
    await adjustStock(ctx, { productId: chair.id, date: '2026-04-01', type: 'OPENING', quantity: 1000, unitCost: 8000, reason: 'Opening stock' })
    await createItem(ctx, { kind: 'PI', contactId: supp.id, date: '2026-04-10', reference: 'S1', description: '', lines: [{ productId: chair.id, description: 'Chairs', quantity: 1000, unitPrice: 9000, accountCode: '5000', vatCode: 'S' }] })
    expect(stockPosition(books(ctx), chair.id)).toEqual({ quantity: 2000, value: 170000 })
    await createItem(ctx, { kind: 'SI', contactId: cust.id, date: '2026-04-20', reference: '', description: '', lines: [{ productId: chair.id, description: 'Chairs', quantity: 500, unitPrice: 15000, accountCode: '4000', vatCode: 'S' }] })
    // 5 out of 20 at average £85 = £425
    expect(stockPosition(books(ctx), chair.id)).toEqual({ quantity: 1500, value: 127500 })
    const v = stockValuation(books(ctx), '2026-04-30')
    expect(v.total).toBe(127500)
    expect(v.rows[0].averageCost).toBe(8500)
  })

  it('voiding an invoice puts the stock back', async () => {
    const { ctx, cust, chair } = await setup()
    await adjustStock(ctx, { productId: chair.id, date: '2026-04-01', type: 'OPENING', quantity: 300, unitCost: 8000, reason: 'Opening' })
    const inv = await createItem(ctx, { kind: 'SI', contactId: cust.id, date: '2026-04-20', reference: '', description: '', lines: [{ productId: chair.id, description: 'Chairs', quantity: 200, unitPrice: 15000, accountCode: '4000', vatCode: 'S' }] })
    expect(stockPosition(books(ctx), chair.id).quantity).toBe(100)
    await voidItem(ctx, inv.id, '2026-04-21')
    expect(stockPosition(books(ctx), chair.id)).toEqual({ quantity: 300, value: 24000 })
  })

  it('adjustments need a reason and cannot take out more than is held', async () => {
    const { ctx, chair } = await setup()
    await expect(adjustStock(ctx, { productId: chair.id, date: '2026-04-01', type: 'ADJ_IN', quantity: 100, reason: ' ' })).rejects.toThrow(/reason/)
    await expect(adjustStock(ctx, { productId: chair.id, date: '2026-04-01', type: 'ADJ_OUT', quantity: 100, reason: 'Damaged' })).rejects.toThrow(/in stock/)
  })

  it('lists products at or below the re-order level', async () => {
    const { ctx, chair } = await setup()
    await adjustStock(ctx, { productId: chair.id, date: '2026-04-01', type: 'OPENING', quantity: 400, reason: 'Opening' })
    expect(lowStock(books(ctx)).map((r) => r.product.code)).toEqual(['CHAIR-01'])
    await adjustStock(ctx, { productId: chair.id, date: '2026-04-02', type: 'ADJ_IN', quantity: 200, reason: 'Found in store' })
    expect(lowStock(books(ctx))).toHaveLength(0)
  })

  it('posts the stock valuation journal to 1000 and 5200 in balance', async () => {
    const { ctx, chair } = await setup()
    await adjustStock(ctx, { productId: chair.id, date: '2026-04-01', type: 'OPENING', quantity: 1000, unitCost: 8000, reason: 'Opening' })
    expect(stockJournalNeeded(books(ctx), '2026-04-30').difference).toBe(80000)
    await postStockValuation(ctx, '2026-04-30')
    const d = books(ctx)
    expect(balance(d, '1000')).toBe(80000)
    expect(balance(d, '5200')).toBe(-80000)
    assertAllBalanced(d)
    await expect(postStockValuation(ctx, '2026-04-30')).rejects.toThrow(/already agrees/)
  })
})
