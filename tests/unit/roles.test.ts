import { describe, expect, it } from 'vitest'
import { checkUserChange, roleCan, type UserRecord } from '../../src/shared/roles'
import { can } from '../../src/renderer/src/books/engine'
import { postClosingStock } from '../../src/renderer/src/books/stock'
import { saveDepartment } from '../../src/renderer/src/books/departments'
import { createItem, emptyContact, saveContact } from '../../src/renderer/src/books/engine'
import { freshCtx } from './books/harness'

const users: UserRecord[] = [
  { id: 'a', username: 'admin', displayName: 'Alex', role: 'ADMINISTRATOR', active: true },
  { id: 'b', username: 'bk', displayName: 'Sam', role: 'BOOKKEEPER', active: true }
]

describe('role permissions', () => {
  it('gives each role the documented access', () => {
    expect(['read', 'write', 'manage', 'admin'].map((p) => roleCan('ADMINISTRATOR', p as never))).toEqual([true, true, true, true])
    expect(['read', 'write', 'manage', 'admin'].map((p) => roleCan('ACCOUNTANT', p as never))).toEqual([true, true, true, false])
    expect(['read', 'write', 'manage', 'admin'].map((p) => roleCan('BOOKKEEPER', p as never))).toEqual([true, true, false, false])
    expect(['read', 'write', 'manage', 'admin'].map((p) => roleCan('READ_ONLY', p as never))).toEqual([true, false, false, false])
    expect(roleCan(undefined, 'read')).toBe(false)
  })

  it('enforces roles in the ledger engine', async () => {
    const bk = freshCtx({}, { id: 'b', username: 'bk', displayName: 'Sam (Bookkeeper)', role: 'BOOKKEEPER' })
    const c = await saveContact(bk, { ...emptyContact('CUSTOMER'), code: 'C1', name: 'Customer' })
    await createItem(bk, { kind: 'SI', contactId: c.id, date: '2026-05-01', reference: '', description: '', lines: [{ description: 'Goods', quantity: 100, unitPrice: 1000, accountCode: '4000', vatCode: 'S' }] })
    expect(() => can(bk, 'manage')).toThrow(/Administrator or Accountant/)
    await expect(saveDepartment(bk, { code: 'X', name: 'X', active: true }, true)).rejects.toThrow(/Administrator or Accountant/)
    const ro = freshCtx({}, { id: 'r', username: 'ro', displayName: 'Jordan (Read-only)', role: 'READ_ONLY' })
    await expect(saveContact(ro, { ...emptyContact('CUSTOMER'), code: 'C2', name: 'No' })).rejects.toThrow(/read-only/)
    await expect(postClosingStock(ro, { date: '2026-04-30', value: 0 })).rejects.toThrow(/read-only/)
  })

  it('keeps an active Administrator and stops you locking yourself out', () => {
    expect(checkUserChange(users, { ...users[0], role: 'BOOKKEEPER' }, 'a')).toMatch(/own Administrator role/)
    expect(checkUserChange(users, { ...users[0], active: false }, 'a')).toMatch(/signed in as/)
    expect(checkUserChange(users, { ...users[0], active: false }, 'b')).toMatch(/at least one active Administrator/)
    expect(checkUserChange(users, { id: 'n', username: 'bk', displayName: 'Dup', role: 'READ_ONLY', active: true }, 'a')).toMatch(/already used/)
    expect(checkUserChange(users, { id: 'n', username: 'Bad Name', displayName: 'X', role: 'READ_ONLY', active: true }, 'a')).toMatch(/Username/)
    expect(checkUserChange(users, { id: 'n', username: 'jo.lee', displayName: 'Jo', role: 'READ_ONLY', active: true }, 'a')).toBeNull()
    expect(checkUserChange(users, { ...users[1], role: 'ADMINISTRATOR' }, 'a')).toBeNull()
  })
})
