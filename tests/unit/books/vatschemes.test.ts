import { describe, expect, it } from 'vitest'
import { createItem, emptyContact, finaliseVatReturn, saveContact } from '../../../src/renderer/src/books/engine'
import { computeVatReturn } from '../../../src/renderer/src/books/reports'
import { badDebtCandidates, claimBadDebtRelief, saveVatSettings } from '../../../src/renderer/src/books/vatschemes'
import type { BooksCtx } from '../../../src/renderer/src/books/engine'
import { assertAllBalanced, balance, books, freshCtx } from './harness'

async function people(ctx: BooksCtx) {
  const c = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'C1', name: 'Customer', paymentTermsDays: 30 })
  const s = await saveContact(ctx, { ...emptyContact('SUPPLIER'), code: 'S1', name: 'Builder', paymentTermsDays: 30 })
  return { c, s }
}
const line = (net: number, code: string, account = '4000') => ({ description: 'x', quantity: 100, unitPrice: net, accountCode: account, vatCode: code })

describe('VAT schemes', () => {
  it('standard vs cash accounting: cash only counts what has been paid', async () => {
    for (const scheme of ['STANDARD', 'CASH'] as const) {
      const ctx = freshCtx({ vatScheme: scheme })
      const { c } = await people(ctx)
      const inv = await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-04-10', reference: '', description: '', lines: [line(100000, 'S')] })
      await createItem(ctx, { kind: 'SR', contactId: c.id, date: '2026-05-01', reference: '', description: '', amount: 60000, bankCode: '1200', allocate: [{ itemId: inv.id, amount: 60000 }] })
      const r = computeVatReturn(books(ctx), ctx.company, '2026-06-30', '2026-04-01')
      expect(r.boxes[0]).toBe(scheme === 'STANDARD' ? 20000 : 10000)
      expect(r.boxes[5]).toBe(scheme === 'STANDARD' ? 100000 : 50000)
    }
  })

  it('flat rate uses the business percentage, or 16.5% for a limited cost trader', async () => {
    const ctx = freshCtx({ vatScheme: 'FLAT_RATE', flatRatePercent: 12.5 })
    const { c, s } = await people(ctx)
    await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-04-10', reference: '', description: '', lines: [line(1000000, 'S')] }) // £12,000 gross
    // Goods of £300 gross: under 2% of £12,000 (£240)? No. Under £250 a quarter? No. So not limited cost.
    await createItem(ctx, { kind: 'PI', contactId: s.id, date: '2026-04-12', reference: '', description: '', lines: [line(25000, 'S', '5000')] })
    let r = computeVatReturn(books(ctx), ctx.company, '2026-06-30', '2026-04-01')
    expect(r.lct?.goods).toBe(30000)
    expect(r.lct?.applies).toBe(false)
    expect(r.boxes[0]).toBe(150000) // 12.5% of £12,000
    // Services-only spend (overheads) does not count as goods: a fresh business with only overheads is a limited cost trader
    const ctx2 = freshCtx({ vatScheme: 'FLAT_RATE', flatRatePercent: 12.5 })
    const p2 = await people(ctx2)
    await createItem(ctx2, { kind: 'SI', contactId: p2.c.id, date: '2026-04-10', reference: '', description: '', lines: [line(1000000, 'S')] })
    await createItem(ctx2, { kind: 'PI', contactId: p2.s.id, date: '2026-04-12', reference: '', description: '', lines: [line(25000, 'S', '6200')] })
    r = computeVatReturn(books(ctx2), ctx2.company, '2026-06-30', '2026-04-01')
    expect(r.lct?.applies).toBe(true)
    expect(r.boxes[0]).toBe(198000) // 16.5% of £12,000
    await saveVatSettings(ctx2, { limitedCostTrader: 'NO' })
    expect(computeVatReturn(books(ctx2), ctx2.company, '2026-06-30', '2026-04-01').boxes[0]).toBe(150000)
    await finaliseVatReturn(ctx2, '2026-04-01', '2026-06-30')
    assertAllBalanced(books(ctx2))
  })

  it('domestic reverse charge: supplier charges no VAT, buyer self-accounts in boxes 1 and 4', async () => {
    const ctx = freshCtx()
    const { c, s } = await people(ctx)
    const sale = await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-04-10', reference: '', description: '', lines: [line(500000, 'RC')] })
    expect(sale.vat).toBe(0)
    const bill = await createItem(ctx, { kind: 'PI', contactId: s.id, date: '2026-04-12', reference: '', description: '', lines: [line(200000, 'RC', '5000')] })
    expect(bill.gross).toBe(200000)
    const d = books(ctx)
    expect(balance(d, '2000')).toBe(-200000) // supplier is owed the net only
    const r = computeVatReturn(d, ctx.company, '2026-06-30', '2026-04-01')
    expect(r.boxes[0]).toBe(40000) // output VAT self-accounted
    expect(r.boxes[3]).toBe(40000) // and reclaimed
    expect(r.boxes[4]).toBe(0)
    expect(r.boxes[5]).toBe(500000) // reverse charge sale in box 6
    expect(r.boxes[6]).toBe(200000) // purchase in box 7
    assertAllBalanced(d)
    // Also on the invoice date under cash accounting, and not counted again when paid
    const cash = freshCtx({ vatScheme: 'CASH' })
    const p = await people(cash)
    const b2 = await createItem(cash, { kind: 'PI', contactId: p.s.id, date: '2026-04-12', reference: '', description: '', lines: [line(200000, 'RC', '5000')] })
    await createItem(cash, { kind: 'PP', contactId: p.s.id, date: '2026-04-20', reference: '', description: '', amount: 200000, bankCode: '1200', allocate: [{ itemId: b2.id, amount: 200000 }] })
    const rc = computeVatReturn(books(cash), cash.company, '2026-06-30', '2026-04-01')
    expect(rc.boxes[0]).toBe(40000)
    expect(rc.boxes[6]).toBe(200000)
  })

  it('bad debt relief: only after six months overdue, claimed in box 4, invoice cleared', async () => {
    const ctx = freshCtx()
    const { c } = await people(ctx)
    const inv = await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-04-01', reference: '', description: '', lines: [line(100000, 'S')] }) // due 01/05
    await createItem(ctx, { kind: 'SR', contactId: c.id, date: '2026-04-20', reference: '', description: '', amount: 30000, bankCode: '1200', allocate: [{ itemId: inv.id, amount: 30000 }] })
    await finaliseVatReturn(ctx, '2026-04-01', '2026-06-30')
    const cand = badDebtCandidates(books(ctx), '2026-10-31')[0]
    expect(cand.eligibleFrom).toBe('2026-11-01')
    expect(cand.vat).toBe(15000) // VAT share of the £900 unpaid
    await expect(claimBadDebtRelief(ctx, inv.id, '2026-10-31')).rejects.toThrow(/six months/)
    const credit = await claimBadDebtRelief(ctx, inv.id, '2026-11-02')
    expect(credit.gross).toBe(90000)
    const d = books(ctx)
    expect(balance(d, '1050')).toBe(0)
    expect(balance(d, '6950')).toBe(75000)
    const r = computeVatReturn(d, ctx.company, '2026-12-31', '2026-10-01')
    expect(r.boxes[3]).toBe(15000)
    expect(r.boxes[0]).toBe(0)
    expect(r.boxes[6]).toBe(0)
    assertAllBalanced(d)
    const cashCtx = freshCtx({ vatScheme: 'CASH' })
    await expect(claimBadDebtRelief(cashCtx, inv.id, '2026-11-02')).rejects.toThrow(/cash accounting/)
  })
})
