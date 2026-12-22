import { describe, expect, it } from 'vitest'
import { emptyContact, saveContact } from '../../../src/renderer/src/books/engine'
import { billPurchaseOrder, convertQuoteToOrder, invoiceSalesOrder, outstandingPurchaseOrders, receiveGoods, saveOrder, setOrderStatus } from '../../../src/renderer/src/books/orders'
import { emptyProduct, saveProduct, stockPosition } from '../../../src/renderer/src/books/stock'
import { assertAllBalanced, balance, books, freshCtx } from './harness'

async function setup() {
  const ctx = freshCtx()
  const cust = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'CUST01', name: 'Customer' })
  const supp = await saveContact(ctx, { ...emptyContact('SUPPLIER'), code: 'SUPP01', name: 'Supplier' })
  const desk = await saveProduct(ctx, { ...emptyProduct(), code: 'DESK', description: 'Desk', salesPrice: 30000, costPrice: 18000 })
  return { ctx, cust, supp, desk }
}

describe('quotations and sales orders', () => {
  it('quote → sales order → part invoice → completed, posting only the invoices', async () => {
    const { ctx, cust, desk } = await setup()
    const q = await saveOrder(ctx, { kind: 'QUOTE', contactId: cust.id, date: '2026-05-01', dueDate: '2026-05-31', reference: '', notes: '', lines: [{ productId: desk.id, description: 'Desk', quantity: 1000, unitPrice: 30000, accountCode: '4000', vatCode: 'S' }] })
    expect(q.number).toBe('QUO-00001')
    expect(books(ctx).txns).toHaveLength(0)
    await setOrderStatus(ctx, q.id, 'SENT')
    await setOrderStatus(ctx, q.id, 'ACCEPTED')
    const so = await convertQuoteToOrder(ctx, q.id, '2026-05-05')
    expect(books(ctx).orders.find((o) => o.id === q.id)!.status).toBe('COMPLETED')
    expect(books(ctx).txns).toHaveLength(0)
    const inv1 = await invoiceSalesOrder(ctx, so.id, '2026-05-10', [400])
    expect(inv1.net).toBe(120000)
    expect(books(ctx).orders.find((o) => o.id === so.id)!.status).toBe('PART_INVOICED')
    await expect(invoiceSalesOrder(ctx, so.id, '2026-05-11', [700])).rejects.toThrow(/left to invoice/)
    await invoiceSalesOrder(ctx, so.id, '2026-05-20', [600])
    const d = books(ctx)
    expect(d.orders.find((o) => o.id === so.id)!.status).toBe('COMPLETED')
    expect(balance(d, '4000')).toBe(-300000)
    expect(stockPosition(d, desk.id).quantity).toBe(-1000)
    assertAllBalanced(d)
  })

  it('a converted or invoiced order cannot be edited or cancelled', async () => {
    const { ctx, cust } = await setup()
    const so = await saveOrder(ctx, { kind: 'SO', contactId: cust.id, date: '2026-05-01', dueDate: '', reference: '', notes: '', lines: [{ description: 'Service', quantity: 100, unitPrice: 5000, accountCode: '4010', vatCode: 'S' }] })
    await invoiceSalesOrder(ctx, so.id, '2026-05-02', [100])
    await expect(setOrderStatus(ctx, so.id, 'CANCELLED')).rejects.toThrow(/cannot go/)
    await expect(saveOrder(ctx, { id: so.id, kind: 'SO', contactId: cust.id, date: '2026-05-01', dueDate: '', reference: '', notes: '', lines: [] })).rejects.toThrow(/no longer be changed/)
  })
})

describe('purchase orders', () => {
  it('goods received bring stock in; the bill posts once without adding stock again', async () => {
    const { ctx, supp, desk } = await setup()
    const po = await saveOrder(ctx, { kind: 'PO', contactId: supp.id, date: '2026-06-01', dueDate: '2026-06-10', reference: '', notes: '', lines: [{ productId: desk.id, description: 'Desk', quantity: 500, unitPrice: 18000, accountCode: '5000', vatCode: 'S' }] })
    await expect(billPurchaseOrder(ctx, po.id, '2026-06-02', 'X1', [500])).rejects.toThrow(/receive the goods first/)
    await receiveGoods(ctx, po.id, '2026-06-05', [300])
    expect(books(ctx).orders[0].status).toBe('PART_RECEIVED')
    expect(stockPosition(books(ctx), desk.id)).toEqual({ quantity: 300, value: 54000 })
    expect(books(ctx).txns).toHaveLength(0)
    expect(outstandingPurchaseOrders(books(ctx))[0].toReceive).toBe(200)
    await billPurchaseOrder(ctx, po.id, '2026-06-06', 'SUP-991', [300])
    expect(stockPosition(books(ctx), desk.id).quantity).toBe(300)
    await receiveGoods(ctx, po.id, '2026-06-08', [200])
    await billPurchaseOrder(ctx, po.id, '2026-06-09', 'SUP-995', [200])
    const d = books(ctx)
    expect(d.orders[0].status).toBe('COMPLETED')
    expect(balance(d, '2000')).toBe(-108000)
    expect(balance(d, '5000')).toBe(90000)
    expect(outstandingPurchaseOrders(d)).toHaveLength(0)
    assertAllBalanced(d)
  })
})
