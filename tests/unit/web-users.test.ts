import './books/harness'
import { describe, expect, it } from 'vitest'
import { clearWebDemo, createWebBackend } from '../../src/renderer/src/web/backend'

async function call<T = any>(api: ReturnType<typeof createWebBackend>, channel: string, payload?: unknown): Promise<T> {
  const r = await (api.invoke as (c: string, p?: unknown) => Promise<{ ok: boolean; data?: unknown; error?: { code: string; message: string } }>)(channel, payload)
  if (!r.ok) throw Object.assign(new Error(r.error!.message), { code: r.error!.code })
  return r.data as T
}

describe('web demo users and access rights', () => {
  it('keeps Alex Morgan as the default Administrator and enforces roles on requests', async () => {
    clearWebDemo()
    const api = createWebBackend()
    const s = await call(api, 'settings:get')
    expect(s.currentUser).toMatchObject({ displayName: 'Alex Morgan (Administrator)', role: 'ADMINISTRATOR' })
    const users = await call<any[]>(api, 'users:list')
    const bk = users.find((u) => u.role === 'BOOKKEEPER')
    const ro = users.find((u) => u.role === 'READ_ONLY')
    const [company] = await call<any[]>(api, 'company:list', { includeArchived: false })
    const [fy] = await call<any[]>(api, 'company:financialYears', { companyId: company.id })

    await call(api, 'users:switch', { userId: bk.id })
    await call(api, 'audit:record', { companyId: company.id, action: 'POST', entityType: 'Test', summary: 'Bookkeeper posted an invoice' })
    await expect(call(api, 'company:setPeriodLock', { periodId: fy.periods[0].id, locked: true })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(call(api, 'users:listAll')).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await call(api, 'users:switch', { userId: ro.id })
    await expect(call(api, 'audit:record', { companyId: company.id, action: 'POST', entityType: 'Test', summary: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const audit = await call<any[]>(api, 'audit:list', { companyId: company.id, limit: 20 })
    expect(audit.find((a) => a.summary === 'Bookkeeper posted an invoice')?.userName).toBe('Sam Taylor (Bookkeeper)')
  })

  it('lets an Administrator add, edit, protect with a PIN and deactivate users', async () => {
    clearWebDemo()
    const api = createWebBackend()
    const admin = (await call(api, 'settings:get')).currentUser
    const u = await call(api, 'users:save', { username: 'kim', displayName: 'Kim Patel', role: 'BOOKKEEPER', pin: '1357' })
    expect(u).toMatchObject({ hasPin: true, active: true })
    await expect(call(api, 'users:switch', { userId: u.id })).rejects.toThrow(/Enter the PIN/)
    await expect(call(api, 'users:switch', { userId: u.id, pin: '0000' })).rejects.toThrow(/not correct/)
    await call(api, 'users:switch', { userId: u.id, pin: '1357' })
    expect((await call(api, 'settings:get')).currentUser.displayName).toBe('Kim Patel')
    await call(api, 'users:switch', { userId: admin.id })
    const edited = await call(api, 'users:save', { id: u.id, username: 'kim', displayName: 'Kim Patel', role: 'READ_ONLY', pin: null })
    expect(edited).toMatchObject({ role: 'READ_ONLY', hasPin: false })
    await expect(call(api, 'users:setActive', { userId: admin.id, active: false })).rejects.toThrow(/signed in as/)
    await call(api, 'users:setActive', { userId: u.id, active: false })
    expect((await call<any[]>(api, 'users:list')).some((x) => x.id === u.id)).toBe(false)
    await expect(call(api, 'users:switch', { userId: u.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
