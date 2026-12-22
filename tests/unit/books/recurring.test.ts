import { describe, expect, it } from 'vitest'
import { emptyContact, saveContact } from '../../../src/renderer/src/books/engine'
import { addMonthsClamped, dueOccurrences, nextDue, occurrence, processRecurring, saveRecurring } from '../../../src/renderer/src/books/recurring'
import { assertAllBalanced, balance, books, freshCtx, state } from './harness'

describe('recurring entries', () => {
  it('keeps month-end dates without drifting', () => {
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonthsClamped('2026-01-31', 2)).toBe('2026-03-31')
    expect(addMonthsClamped('2027-11-30', 3)).toBe('2028-02-29')
    const e = { startDate: '2026-05-31', frequency: 'MONTHLY' as const }
    expect([1, 2, 3, 4].map((n) => occurrence(e, n))).toEqual(['2026-06-30', '2026-07-31', '2026-08-31', '2026-09-30'])
    expect(occurrence({ startDate: '2026-04-06', frequency: 'WEEKLY' }, 2)).toBe('2026-04-20')
    expect(occurrence({ startDate: '2026-04-01', frequency: 'QUARTERLY' }, 3)).toBe('2027-01-01')
  })

  it('lists missed dates and posts them in order, all or nothing', async () => {
    const ctx = freshCtx()
    const e = await saveRecurring(ctx, { kind: 'BANK_PAYMENT', name: 'Rent', frequency: 'MONTHLY', startDate: '2026-04-28', bankCode: '1200', reference: 'RENT', description: 'Landlord Ltd', bankLines: [{ accountCode: '6100', description: 'Rent', net: 100000, vatCode: 'E' }] })
    const due = dueOccurrences(books(ctx), '2026-06-30')
    expect(due.map((o) => o.date)).toEqual(['2026-04-28', '2026-05-28', '2026-06-28'])
    await expect(processRecurring(ctx, [`${e.id}@2026-05-28`])).rejects.toThrow(/Post earlier dates first/)
    state.locked.add(3) // June locked: nothing must be posted
    await expect(processRecurring(ctx, due.map((o) => `${o.entry.id}@${o.date}`))).rejects.toThrow(/locked/)
    expect(books(ctx).txns).toHaveLength(0)
    state.locked.clear()
    await processRecurring(ctx, due.map((o) => `${o.entry.id}@${o.date}`))
    const d = books(ctx)
    expect(balance(d, '6100')).toBe(300000)
    expect(nextDue(d.recurring[0])).toBe('2026-07-28')
    assertAllBalanced(d)
  })

  it('stops at the end date and posts invoices and journals', async () => {
    const ctx = freshCtx()
    const c = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'MAINT', name: 'Maint Co' })
    await saveRecurring(ctx, { kind: 'SI', name: 'Maintenance', frequency: 'QUARTERLY', startDate: '2026-04-01', endDate: '2026-09-30', contactId: c.id, reference: '', description: '', itemLines: [{ description: 'Quarterly maintenance', quantity: 100, unitPrice: 25000, accountCode: '4010', vatCode: 'S' }] })
    await saveRecurring(ctx, { kind: 'JOURNAL', name: 'Depreciation adj', frequency: 'YEARLY', startDate: '2026-04-30', reference: '', description: 'Annual adjustment', journalLines: [{ accountCode: '6990', debit: 1000, credit: 0 }, { accountCode: '9999', debit: 0, credit: 1000 }] })
    const due = dueOccurrences(books(ctx), '2027-03-31')
    expect(due.map((o) => `${o.entry.name}@${o.date}`)).toEqual(['Maintenance@2026-04-01', 'Depreciation adj@2026-04-30', 'Maintenance@2026-07-01'])
    await processRecurring(ctx, due.map((o) => `${o.entry.id}@${o.date}`))
    const d = books(ctx)
    expect(balance(d, '1050')).toBe(60000)
    expect(nextDue(d.recurring[0])).toBeNull()
    await expect(saveRecurring(ctx, { kind: 'JOURNAL', name: 'Bad', frequency: 'MONTHLY', startDate: '2026-04-01', reference: '', description: 'x', journalLines: [{ accountCode: '6990', debit: 10, credit: 0 }, { accountCode: '9999', debit: 0, credit: 9 }] })).rejects.toThrow(/does not balance/)
  })
})
