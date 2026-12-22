import { describe, expect, it } from 'vitest'
import { allocate, bankEntry, createItem, postJournal, reverseTxn, saveContact, emptyContact } from '../../../src/renderer/src/books/engine'
import { trialBalance } from '../../../src/renderer/src/books/reports'
import { assertAllBalanced, balance, books, freshCtx, state } from './harness'

async function customer(ctx: ReturnType<typeof freshCtx>, code = 'ACME01') {
  return saveContact(ctx, { ...emptyContact('CUSTOMER'), code, name: `${code} Ltd` })
}

describe('core posting engine', () => {
  it('posts a sales invoice with VAT to debtors, sales and output VAT', async () => {
    const ctx = freshCtx()
    const c = await customer(ctx)
    const inv = await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-05-10', reference: '', description: '', lines: [{ description: 'Chairs', quantity: 200, unitPrice: 15000, accountCode: '4000', vatCode: 'S' }] })
    expect(inv.net).toBe(30000)
    expect(inv.vat).toBe(6000)
    const d = books(ctx)
    expect(balance(d, '1050')).toBe(36000)
    expect(balance(d, '4000')).toBe(-30000)
    expect(balance(d, '2100')).toBe(-6000)
    assertAllBalanced(d)
    expect(state.audit.some((a) => a.includes('INV-00001'))).toBe(true)
  })

  it('allocates a receipt and leaves the rest outstanding', async () => {
    const ctx = freshCtx()
    const c = await customer(ctx)
    const inv = await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-05-10', reference: '', description: '', lines: [{ description: 'Desk', quantity: 100, unitPrice: 10000, accountCode: '4000', vatCode: 'S' }] })
    const rec = await createItem(ctx, { kind: 'SR', contactId: c.id, date: '2026-05-20', reference: '', description: '', amount: 5000, bankCode: '1200' })
    await allocate(ctx, inv.id, rec.id, 5000)
    const d = books(ctx)
    expect(balance(d, '1050')).toBe(7000)
    expect(balance(d, '1200')).toBe(5000)
    await expect(allocate(ctx, inv.id, rec.id, 1)).rejects.toThrow(/left to allocate/)
  })

  it('rejects unbalanced journals and postings into locked periods', async () => {
    const ctx = freshCtx()
    await expect(postJournal(ctx, { date: '2026-05-01', reference: '', description: 'Bad', lines: [{ accountCode: '6100', debit: 100, credit: 0 }, { accountCode: '1200', debit: 0, credit: 90 }] })).rejects.toThrow(/does not balance/)
    state.locked.add(1)
    await expect(postJournal(ctx, { date: '2026-04-15', reference: '', description: 'Rent', lines: [{ accountCode: '6100', debit: 100, credit: 0 }, { accountCode: '1200', debit: 0, credit: 100 }] })).rejects.toThrow(/locked/)
    expect(books(ctx).txns).toHaveLength(0)
  })

  it('reverses a journal so every balance returns to zero', async () => {
    const ctx = freshCtx()
    const j = await postJournal(ctx, { date: '2026-05-01', reference: 'J1', description: 'Rent', lines: [{ accountCode: '6100', debit: 50000, credit: 0 }, { accountCode: '1200', debit: 0, credit: 50000 }] })
    await reverseTxn(ctx, j.id, '2026-05-02')
    const d = books(ctx)
    expect(balance(d, '6100')).toBe(0)
    expect(balance(d, '1200')).toBe(0)
    await expect(reverseTxn(ctx, j.id, '2026-05-03')).rejects.toThrow(/already been reversed/)
  })

  it('keeps the trial balance balanced after mixed activity', async () => {
    const ctx = freshCtx()
    const c = await customer(ctx)
    await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-06-01', reference: '', description: '', lines: [{ description: 'A', quantity: 300, unitPrice: 1999, accountCode: '4000', vatCode: 'S' }, { description: 'B', quantity: 100, unitPrice: 500, accountCode: '4010', vatCode: 'R' }] })
    await bankEntry(ctx, { kind: 'PAYMENT', bankCode: '1200', date: '2026-06-02', reference: '', description: 'Paper', lines: [{ accountCode: '6200', description: '', net: 4166, vatCode: 'S' }] })
    const d = books(ctx)
    const tb = trialBalance(d, '2027-03-31')
    expect(tb.debit).toBe(tb.credit)
    assertAllBalanced(d)
  })

  it('refuses a read-only user', async () => {
    const ctx = freshCtx({}, { id: 'u2', username: 'ro', displayName: 'Reader', role: 'READ_ONLY' })
    await expect(customer(ctx)).rejects.toThrow(/read-only/)
  })
})
