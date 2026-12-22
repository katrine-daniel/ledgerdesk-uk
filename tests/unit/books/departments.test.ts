import { describe, expect, it } from 'vitest'
import { bankEntry, createItem, emptyContact, postJournal, saveContact, voidItem } from '../../../src/renderer/src/books/engine'
import { NO_DEPARTMENT, saveDepartment, setDepartmentActive } from '../../../src/renderer/src/books/departments'
import { profitAndLoss } from '../../../src/renderer/src/books/reports'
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
})
