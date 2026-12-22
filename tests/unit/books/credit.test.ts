import { describe, expect, it } from 'vitest'
import { createItem, emptyContact, saveContact } from '../../../src/renderer/src/books/engine'
import { daysBetween, overdueAccounts, recordReminder, suggestedLevel } from '../../../src/renderer/src/books/credit'
import { books, freshCtx, state } from './harness'

describe('credit control', () => {
  it('lists overdue invoices with days overdue and suggests the next reminder', async () => {
    const ctx = freshCtx()
    const c = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'LATE', name: 'Late Payer Ltd', paymentTermsDays: 30, creditLimit: 90000 })
    const line = { description: 'Goods', quantity: 100, unitPrice: 50000, accountCode: '4000', vatCode: 'S' }
    const a = await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-04-01', reference: '', description: '', lines: [line] })
    await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-05-20', reference: '', description: '', lines: [line] })
    await createItem(ctx, { kind: 'SR', contactId: c.id, date: '2026-06-05', reference: '', description: '', amount: 20000, bankCode: '1200', allocate: [{ itemId: a.id, amount: 20000 }] })
    const rows = overdueAccounts(books(ctx), '2026-06-30')
    expect(rows).toHaveLength(1)
    expect(rows[0].items.map((x) => x.daysOverdue)).toEqual([60, 11])
    expect(rows[0].overdue).toBe(60000 - 20000 + 60000)
    expect(rows[0].overLimit).toBe(true)
    expect(rows[0].suggested).toBe(1)
    const r = await recordReminder(ctx, c.id, 1, '2026-06-30')
    expect(r.amount).toBe(100000)
    expect(state.audit.some((s) => s.includes('1st reminder'))).toBe(true)
    expect(overdueAccounts(books(ctx), '2026-07-05')[0].suggested).toBeNull()
    expect(overdueAccounts(books(ctx), '2026-07-14')[0].suggested).toBe(2)
    expect(books(ctx).txns.filter((t) => t.type === 'JOURNAL')).toHaveLength(0)
  })

  it('restarts at a 1st reminder once the chased invoices are paid', () => {
    const last = { id: 'r', contactId: 'c', level: 3 as const, date: '2026-01-01', itemIds: ['old'], amount: 1, createdBy: '', createdAt: '' }
    expect(suggestedLevel(last, '2026-06-01', ['new'])).toBe(1)
    expect(suggestedLevel(last, '2026-06-01', ['old'])).toBeNull()
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(2)
  })
})
