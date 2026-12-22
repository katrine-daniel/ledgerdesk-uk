import { describe, expect, it } from 'vitest'
import { createItem, emptyContact, saveContact } from '../../../src/renderer/src/books/engine'
import { openingStatus, postOpeningBank, postOpeningItems, postOpeningNominal } from '../../../src/renderer/src/books/opening'
import { agedReport, computeVatReturn } from '../../../src/renderer/src/books/reports'
import { assertAllBalanced, balance, books, freshCtx, state } from './harness'

describe('opening balances', () => {
  it('posts every step against suspense and clears it when complete', async () => {
    const ctx = freshCtx()
    const cust = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'OLD01', name: 'Old Customer' })
    const supp = await saveContact(ctx, { ...emptyContact('SUPPLIER'), code: 'OLDS01', name: 'Old Supplier' })
    // Old trial balance: Fixed assets 10,000 Dr; Debtors 2,400 Dr; Bank 3,000 Dr; Creditors 1,200 Cr; Capital 14,200 Cr
    await postOpeningNominal(ctx, [
      { accountCode: '0100', debit: 1000000, credit: 0 },
      { accountCode: '3000', debit: 0, credit: 1420000 }
    ])
    expect(openingStatus(books(ctx), '2026-04-01').suspense).toBe(420000)
    await postOpeningItems(ctx, 'SI', [
      { contactId: cust.id, date: '2026-01-15', dueDate: '2026-02-14', reference: 'OLD-101', amount: 150000 },
      { contactId: cust.id, date: '2026-03-20', dueDate: '2026-04-19', reference: 'OLD-140', amount: 90000 }
    ])
    await postOpeningItems(ctx, 'PI', [{ contactId: supp.id, date: '2026-03-01', dueDate: '2026-03-31', reference: 'S-77', amount: 120000 }])
    await postOpeningBank(ctx, '1200', 300000)
    const d = books(ctx)
    const st = openingStatus(d, '2026-04-01')
    expect(st.suspense).toBe(0)
    expect(st.tbDebit).toBe(st.tbCredit)
    expect(balance(d, '1050')).toBe(240000)
    expect(balance(d, '2000')).toBe(-120000)
    // Opening items keep their original dates for ageing, carry no VAT and are not in any VAT return
    const oldest = d.items.find((i) => i.reference === 'OLD-101')!
    expect(oldest.date).toBe('2026-01-15')
    expect(oldest.opening).toBe(true)
    expect(d.txns.find((t) => t.id === oldest.txnId)!.date).toBe('2026-04-01')
    expect(d.vatEntries).toHaveLength(0)
    expect(agedReport(d, 'CUSTOMER', '2026-04-30')[0].total).toBe(240000)
    expect(computeVatReturn(d, ctx.company, '2026-06-30').boxes[0]).toBe(0)
    assertAllBalanced(d)
  })

  it('can be paid off like any invoice, and rejects control accounts, later dates and locked periods', async () => {
    const ctx = freshCtx()
    const cust = await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'OLD01', name: 'Old Customer' })
    const [inv] = await postOpeningItems(ctx, 'SI', [{ contactId: cust.id, date: '2026-02-01', dueDate: '2026-03-01', reference: 'OLD-1', amount: 50000 }])
    await createItem(ctx, { kind: 'SR', contactId: cust.id, date: '2026-04-10', reference: 'BACS', description: '', amount: 50000, bankCode: '1200', allocate: [{ itemId: inv.id, amount: 50000 }] })
    expect(balance(books(ctx), '1050')).toBe(0)
    await expect(postOpeningNominal(ctx, [{ accountCode: '1050', debit: 100, credit: 0 }])).rejects.toThrow(/own step/)
    await expect(postOpeningItems(ctx, 'SI', [{ contactId: cust.id, date: '2026-05-01', dueDate: '', reference: '', amount: 100 }])).rejects.toThrow(/on or before the books start/)
    state.locked.add(1)
    await expect(postOpeningBank(ctx, '1200', 100)).rejects.toThrow(/locked/)
    assertAllBalanced(books(ctx))
  })
})
