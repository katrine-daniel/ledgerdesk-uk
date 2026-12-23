import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { makeTestApp } from './helpers'
import { bootstrap } from '../../src/main/bootstrap'
import { MIGRATIONS } from '../../src/main/db/migrate'

const validCompany = {
  name: 'Northbank Joinery Ltd',
  companyNumber: '12345678',
  addressLine1: '12 Canal Street',
  town: 'Manchester',
  postcode: 'm1 3he',
  country: 'United Kingdom',
  vatRegistered: false,
  vatScheme: 'NOT_REGISTERED',
  vatReturnFrequency: 'QUARTERLY',
  financialYearStartMonth: 1,
  booksStartDate: '2026-01-01'
}

let app: Awaited<ReturnType<typeof makeTestApp>>
beforeEach(async () => {
  app = await makeTestApp()
})
afterEach(async () => {
  await app.cleanup()
})

describe('first start', () => {
  it('applies migrations, creates demo users and the training company', async () => {
    expect(MIGRATIONS.length).toBeGreaterThan(0)
    const users = await app.call('users:list')
    expect(users.map((u: any) => u.role)).toEqual(['ADMINISTRATOR', 'ACCOUNTANT', 'BOOKKEEPER', 'READ_ONLY'])
    const companies = await app.call('company:list', {})
    expect(companies).toHaveLength(1)
    expect(companies[0]).toMatchObject({ name: 'Daniel Office Supplies Ltd', isTraining: true, vatRegistered: true })
    const settings = await app.call('settings:get')
    expect(settings.activeCompanyId).toBe(companies[0].id)
    expect(settings.beginnerMode).toBe(true)
    const years = await app.call('company:financialYears', { companyId: companies[0].id })
    expect(years).toHaveLength(1)
    expect(years[0].periods).toHaveLength(12)
    expect(years[0].startDate.endsWith('-04-01')).toBe(true)
  })

  it('persists data after the database is closed and reopened', async () => {
    const created = await app.call('company:create', validCompany)
    await app.call('settings:setBeginnerMode', { enabled: false })
    await app.db.$disconnect()
    const reopened = await bootstrap(app.dbPath) // migrations must be idempotent
    const row = await reopened.company.findUnique({ where: { id: created.id } })
    expect(row?.name).toBe('Northbank Joinery Ltd')
    expect((await reopened.appSetting.findUnique({ where: { key: 'beginnerMode' } }))?.value).toBe('false')
    expect(await reopened.company.count()).toBe(2) // training company not duplicated
    await reopened.$disconnect()
  })
})

describe('company management', () => {
  it('creates a company with normalised UK details, a financial year and an audit entry', async () => {
    const c = await app.call('company:create', validCompany)
    expect(c.postcode).toBe('M1 3HE')
    expect(c.baseCurrency).toBe('GBP')
    const years = await app.call('company:financialYears', { companyId: c.id })
    expect(years[0]).toMatchObject({ label: 'FY 2026', startDate: '2026-01-01', endDate: '2026-12-31' })
    const audit = await app.call('audit:list', { companyId: c.id })
    expect(audit[0]).toMatchObject({ action: 'CREATE', entityType: 'Company', userName: 'Alex Morgan (Administrator)' })
  })

  it('rejects invalid input with field-level messages', async () => {
    await expect(app.call('company:create', { ...validCompany, postcode: 'NOPE' })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(
      app.call('company:create', { ...validCompany, vatRegistered: true, vatScheme: 'STANDARD', vatNumber: 'GB123456789' })
    ).rejects.toThrow(/not a valid UK VAT number/)
    await expect(app.call('company:create', { ...validCompany, vatScheme: 'STANDARD' })).rejects.toThrow(/not VAT registered/)
    await expect(app.call('company:create', { ...validCompany, booksStartDate: '2026-02-30' })).rejects.toMatchObject({ code: 'VALIDATION' })
  })

  it('prevents duplicate company names', async () => {
    await app.call('company:create', validCompany)
    await expect(app.call('company:create', validCompany)).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('updates details with a before/after audit trail but keeps the year structure fixed', async () => {
    const c = await app.call('company:create', validCompany)
    const updated = await app.call('company:update', { id: c.id, data: { ...validCompany, town: 'Salford', phone: '0161 496 0000' } })
    expect(updated.town).toBe('Salford')
    const audit = await app.call('audit:list', { companyId: c.id })
    expect(audit[0].summary).toContain('town')
    await expect(app.call('company:update', { id: c.id, data: { ...validCompany, financialYearStartMonth: 4 } })).rejects.toMatchObject({
      code: 'VALIDATION'
    })
  })

  it('switches, archives and restores companies', async () => {
    const c = await app.call('company:create', validCompany)
    const s = await app.call('company:switch', { id: c.id })
    expect(s.activeCompanyId).toBe(c.id)
    await app.call('company:archive', { id: c.id, archived: true })
    expect((await app.call('company:list', {})).map((x: any) => x.id)).not.toContain(c.id)
    expect((await app.call('company:list', { includeArchived: true })).map((x: any) => x.id)).toContain(c.id)
    await expect(app.call('company:switch', { id: c.id })).rejects.toMatchObject({ code: 'VALIDATION' })
    await app.call('company:archive', { id: c.id, archived: false })
    await app.call('company:switch', { id: c.id })
  })

  it('adds the next financial year', async () => {
    const c = await app.call('company:create', validCompany)
    const years = await app.call('company:addFinancialYear', { companyId: c.id })
    expect(years.map((y: any) => y.label)).toEqual(['FY 2026', 'FY 2027'])
    expect(years[1].periods[0].startDate).toBe('2027-01-01')
  })
})

describe('period locking', () => {
  it('locks in date order, unlocks backwards, and audits each change', async () => {
    const c = await app.call('company:create', validCompany)
    const [fy] = await app.call('company:financialYears', { companyId: c.id })
    const [jan, feb] = fy.periods
    await expect(app.call('company:setPeriodLock', { periodId: feb.id, locked: true })).rejects.toThrow(/Lock Jan 2026 first/)
    expect((await app.call('company:setPeriodLock', { periodId: jan.id, locked: true })).status).toBe('LOCKED')
    expect((await app.call('company:setPeriodLock', { periodId: feb.id, locked: true })).lockedBy).toBe('Alex Morgan (Administrator)')
    await expect(app.call('company:setPeriodLock', { periodId: jan.id, locked: false })).rejects.toThrow(/Unlock Feb 2026 first/)
    const audit = await app.call('audit:list', { companyId: c.id })
    expect(audit.filter((a: any) => a.action === 'LOCK_PERIOD')).toHaveLength(2)
  })

  it('assertDateOpen blocks dates in locked periods', async () => {
    const { assertDateOpen } = await import('../../src/main/services/company-service')
    const c = await app.call('company:create', validCompany)
    const [fy] = await app.call('company:financialYears', { companyId: c.id })
    await app.call('company:setPeriodLock', { periodId: fy.periods[0].id, locked: true })
    const user = (await app.call('settings:get')).currentUser
    await expect(assertDateOpen({ db: app.db, user }, c.id, '2026-01-15')).rejects.toMatchObject({ code: 'PERIOD_LOCKED' })
    await expect(assertDateOpen({ db: app.db, user }, c.id, '2026-02-15')).resolves.toBeUndefined()
    await expect(assertDateOpen({ db: app.db, user }, c.id, '2030-01-01')).rejects.toMatchObject({ code: 'VALIDATION' })
  })
})

describe('roles and IPC safety', () => {
  it('blocks writes for read-only users and period locking for bookkeepers', async () => {
    const users = await app.call('users:list')
    const byRole = (r: string) => users.find((u: any) => u.role === r).id
    const c = await app.call('company:create', validCompany)
    const [fy] = await app.call('company:financialYears', { companyId: c.id })

    await app.call('users:switch', { userId: byRole('READ_ONLY') })
    await expect(app.call('company:create', { ...validCompany, name: 'Other Ltd' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(app.call('company:update', { id: c.id, data: validCompany })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await app.call('company:list', {})).toHaveLength(2)

    await app.call('users:switch', { userId: byRole('BOOKKEEPER') })
    await expect(app.call('company:setPeriodLock', { periodId: fy.periods[0].id, locked: true })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // Bookkeepers work in the ledgers but cannot change company settings.
    await expect(app.call('company:update', { id: c.id, data: { ...validCompany, town: 'Bolton' } })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(app.call('users:listAll')).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('lets only an Administrator manage users, with PINs and an audit trail', async () => {
    const users = await app.call('users:list')
    const admin = users.find((u: any) => u.role === 'ADMINISTRATOR')
    expect(admin.displayName).toBe('Alex Morgan (Administrator)')
    const sam = await app.call('users:save', { username: 'Sam.Jones', displayName: 'Sam Jones', role: 'BOOKKEEPER', pin: '2468' })
    expect(sam).toMatchObject({ username: 'sam.jones', role: 'BOOKKEEPER', active: true, hasPin: true })
    await expect(app.call('users:save', { username: 'sam.jones', displayName: 'Other', role: 'READ_ONLY' })).rejects.toMatchObject({ code: 'VALIDATION' })
    await expect(app.call('users:switch', { userId: sam.id })).rejects.toThrow(/PIN/)
    await expect(app.call('users:switch', { userId: sam.id, pin: '1111' })).rejects.toThrow(/not correct/)
    await app.call('users:switch', { userId: sam.id, pin: '2468' })
    expect((await app.call('settings:get')).currentUser.displayName).toBe('Sam Jones')
    await expect(app.call('users:save', { id: sam.id, username: 'sam.jones', displayName: 'Sam', role: 'ADMINISTRATOR' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await app.call('users:switch', { userId: admin.id })
    // Cannot deactivate yourself or leave no Administrator.
    await expect(app.call('users:setActive', { userId: admin.id, active: false })).rejects.toThrow(/signed in as/)
    await expect(app.call('users:save', { id: admin.id, username: 'admin', displayName: 'Alex', role: 'BOOKKEEPER' })).rejects.toThrow(/Administrator/)
    await app.call('users:setActive', { userId: sam.id, active: false })
    expect((await app.call('users:list')).some((u: any) => u.id === sam.id)).toBe(false)
    expect((await app.call('users:listAll')).find((u: any) => u.id === sam.id).active).toBe(false)
    const audit = await app.call('audit:list', { limit: 50 })
    expect(audit.map((a: any) => a.summary)).toEqual(expect.arrayContaining([expect.stringMatching(/Added user Sam Jones/), expect.stringMatching(/Deactivated user Sam Jones/), expect.stringMatching(/switched user to Sam Jones/)]))
  })

  it('rejects unknown channels and malformed payloads', async () => {
    expect(await app.handle('fs:readFile', { path: 'C:/Windows' })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } })
    expect(await app.handle('company:get', { id: 42 })).toMatchObject({ ok: false, error: { code: 'VALIDATION' } })
    expect(await app.handle('company:get', { id: 'missing' })).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } })
  })
})

describe('training company reset', () => {
  it('recreates the training company without touching other companies', async () => {
    const other = await app.call('company:create', validCompany)
    const before = (await app.call('company:list', {})).find((c: any) => c.isTraining)
    const after = await app.call('company:resetTrainingCompany')
    expect(after.id).not.toBe(before.id)
    expect(after.name).toBe('Daniel Office Supplies Ltd')
    const list = await app.call('company:list', {})
    expect(list.map((c: any) => c.id).sort()).toEqual([after.id, other.id].sort())
    expect(await app.db.accountingPeriod.count({ where: { companyId: before.id } })).toBe(0) // cascade
  })
})
