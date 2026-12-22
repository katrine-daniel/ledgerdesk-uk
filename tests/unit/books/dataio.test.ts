import { describe, expect, it } from 'vitest'
import { csvTemplate, importCsv, makeBackup, parseBackup, parseCsv, previewContacts, restoreBackup } from '../../../src/renderer/src/books/dataio'
import { createItem, emptyContact, saveContact } from '../../../src/renderer/src/books/engine'
import { assertAllBalanced, balance, books, freshCtx, state } from './harness'

async function sale(ctx: ReturnType<typeof freshCtx>, date: string) {
  const c = books(ctx).contacts[0] ?? (await saveContact(ctx, { ...emptyContact('CUSTOMER'), code: 'ACME01', name: 'Acme Ltd' }))
  return createItem(ctx, { kind: 'SI', contactId: c.id, date, reference: '', description: '', lines: [{ description: 'Goods', quantity: 100, unitPrice: 10000, accountCode: '4000', vatCode: 'S' }] })
}

describe('CSV parsing', () => {
  it('handles quotes, commas, line breaks and a byte order mark', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi""\nthere"\n\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"\nthere']])
  })
})

describe('CSV import', () => {
  it('imports the template rows and skips existing references', async () => {
    const ctx = freshCtx()
    const r = await importCsv(ctx, 'CUSTOMER', csvTemplate('CUSTOMER'))
    expect(r.added).toBe(1)
    const c = books(ctx).contacts[0]
    expect(c).toMatchObject({ code: 'GREEN01', name: 'Greenway Cafe Ltd', creditLimit: 250000, paymentTermsDays: 30, kind: 'CUSTOMER' })
    await expect(importCsv(ctx, 'CUSTOMER', csvTemplate('CUSTOMER'))).rejects.toThrow(/already exists/)
    const p = await importCsv(ctx, 'PRODUCT', csvTemplate('PRODUCT'))
    expect(p.added).toBe(1)
    expect(books(ctx).products[0]).toMatchObject({ code: 'LAMP-01', salesPrice: 3499, costPrice: 1800, type: 'STOCK', reorderLevel: 500 })
    expect(state.audit.some((a) => a.startsWith('Imported 1 customer'))).toBe(true)
  })

  it('imports nothing when any row is wrong', async () => {
    const ctx = freshCtx()
    const csv = 'Account reference,Name,Email,Payment terms\nOK01,Fine Ltd,,30\nB,,bad-email,400\n'
    const prev = previewContacts(books(ctx), 'SUPPLIER', csv)
    expect(prev.errors.length).toBe(4)
    await expect(importCsv(ctx, 'SUPPLIER', csv)).rejects.toThrow(/Nothing was imported/)
    expect(books(ctx).contacts).toHaveLength(0)
    expect(() => previewContacts(books(ctx), 'SUPPLIER', 'Name\nX\n')).toThrow(/Account reference/)
  })
})

describe('backup and restore', () => {
  it('round-trips the books and records the restore', async () => {
    const ctx = freshCtx()
    await sale(ctx, '2026-05-10')
    const file = parseBackup(JSON.stringify(makeBackup(ctx)))
    await sale(ctx, '2026-06-10')
    expect(balance(books(ctx), '4000')).toBe(-20000)
    const s = await restoreBackup(ctx, file)
    expect(s.transactions).toBe(1)
    expect(balance(books(ctx), '4000')).toBe(-10000)
    assertAllBalanced(books(ctx))
    expect(state.audit.at(-1)).toMatch(/Restored books/)
  })

  it('rejects damaged files and protects locked periods', async () => {
    const ctx = freshCtx()
    await sale(ctx, '2026-04-10')
    const good = makeBackup(ctx)
    expect(() => parseBackup('not json')).toThrow(/not valid JSON/)
    expect(() => parseBackup('{"format":"x"}')).toThrow(/not a LedgerDesk/)
    const bad = structuredClone(good)
    bad.books.txns[0].lines[0].debit += 1
    expect(() => parseBackup(JSON.stringify(bad))).toThrow(/does not balance/)
    const empty = parseBackup(JSON.stringify({ ...good, books: { ...good.books, txns: [], items: [], vatEntries: [] } }))
    state.locked.add(1)
    await expect(restoreBackup(ctx, empty)).rejects.toThrow(/locked periods/)
    expect(books(ctx).txns).toHaveLength(1)
    state.locked.clear()
    await restoreBackup(ctx, empty)
    expect(books(ctx).txns).toHaveLength(0)
  })

  it('needs an Administrator or Accountant to restore', async () => {
    const ctx = freshCtx()
    const file = parseBackup(JSON.stringify(makeBackup(ctx)))
    await expect(restoreBackup({ ...ctx, user: { ...ctx.user, role: 'BOOKKEEPER' } }, file)).rejects.toThrow(/Administrator or Accountant/)
  })
})
