import { describe, expect, it } from 'vitest'
import { createItem, emptyContact, saveContact, voidItem } from '../../../src/renderer/src/books/engine'
import { adjustStock, closingStockPreview, emptyProduct, lowStock, postClosingStock, saveProduct, stockJournals, stockPosition, stockValuation } from '../../../src/renderer/src/books/stock'
import { profitAndLoss, trialBalance } from '../../../src/renderer/src/books/reports'
import { assertAllBalanced, balance, books, freshCtx, state } from './harness'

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

  it('posts closing stock Dr 1000 / Cr 5201 and reverses it the next day as opening stock', async () => {
    const { ctx, chair } = await setup()
    await adjustStock(ctx, { productId: chair.id, date: '2026-04-01', type: 'OPENING', quantity: 1000, unitCost: 8000, reason: 'Opening' })
    expect(closingStockPreview(books(ctx), '2026-04-30').valuation).toBe(80000)
    await postClosingStock(ctx, { date: '2026-04-30', value: 80000 })
    const d = books(ctx)
    const [j] = stockJournals(d)
    expect(j.closing.date).toBe('2026-04-30')
    expect(j.opening?.date).toBe('2026-05-01')
    expect(j.closing.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([['1000', 80000, 0], ['5201', 0, 80000]])
    expect(j.opening?.lines.map((l) => [l.accountCode, l.debit, l.credit])).toEqual([['5200', 80000, 0], ['1000', 0, 80000]])
    // At the period end the stock is on the balance sheet; the next day it has moved to opening stock.
    const tbApr = trialBalance(d, '2026-04-30')
    expect(tbApr.rows.find((r) => r.account.code === '1000')?.debit).toBe(80000)
    expect(tbApr.debit).toBe(tbApr.credit)
    expect(balance(d, '1000')).toBe(0)
    expect(balance(d, '5200')).toBe(80000)
    expect(balance(d, '5201')).toBe(-80000)
    assertAllBalanced(d)
    expect(state.audit.some((a) => /closing stock of 800\.00/.test(a))).toBe(true)
  })

  it('shows cost of sales as opening stock + purchases − closing stock', async () => {
    const { ctx, supp, chair } = await setup()
    await createItem(ctx, { kind: 'PI', contactId: supp.id, date: '2026-04-10', reference: 'S1', description: '', lines: [{ productId: chair.id, description: 'Chairs', quantity: 1000, unitPrice: 9000, accountCode: '5000', vatCode: 'S' }] })
    await postClosingStock(ctx, { date: '2026-04-30', value: 30000, note: 'Stock take' })
    await createItem(ctx, { kind: 'PI', contactId: supp.id, date: '2026-05-10', reference: 'S2', description: '', lines: [{ description: 'Chairs', quantity: 100, unitPrice: 20000, accountCode: '5000', vatCode: 'S' }] })
    await postClosingStock(ctx, { date: '2026-05-31', value: 10000, note: 'Stock take' })
    const apr = profitAndLoss(books(ctx), '2026-04-01', '2026-04-30').costOfSales
    expect(apr.rows.map((r) => [r.code, r.amount])).toEqual([['5000', 90000], ['5201', -30000]])
    const may = profitAndLoss(books(ctx), '2026-05-01', '2026-05-31').costOfSales
    expect(may.rows.map((r) => [r.code, r.amount])).toEqual([['5200', 30000], ['5000', 20000], ['5201', -10000]])
    expect(may.total).toBe(40000)
    assertAllBalanced(books(ctx))
  })

  it('needs a note to override the valuation, warns on a second journal for a date and can replace it', async () => {
    const { ctx, chair } = await setup()
    await adjustStock(ctx, { productId: chair.id, date: '2026-04-01', type: 'OPENING', quantity: 1000, unitCost: 8000, reason: 'Opening' })
    await expect(postClosingStock(ctx, { date: '2026-04-30', value: 70000 })).rejects.toThrow(/note/)
    await postClosingStock(ctx, { date: '2026-04-30', value: 80000 })
    await expect(postClosingStock(ctx, { date: '2026-04-30', value: 75000, note: 'Damaged chair' })).rejects.toThrow(/already exists/)
    await postClosingStock(ctx, { date: '2026-04-30', value: 75000, note: 'Damaged chair', replace: true })
    const d = books(ctx)
    expect(stockJournals(d)).toHaveLength(1)
    expect(trialBalance(d, '2026-04-30').rows.find((r) => r.account.code === '1000')?.debit).toBe(75000)
    expect(balance(d, '1000')).toBe(0)
    expect(balance(d, '5200')).toBe(75000)
    assertAllBalanced(d)
  })

  it('releases stock already on 1000 (e.g. from opening balances) to opening stock', async () => {
    const { ctx } = await setup()
    const { postJournal } = await import('../../../src/renderer/src/books/engine')
    await postJournal(ctx, { date: '2026-04-01', reference: 'OB', description: 'Opening stock', lines: [{ accountCode: '1000', debit: 50000, credit: 0 }, { accountCode: '9999', debit: 0, credit: 50000 }] })
    await postClosingStock(ctx, { date: '2026-04-30', value: 20000, note: 'Stock take' })
    const d = books(ctx)
    expect(trialBalance(d, '2026-04-30').rows.find((r) => r.account.code === '1000')?.debit).toBe(20000)
    expect(profitAndLoss(d, '2026-04-01', '2026-04-30').costOfSales.total).toBe(30000)
    assertAllBalanced(d)
  })

  it('respects locked periods for the journal and its opening stock entry', async () => {
    const { ctx } = await setup()
    state.locked.add(2) // May
    await expect(postClosingStock(ctx, { date: '2026-04-30', value: 0 })).rejects.toThrow(/locked/)
    expect(books(ctx).txns).toHaveLength(0)
  })
})
