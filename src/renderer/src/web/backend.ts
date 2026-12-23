/**
 * Browser-only backend for the web demo (GitHub Pages).
 *
 * The desktop app keeps its data in SQLite through the Electron main process. In a web browser
 * there is no main process, so this module answers the same requests with the same validation,
 * permission and business rules, and keeps the data in the browser's localStorage.
 */
import { ZodError } from 'zod'
import {
  companyInputSchema,
  ipcContract,
  type AppSettingsView,
  type AuditEntry,
  type CompanyDetail,
  type CompanyInput,
  type CompanySummary,
  type FinancialYearView,
  type IpcChannel,
  type IpcResult,
  type LedgerDeskApi,
  type PeriodView,
  type UserView,
  type UserAdminView,
  type UserSaveInput
} from '@shared/ipc-contract'
import { checkUserChange, roleCan, ROLE_LABEL, type Permission, type UserRecord } from '@shared/roles'
import { financialYearFor, parseIso, toIso, todayIso, type FinancialYearPlan } from '@shared/dates'
import { normalisePostcode, normaliseVatNumber } from '@shared/uk-validation'

const STORAGE_KEY = 'ledgerdesk-web-demo-v1'

type ErrorCode = 'VALIDATION' | 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT' | 'PERIOD_LOCKED' | 'INTERNAL'

class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly issues?: { path: string; message: string }[]
  ) {
    super(message)
  }
}

interface CompanyRow {
  id: string
  name: string
  tradingName: string | null
  companyNumber: string | null
  addressLine1: string
  addressLine2: string | null
  town: string
  county: string | null
  postcode: string
  country: string
  phone: string | null
  email: string | null
  website: string | null
  vatRegistered: boolean
  vatNumber: string | null
  vatScheme: CompanyDetail['vatScheme']
  vatReturnFrequency: CompanyDetail['vatReturnFrequency']
  flatRateBasisPoints: number | null
  baseCurrency: string
  financialYearStartMonth: number
  booksStartDate: string
  isTraining: boolean
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

interface YearRow {
  id: string
  companyId: string
  label: string
  startDate: string
  endDate: string
  status: 'OPEN' | 'CLOSED'
}

interface PeriodRow {
  id: string
  companyId: string
  financialYearId: string
  periodNumber: number
  name: string
  startDate: string
  endDate: string
  status: 'OPEN' | 'LOCKED'
  lockedAt: string | null
  lockedBy: string | null
}

interface AuditRow extends AuditEntry {
  companyId: string | null
  seq: number
}

interface UserRow {
  id: string
  username: string
  displayName: string
  role: UserView['role']
  active: boolean
  /** Training app: optional PIN, kept as a salted SHA-256 hash. */
  pinHash?: string
  createdAt: string
}

interface Store {
  users: UserRow[]
  companies: CompanyRow[]
  years: YearRow[]
  periods: PeriodRow[]
  audit: AuditRow[]
  settings: Record<string, string>
  seq: number
}

const DEMO_USERS: UserView[] = [
  { id: 'user-admin', username: 'admin', displayName: 'Alex Morgan (Administrator)', role: 'ADMINISTRATOR' },
  { id: 'user-accountant', username: 'accountant', displayName: 'Priya Shah (Accountant)', role: 'ACCOUNTANT' },
  { id: 'user-bookkeeper', username: 'bookkeeper', displayName: 'Sam Taylor (Bookkeeper)', role: 'BOOKKEEPER' },
  { id: 'user-readonly', username: 'readonly', displayName: 'Jordan Lee (Read-only)', role: 'READ_ONLY' }
]

function demoUsers(): UserRow[] {
  return DEMO_USERS.map((u) => ({ ...u, active: true, createdAt: '2026-01-01T00:00:00.000Z' }))
}

function emptyStore(): Store {
  return { users: demoUsers(), companies: [], years: [], periods: [], audit: [], settings: {}, seq: 0 }
}

function load(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Store>
      return { ...emptyStore(), ...saved, users: saved.users?.length ? saved.users : demoUsers() }
    }
  } catch {
    // Unreadable data is replaced with a fresh demo below.
  }
  return emptyStore()
}

let db: Store = load()

function save(): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
}

function newId(): string {
  return crypto.randomUUID()
}

/** Run a change as one unit: if it throws, the stored data is left exactly as it was. */
function transaction<T>(fn: () => T): T {
  const snapshot = structuredClone(db)
  try {
    const result = fn()
    save()
    return result
  } catch (err) {
    db = snapshot
    throw err
  }
}

const toUserView = (u: UserRow): UserView => ({ id: u.id, username: u.username, displayName: u.displayName, role: u.role })
const toAdminView = (u: UserRow): UserAdminView => ({ ...toUserView(u), active: u.active, hasPin: !!u.pinHash })

function currentUser(): UserView {
  const id = db.settings.currentUserId
  // A deactivated user falls back to the first active Administrator.
  const u = db.users.find((x) => x.id === id && x.active) ?? db.users.find((x) => x.active && x.role === 'ADMINISTRATOR') ?? db.users[0]
  return toUserView(u)
}

async function hashPin(pin: string, salt?: string): Promise<string> {
  const s = salt ?? Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${s}:${pin}`))
  return `${s}:${Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')}`
}

function userRecords(): UserRecord[] {
  return db.users.map((u) => ({ id: u.id, username: u.username, displayName: u.displayName, role: u.role, active: u.active }))
}

async function saveUser(input: UserSaveInput): Promise<UserAdminView> {
  const existing = input.id ? db.users.find((u) => u.id === input.id) : undefined
  if (input.id && !existing) throw new AppError('NOT_FOUND', 'User not found')
  const me = currentUser()
  const next: UserRecord = { id: input.id ?? '__new__', username: input.username, displayName: input.displayName, role: input.role, active: existing?.active ?? true }
  const problem = checkUserChange(userRecords(), next, me.id)
  if (problem) throw new AppError('VALIDATION', problem)
  const pinHash = input.pin ? await hashPin(input.pin) : undefined
  return transaction(() => {
    let row: UserRow
    if (existing) {
      row = db.users.find((u) => u.id === existing.id)!
      const oldRole = row.role
      Object.assign(row, { username: next.username, displayName: next.displayName, role: next.role })
      const changes = [oldRole !== next.role ? `role ${ROLE_LABEL[oldRole]} → ${ROLE_LABEL[next.role]}` : '', input.pin ? 'PIN set' : input.pin === null ? 'PIN removed' : ''].filter(Boolean).join(', ')
      if (pinHash) row.pinHash = pinHash
      else if (input.pin === null) delete row.pinHash
      writeAudit({ companyId: db.settings.activeCompanyId ?? null, action: 'UPDATE', entityType: 'User', entityId: row.id, summary: `Updated user ${row.displayName} (${row.username})${changes ? `: ${changes}` : ''}` })
    } else {
      row = { id: newId(), username: next.username, displayName: next.displayName, role: next.role, active: true, createdAt: new Date().toISOString(), ...(pinHash ? { pinHash } : {}) }
      db.users.push(row)
      writeAudit({ companyId: db.settings.activeCompanyId ?? null, action: 'CREATE', entityType: 'User', entityId: row.id, summary: `Added user ${row.displayName} (${row.username}): ${ROLE_LABEL[row.role]}${pinHash ? ', PIN set' : ''}` })
    }
    return toAdminView(row)
  })
}

function setUserActive(userId: string, active: boolean): UserAdminView {
  const user = db.users.find((u) => u.id === userId)
  if (!user) throw new AppError('NOT_FOUND', 'User not found')
  const problem = checkUserChange(userRecords(), { ...toUserView(user), active }, currentUser().id)
  if (problem) throw new AppError('VALIDATION', problem)
  return transaction(() => {
    const row = db.users.find((u) => u.id === userId)!
    row.active = active
    writeAudit({ companyId: db.settings.activeCompanyId ?? null, action: 'UPDATE', entityType: 'User', entityId: row.id, summary: `${active ? 'Re-activated' : 'Deactivated'} user ${row.displayName}` })
    return toAdminView(row)
  })
}

async function switchUser(userId: string, pin?: string): Promise<void> {
  const user = db.users.find((u) => u.id === userId && u.active)
  if (!user) throw new AppError('NOT_FOUND', 'User not found')
  const me = currentUser()
  if (user.pinHash && me.id !== user.id) {
    if (!pin) throw new AppError('FORBIDDEN', `Enter the PIN for ${user.displayName}`)
    if ((await hashPin(pin, user.pinHash.split(':')[0])) !== user.pinHash) throw new AppError('FORBIDDEN', 'That PIN is not correct')
  }
  transaction(() => {
    db.settings.currentUserId = user.id
    db.seq += 1
    db.audit.push({ id: newId(), seq: db.seq, companyId: db.settings.activeCompanyId ?? null, userName: user.displayName, action: 'SWITCH_USER', entityType: 'User', entityId: user.id, summary: `${me.displayName} switched user to ${user.displayName}`, createdAt: new Date().toISOString() })
  })
}

function getSettings(): AppSettingsView {
  const beginner = db.settings.beginnerMode
  return {
    beginnerMode: beginner === undefined ? true : beginner === 'true',
    activeCompanyId: db.settings.activeCompanyId ?? null,
    currentUser: currentUser()
  }
}

function writeAudit(entry: { companyId?: string | null; action: string; entityType: string; entityId?: string | null; summary: string }): void {
  db.seq += 1
  db.audit.push({
    id: newId(),
    seq: db.seq,
    companyId: entry.companyId ?? null,
    userName: currentUser().displayName,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    summary: entry.summary,
    createdAt: new Date().toISOString()
  })
}

function toCompanyDetail(c: CompanyRow): CompanyDetail {
  const { flatRateBasisPoints, archivedAt, ...rest } = c
  return { ...rest, flatRatePercent: flatRateBasisPoints === null ? null : flatRateBasisPoints / 100, archived: archivedAt !== null }
}

function toColumns(input: CompanyInput) {
  const c = companyInputSchema.parse(input)
  return {
    name: c.name,
    tradingName: c.tradingName ?? null,
    companyNumber: c.companyNumber?.toUpperCase() ?? null,
    addressLine1: c.addressLine1,
    addressLine2: c.addressLine2 ?? null,
    town: c.town,
    county: c.county ?? null,
    postcode: normalisePostcode(c.postcode),
    country: c.country,
    phone: c.phone ?? null,
    email: c.email ?? null,
    website: c.website ?? null,
    vatRegistered: c.vatRegistered,
    vatNumber: c.vatRegistered && c.vatNumber ? normaliseVatNumber(c.vatNumber) : null,
    vatScheme: c.vatScheme,
    vatReturnFrequency: c.vatReturnFrequency,
    flatRateBasisPoints: c.vatScheme === 'FLAT_RATE' && c.flatRatePercent !== undefined ? Math.round(c.flatRatePercent * 100) : null,
    financialYearStartMonth: c.financialYearStartMonth,
    booksStartDate: c.booksStartDate
  }
}

function requireCompany(id: string): CompanyRow {
  const c = db.companies.find((x) => x.id === id)
  if (!c) throw new AppError('NOT_FOUND', 'Company not found')
  return c
}

function createFinancialYear(companyId: string, plan: FinancialYearPlan): void {
  const yearId = newId()
  db.years.push({ id: yearId, companyId, label: plan.label, startDate: plan.startDate, endDate: plan.endDate, status: 'OPEN' })
  for (const p of plan.periods) {
    db.periods.push({
      id: newId(),
      companyId,
      financialYearId: yearId,
      periodNumber: p.periodNumber,
      name: p.name,
      startDate: p.startDate,
      endDate: p.endDate,
      status: 'OPEN',
      lockedAt: null,
      lockedBy: null
    })
  }
}

function toPeriodView(p: PeriodRow): PeriodView {
  const { companyId: _c, financialYearId: _y, ...view } = p
  return view
}

function listCompanies(includeArchived: boolean): CompanySummary[] {
  const today = todayIso()
  return db.companies
    .filter((c) => includeArchived || c.archivedAt === null)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({
      id: c.id,
      name: c.name,
      tradingName: c.tradingName,
      postcode: c.postcode,
      vatRegistered: c.vatRegistered,
      isTraining: c.isTraining,
      archived: c.archivedAt !== null,
      currentFinancialYear: db.years.find((y) => y.companyId === c.id && y.startDate <= today && y.endDate >= today)?.label ?? null
    }))
}

function createCompany(input: CompanyInput, isTraining = false): CompanyDetail {
  const data = toColumns(input)
  if (db.companies.some((c) => c.name === data.name && c.archivedAt === null)) {
    throw new AppError('CONFLICT', `A company called "${data.name}" already exists`)
  }
  const plan = financialYearFor(data.booksStartDate, data.financialYearStartMonth)
  return transaction(() => {
    const now = new Date().toISOString()
    const row: CompanyRow = { id: newId(), ...data, baseCurrency: 'GBP', isTraining, archivedAt: null, createdAt: now, updatedAt: now }
    db.companies.push(row)
    createFinancialYear(row.id, plan)
    writeAudit({ companyId: row.id, action: 'CREATE', entityType: 'Company', entityId: row.id, summary: `Created company ${row.name} with financial year ${plan.label}` })
    return toCompanyDetail(row)
  })
}

function updateCompany(id: string, input: CompanyInput): CompanyDetail {
  const before = requireCompany(id)
  const data = toColumns(input)
  if (data.financialYearStartMonth !== before.financialYearStartMonth || data.booksStartDate !== before.booksStartDate) {
    throw new AppError('VALIDATION', 'The financial year start and books start date cannot be changed after the company is created.', [
      { path: 'financialYearStartMonth', message: 'Fixed once the company exists' }
    ])
  }
  const changed = Object.keys(data).filter((k) => (before as unknown as Record<string, unknown>)[k] !== (data as Record<string, unknown>)[k])
  return transaction(() => {
    const row = requireCompany(id)
    Object.assign(row, data, { updatedAt: new Date().toISOString() })
    if (changed.length) writeAudit({ companyId: id, action: 'UPDATE', entityType: 'Company', entityId: id, summary: `Updated company details: ${changed.join(', ')}` })
    return toCompanyDetail(row)
  })
}

function archiveCompany(id: string, archived: boolean): CompanyDetail {
  return transaction(() => {
    const row = requireCompany(id)
    row.archivedAt = archived ? new Date().toISOString() : null
    row.updatedAt = new Date().toISOString()
    writeAudit({ companyId: id, action: archived ? 'ARCHIVE' : 'RESTORE', entityType: 'Company', entityId: id, summary: `${archived ? 'Archived' : 'Restored'} company ${row.name}` })
    return toCompanyDetail(row)
  })
}

function switchCompany(id: string): void {
  const company = requireCompany(id)
  if (company.archivedAt) throw new AppError('VALIDATION', 'Restore this company before opening it')
  transaction(() => {
    db.settings.activeCompanyId = id
  })
}

function listFinancialYears(companyId: string): FinancialYearView[] {
  requireCompany(companyId)
  return db.years
    .filter((y) => y.companyId === companyId)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map((y) => ({
      id: y.id,
      label: y.label,
      startDate: y.startDate,
      endDate: y.endDate,
      status: y.status,
      periods: db.periods
        .filter((p) => p.financialYearId === y.id)
        .sort((a, b) => a.periodNumber - b.periodNumber)
        .map(toPeriodView)
    }))
}

function addFinancialYear(companyId: string): FinancialYearView[] {
  const company = requireCompany(companyId)
  const last = db.years.filter((y) => y.companyId === companyId).sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
  if (!last) throw new AppError('INTERNAL', 'Company has no financial year')
  const { year, month, day } = parseIso(last.endDate)
  const next = new Date(Date.UTC(year, month - 1, day + 1))
  const plan = financialYearFor(toIso(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate()), company.financialYearStartMonth)
  transaction(() => {
    createFinancialYear(companyId, plan)
    writeAudit({ companyId, action: 'CREATE', entityType: 'FinancialYear', summary: `Added financial year ${plan.label}` })
  })
  return listFinancialYears(companyId)
}

function setPeriodLock(periodId: string, locked: boolean): PeriodView {
  const period = db.periods.find((p) => p.id === periodId)
  if (!period) throw new AppError('NOT_FOUND', 'Accounting period not found')
  if ((period.status === 'LOCKED') === locked) return toPeriodView(period)
  const sameCompany = db.periods.filter((p) => p.companyId === period.companyId)
  if (locked) {
    const earlierOpen = sameCompany.filter((p) => p.status === 'OPEN' && p.startDate < period.startDate).sort((a, b) => a.startDate.localeCompare(b.startDate))[0]
    if (earlierOpen) throw new AppError('VALIDATION', `Lock ${earlierOpen.name} first — periods are locked in date order.`)
  } else {
    const laterLocked = sameCompany.filter((p) => p.status === 'LOCKED' && p.startDate > period.startDate).sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
    if (laterLocked) throw new AppError('VALIDATION', `Unlock ${laterLocked.name} first — periods are unlocked from the latest backwards.`)
  }
  return transaction(() => {
    const row = db.periods.find((p) => p.id === periodId)!
    Object.assign(row, locked ? { status: 'LOCKED', lockedAt: new Date().toISOString(), lockedBy: currentUser().displayName } : { status: 'OPEN', lockedAt: null, lockedBy: null })
    writeAudit({ companyId: row.companyId, action: locked ? 'LOCK_PERIOD' : 'UNLOCK_PERIOD', entityType: 'AccountingPeriod', entityId: periodId, summary: `${locked ? 'Locked' : 'Unlocked'} period ${row.name}` })
    return toPeriodView(row)
  })
}

/** Fictional training company. All details are invented for practice (same data as the desktop app). */
function trainingCompanyInput(today = todayIso()): CompanyInput {
  const [y, m] = today.split('-').map(Number)
  const fyStartYear = m >= 4 ? y : y - 1
  return {
    name: 'Daniel Office Supplies Ltd',
    tradingName: 'Daniel Office Supplies',
    companyNumber: '09876543',
    addressLine1: 'Unit 4, Meridian Trade Park',
    addressLine2: 'Hawthorn Road',
    town: 'Leicester',
    county: 'Leicestershire',
    postcode: 'LE4 9XZ',
    country: 'United Kingdom',
    phone: '0116 496 0123',
    email: 'accounts@danieloffice.example',
    website: 'www.danieloffice.example',
    vatRegistered: true,
    vatNumber: 'GB555987621',
    vatScheme: 'STANDARD',
    vatReturnFrequency: 'QUARTERLY',
    financialYearStartMonth: 4,
    booksStartDate: `${fyStartYear}-04-01`
  }
}

function deleteCompanyData(id: string): void {
  db.companies = db.companies.filter((c) => c.id !== id)
  db.years = db.years.filter((y) => y.companyId !== id)
  db.periods = db.periods.filter((p) => p.companyId !== id)
  db.audit = db.audit.filter((a) => a.companyId !== id)
}

function resetTrainingCompany(): CompanyDetail {
  const existing = db.companies.filter((c) => c.isTraining)
  const activeId = db.settings.activeCompanyId
  return transaction(() => {
    for (const c of existing) deleteCompanyData(c.id)
    writeAudit({ action: 'RESET', entityType: 'Company', summary: 'Reset training company practice data' })
    const created = createCompany(trainingCompanyInput(), true)
    if (!activeId || existing.some((c) => c.id === activeId)) db.settings.activeCompanyId = created.id
    return created
  })
}

function ensureTrainingCompany(): void {
  if (db.companies.length > 0) return
  const company = createCompany(trainingCompanyInput(), true)
  transaction(() => {
    db.settings.activeCompanyId = company.id
  })
}

type Handler = (input: any) => unknown
const routes: { [C in IpcChannel]: { permission: Permission; handler: Handler } } = {
  'app:info': {
    permission: 'read',
    handler: () => ({
      name: 'LedgerDesk UK (web demo)',
      version: __APP_VERSION__,
      databasePath: 'This browser only (localStorage)',
      electron: 'not used in the web demo',
      node: 'not used in the web demo'
    })
  },
  'settings:get': { permission: 'read', handler: () => getSettings() },
  'settings:setBeginnerMode': {
    permission: 'read',
    handler: (i) => {
      transaction(() => {
        db.settings.beginnerMode = String(i.enabled)
      })
      return getSettings()
    }
  },
  'users:list': { permission: 'read', handler: () => db.users.filter((u) => u.active).map(toAdminView) },
  'users:listAll': { permission: 'admin', handler: () => db.users.map(toAdminView) },
  'users:save': { permission: 'admin', handler: (i) => saveUser(i) },
  'users:setActive': { permission: 'admin', handler: (i) => setUserActive(i.userId, i.active) },
  // Switching user is always allowed (with the PIN, if the user has one) so a read-only user can switch back.
  'users:switch': {
    permission: 'read',
    handler: async (i) => {
      await switchUser(i.userId, i.pin)
      return getSettings()
    }
  },
  'company:list': { permission: 'read', handler: (i) => listCompanies(i.includeArchived) },
  'company:get': { permission: 'read', handler: (i) => toCompanyDetail(requireCompany(i.id)) },
  'company:create': { permission: 'manage', handler: (i) => createCompany(i) },
  'company:update': { permission: 'manage', handler: (i) => updateCompany(i.id, i.data) },
  'company:switch': {
    permission: 'read',
    handler: (i) => {
      switchCompany(i.id)
      return getSettings()
    }
  },
  'company:archive': { permission: 'manage', handler: (i) => archiveCompany(i.id, i.archived) },
  'company:financialYears': { permission: 'read', handler: (i) => listFinancialYears(i.companyId) },
  'company:addFinancialYear': { permission: 'manage', handler: (i) => addFinancialYear(i.companyId) },
  'company:setPeriodLock': { permission: 'manage', handler: (i) => setPeriodLock(i.periodId, i.locked) },
  'company:resetTrainingCompany': { permission: 'manage', handler: () => resetTrainingCompany() },
  'audit:list': {
    permission: 'read',
    handler: (i) =>
      db.audit
        .filter((a) => !i.companyId || a.companyId === i.companyId)
        .sort((a, b) => b.seq - a.seq)
        .slice(0, i.limit)
        .map(({ companyId: _c, seq: _s, ...entry }) => entry)
  },
  'audit:record': {
    permission: 'write',
    handler: (i) => {
      requireCompany(i.companyId)
      transaction(() => writeAudit(i))
      return null
    }
  }
}

async function handle(channel: string, payload: unknown): Promise<IpcResult<unknown>> {
  try {
    if (!Object.prototype.hasOwnProperty.call(ipcContract, channel)) throw new AppError('VALIDATION', `Unknown request "${channel}"`)
    const c = channel as IpcChannel
    const input = ipcContract[c].input.parse(payload)
    const user = currentUser()
    const route = routes[c]
    if (!roleCan(user.role, route.permission)) {
      throw new AppError('FORBIDDEN', `${user.displayName} does not have permission to do this. Switch to a user with more access.`)
    }
    // Return a copy so the page can never change stored data by accident.
    return { ok: true, data: structuredClone(await route.handler(input)) }
  } catch (err) {
    if (err instanceof ZodError) {
      const issues = err.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
      return { ok: false, error: { code: 'VALIDATION', message: issues[0]?.message ?? 'Invalid request', issues } }
    }
    if (err instanceof AppError) return { ok: false, error: { code: err.code, message: err.message, issues: err.issues } }
    console.error(`[web demo] ${channel} failed`, err)
    return { ok: false, error: { code: 'INTERNAL', message: 'An unexpected error occurred. The operation was not completed.' } }
  }
}

/** Create the browser backend, adding the demo training company on first visit. */
export function createWebBackend(): LedgerDeskApi {
  ensureTrainingCompany()
  return { invoke: ((channel: string, payload?: unknown) => handle(channel, payload)) as LedgerDeskApi['invoke'] }
}

/** Remove every change made in this browser and start again with the training company only. */
export function clearWebDemo(): void {
  for (const key of Object.keys(localStorage)) if (key.startsWith('ledgerdesk-')) localStorage.removeItem(key)
  db = emptyStore()
}
