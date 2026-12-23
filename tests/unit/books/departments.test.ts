import { describe, expect, it } from 'vitest'
import { bankEntry, createItem, emptyContact, postJournal, saveContact, voidItem } from '../../../src/renderer/src/books/engine'
import { NO_DEPARTMENT, saveDepartment, setDepartmentActive } from '../../../src/renderer/src/books/departments'
import { budgetVsActual, profitAndLoss } from '../../../src/renderer/src/books/reports'
import { setBudget } from '../../../src/renderer/src/books/engine'
import { dueOccurrences, processRecurring, saveRecurring } from '../../../src/renderer/src/books/recurring'
import { csvTemplate, importCsv } from '../../../src/renderer/src/books/dataio'
import { assertAllBalanced, books, freshCtx } from './harness'

describe('departments', () => {
  it('tags lines and filters the profit and loss by department', async () => {
    const ctx = freshCtx()
    await saveDepartment(ctx, { code: 'retail', name: 'Retail shop', active: true }, true)
    await saveDepartment(ctx, { code: 'ONLINE', name: 'Online', active: true }, true)
    const c = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'C1', name: 'C1' })
    await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-05-01', reference: '', description: '', lines: [
      { description: 'Shop sale', quantity: 100, unitPrice: 100000, accountCode: '4000', vatCode: 'S', departmentCode: 'RETAIL' },
      { description: 'Web sale', quantity: 100, unitPrice: 60000, accountCode: '4000', vatCode: 'S', departmentCode: 'ONLINE' },
      { description: 'Delivery', quantity: 100, unitPrice: 5000, accountCode: '4000', vatCode: 'S' }
    ] })
    await bankEntry(ctx, { kind: 'PAYMENT', bankCode: '1200', date: '2026-05-02', reference: '', description: 'Shop rent', lines: [{ accountCode: '6100', description: 'Rent', net: 30000, vatCode: 'E', departmentCode: 'RETAIL' }] })
    await postJournal(ctx, { date: '2026-05-03', reference: '', description: 'Recharge', lines: [{ accountCode: '6990', debit: 1000, credit: 0, departmentCode: 'ONLINE' }, { accountCode: '6990', debit: 0, credit: 1000, departmentCode: 'RETAIL' }] })
    const d = books(ctx)
    const all = profitAndLoss(d, '2026-04-01', '2027-03-31')
    const retail = profitAndLoss(d, '2026-04-01', '2027-03-31', 'RETAIL')
    const online = profitAndLoss(d, '2026-04-01', '2027-03-31', 'ONLINE')
    const none = profitAndLoss(d, '2026-04-01', '2027-03-31', NO_DEPARTMENT)
    expect(retail.netProfit).toBe(100000 - 30000 + 1000)
    expect(online.netProfit).toBe(60000 - 1000)
    expect(none.netProfit).toBe(5000)
    expect(retail.netProfit + online.netProfit + none.netProfit).toBe(all.netProfit)
    assertAllBalanced(d)
  })

  it('rejects unknown or inactive departments and keeps tags when voiding', async () => {
    const ctx = freshCtx()
    await saveDepartment(ctx, { code: 'A', name: 'A', active: true }, true)
    const c = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'C1', name: 'C1' })
    const inv = await createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-05-01', reference: '', description: '', lines: [{ description: 'x', quantity: 100, unitPrice: 1000, accountCode: '4000', vatCode: 'S', departmentCode: 'A' }] })
    await voidItem(ctx, inv.id, '2026-05-02')
    expect(profitAndLoss(books(ctx), '2026-04-01', '2027-03-31', 'A').netProfit).toBe(0)
    await expect(createItem(ctx, { kind: 'SI', contactId: c.id, date: '2026-05-01', reference: '', description: '', lines: [{ description: 'x', quantity: 100, unitPrice: 1000, accountCode: '4000', vatCode: 'S', departmentCode: 'ZZ' }] })).rejects.toThrow(/does not exist/)
    await setDepartmentActive(ctx, 'A', false)
    await expect(postJournal(ctx, { date: '2026-05-03', reference: '', description: 'x', lines: [{ accountCode: '6990', debit: 1, credit: 0, departmentCode: 'A' }, { accountCode: '6100', debit: 0, credit: 1 }] })).rejects.toThrow(/inactive/)
    await expect(saveDepartment(ctx, { code: 'A', name: 'dup', active: true }, true)).rejects.toThrow(/already exists/)
  })

  it('filters Budget vs Actual by department (budgets stay company-wide)', async () => {
    const ctx = freshCtx()
    await saveDepartment(ctx, { code: 'RETAIL', name: 'Retail', active: true }, true)
    await bankEntry(ctx, { kind: 'PAYMENT', bankCode: '1200', date: '2026-05-02', reference: '', description: 'Rent', lines: [{ accountCode: '6100', description: 'Shop rent', net: 30000, vatCode: 'E', departmentCode: 'RETAIL' }, { accountCode: '6100', description: 'Office rent', net: 20000, vatCode: 'E' }] })
    await setBudget(ctx, '6100', '2026-05', 45000)
    const all = budgetVsActual(books(ctx), '2026-05-01', '2026-05-31').find((r) => r.account.code === '6100')!
    const retail = budgetVsActual(books(ctx), '2026-05-01', '2026-05-31', 'RETAIL').find((r) => r.account.code === '6100')!
    expect([all.actual, all.budget]).toEqual([50000, 45000])
    expect([retail.actual, retail.budget]).toEqual([30000, 45000])
  })

  it('carries departments through recurring bank entries and journals', async () => {
    const ctx = freshCtx()
    await saveDepartment(ctx, { code: 'ONLINE', name: 'Online', active: true }, true)
    await saveRecurring(ctx, { kind: 'BANK_PAYMENT', name: 'Hosting', frequency: 'MONTHLY', startDate: '2026-04-28', bankCode: '1200', reference: 'HOST', description: 'Host Ltd', bankLines: [{ accountCode: '6220', description: 'Hosting', net: 5000, vatCode: 'S', departmentCode: 'ONLINE' }] })
    await expect(saveRecurring(ctx, { kind: 'JOURNAL', name: 'Bad', frequency: 'MONTHLY', startDate: '2026-04-30', reference: '', description: 'x', journalLines: [{ accountCode: '6990', debit: 10, credit: 0, departmentCode: 'NOPE' }, { accountCode: '9999', debit: 0, credit: 10 }] })).rejects.toThrow(/does not exist/)
    const due = dueOccurrences(books(ctx), '2026-04-30')
    await processRecurring(ctx, due.map((o) => `${o.entry.id}@${o.date}`))
    expect(profitAndLoss(books(ctx), '2026-04-01', '2026-04-30', 'ONLINE').overheads.total).toBe(5000)
  })

  it('imports departments from CSV (Administrator or Accountant only)', async () => {
    const ctx = freshCtx()
    const r = await importCsv(ctx, 'DEPARTMENT', csvTemplate('DEPARTMENT') + 'retail,Retail shop\r\n')
    expect(r.added).toBe(2)
    expect(books(ctx).departments.map((x) => x.code)).toEqual(['ONLINE', 'RETAIL'])
    const bk = freshCtx({}, { id: 'u3', username: 'bk', displayName: 'Sam', role: 'BOOKKEEPER' })
    await expect(importCsv(bk, 'DEPARTMENT', csvTemplate('DEPARTMENT'))).rejects.toThrow(/Only/)
  })
})
