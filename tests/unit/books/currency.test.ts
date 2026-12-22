import { describe, expect, it } from 'vitest'
import { createForeignItem, foreignOutstanding, formatRate, parseRate, previewSettlement, saveCurrency, settleForeign, toGbp } from '../../../src/renderer/src/books/currency'
import { emptyContact, itemOutstanding, saveContact } from '../../../src/renderer/src/books/engine'
import { assertAllBalanced, balance, books, freshCtx, state } from './harness'

async function setup(kind: 'CUSTOMER' | 'SUPPLIER' = 'CUSTOMER') {
  const ctx = freshCtx()
  const c = await saveContact(ctx, { ...emptyContact(kind), code: 'EURO01', name: 'Société Exemple', currency: 'EUR' })
  return { ctx, c }
}
const line = (price: number, account = '4000') => ({ description: 'Goods', quantity: 100, unitPrice: price, accountCode: account, vatCode: 'Z' })

describe('exchange rates', () => {
  it('parses and formats rates without floating point', () => {
    expect(parseRate('1.15')).toBe(11500)
    expect(parseRate('1.2745')).toBe(12745)
    expect(formatRate(11500)).toBe('1.1500')
    expect(() => parseRate('1.23456')).toThrow()
    expect(() => parseRate('0')).toThrow()
    expect(toGbp(115000, 11500)).toBe(100000)
    expect(toGbp(100, 11500)).toBe(87)
  })

  it('only administrators change rates, and GBP is refused', async () => {
    const ctx = freshCtx()
    await saveCurrency(ctx, { code: 'chf', name: 'Swiss franc', rate: 11200, active: true }, '2026-05-01')
    expect(books(ctx).currencies.find((c) => c.code === 'CHF')?.rate).toBe(11200)
    await expect(saveCurrency(ctx, { code: 'GBP', name: 'Pound', rate: 10000, active: true }, '2026-05-01')).rejects.toThrow(/base currency/)
    await expect(saveCurrency({ ...ctx, user: { ...ctx.user, role: 'BOOKKEEPER' } }, { code: 'EUR', name: 'Euro', rate: 1, active: true }, '2026-05-01')).rejects.toThrow(/Administrator or Accountant/)
  })
})

describe('foreign currency invoices', () => {
  it('books the invoice in sterling and posts a gain when the euro strengthens', async () => {
    const { ctx, c } = await setup()
    const inv = await createForeignItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-05-01', reference: '', description: '', lines: [line(115000)], rate: 11500 })
    expect(inv.gross).toBe(100000)
    expect(inv.fx).toMatchObject({ currency: 'EUR', gross: 115000, rate: 11500 })
    expect(balance(books(ctx), '1050')).toBe(100000)
    // Paid in full when €1 buys more pounds (rate 1.10): £1,045.45 received, gain £45.45.
    const r = await settleForeign(ctx, { itemId: inv.id, date: '2026-06-01', foreignAmount: 115000, rate: 11000, bankCode: '1200' })
    const d = books(ctx)
    expect(r.fx?.gainLoss).toBe(4545)
    expect(balance(d, '1200')).toBe(104545)
    expect(balance(d, '1050')).toBe(0)
    expect(balance(d, '6960')).toBe(-4545)
    expect(itemOutstanding(d, d.items.find((i) => i.id === inv.id)!)).toBe(0)
    assertAllBalanced(d)
    expect(state.audit.at(-1)).toMatch(/exchange gain £45.45/)
  })

  it('posts a loss on a part payment and leaves the rest open in euros', async () => {
    const { ctx, c } = await setup()
    const inv = await createForeignItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-05-01', reference: '', description: '', lines: [line(115000)], rate: 11500 })
    const p = previewSettlement(books(ctx), inv, 57500, 12500)
    expect(p).toEqual({ bookValue: 50000, sterling: 46000, gainLoss: -4000 })
    await settleForeign(ctx, { itemId: inv.id, date: '2026-06-01', foreignAmount: 57500, rate: 12500, bankCode: '1200' })
    const d = books(ctx)
    expect(foreignOutstanding(d, d.items.find((i) => i.id === inv.id)!)).toBe(57500)
    expect(balance(d, '1050')).toBe(50000)
    expect(balance(d, '6960')).toBe(4000)
    await expect(settleForeign(ctx, { itemId: inv.id, date: '2026-06-02', foreignAmount: 60000, rate: 12500, bankCode: '1200' })).rejects.toThrow(/Only EUR 575.00/)
    assertAllBalanced(d)
  })

  it('treats a dearer supplier payment as a loss', async () => {
    const { ctx, c } = await setup('SUPPLIER')
    const bill = await createForeignItem(ctx, { kind: 'PI', contactId: c.id, date: '2026-05-01', reference: 'F-1', description: '', lines: [line(115000, '5000')], rate: 11500 })
    expect(balance(books(ctx), '2000')).toBe(-100000)
    await settleForeign(ctx, { itemId: bill.id, date: '2026-06-01', foreignAmount: 115000, rate: 11000, bankCode: '1200' })
    const d = books(ctx)
    expect(balance(d, '1200')).toBe(-104545)
    expect(balance(d, '2000')).toBe(0)
    expect(balance(d, '6960')).toBe(4545)
    assertAllBalanced(d)
  })

  it('refuses sterling accounts and locked periods', async () => {
    const ctx = freshCtx()
    const gbp = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'UK01', name: 'UK Ltd' })
    await expect(createForeignItem(ctx, { kind: 'SI', contactId: gbp.id, date: '2026-05-01', reference: '', description: '', lines: [line(1000)], rate: 11500 })).rejects.toThrow(/sterling/)
    const { ctx: c2, c } = await setup()
    state.locked.add(2)
    await expect(createForeignItem(c2, { kind: 'SI', contactId: c.id, date: '2026-05-01', reference: '', description: '', lines: [line(1000)], rate: 11500 })).rejects.toThrow(/locked/)
  })
})
