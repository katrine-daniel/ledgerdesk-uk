/**
 * Test harness for the ledger engine: an in-memory localStorage and a fake company API with one
 * financial year (April 2026 to March 2027) whose periods can be locked by the test.
 */
import type { CompanyDetail, FinancialYearView, UserView } from '@shared/ipc-contract'
import type { BooksCtx } from '../../../src/renderer/src/books/engine'
import { forgetBooks, readBooks } from '../../../src/renderer/src/books/store'
import type { BooksData } from '../../../src/renderer/src/books/types'

class MemoryStorage {
  private m = new Map<string, string>()
  get length() {
    return this.m.size
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null
  }
  getItem(k: string) {
    return this.m.has(k) ? this.m.get(k)! : null
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v))
  }
  removeItem(k: string) {
    this.m.delete(k)
  }
  clear() {
    this.m.clear()
  }
}
Object.defineProperty(globalThis, 'localStorage', { value: new MemoryStorage(), configurable: true, writable: true })

export const state = { locked: new Set<number>(), audit: [] as string[], years: [] as FinancialYearView[] }

function makeYear(startYear: number): FinancialYearView {
  const periods = Array.from({ length: 12 }, (_, i) => {
    const m = ((3 + i) % 12) + 1
    const y = m >= 4 ? startYear : startYear + 1
    const end = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const mm = String(m).padStart(2, '0')
    return { id: `p${startYear}-${i + 1}`, periodNumber: i + 1, name: `P${i + 1}`, startDate: `${y}-${mm}-01`, endDate: `${y}-${mm}-${end}`, status: 'OPEN' as 'OPEN' | 'LOCKED', lockedAt: null, lockedBy: null }
  })
  return { id: `fy${startYear}`, label: `FY ${startYear}/${String(startYear + 1).slice(2)}`, startDate: `${startYear}-04-01`, endDate: `${startYear + 1}-03-31`, status: 'OPEN', periods }
}

/** Implementation of the mocked `api()` used by the engine. */
export async function fakeApi(channel: string, input?: Record<string, unknown>): Promise<unknown> {
  if (!state.years.length) state.years = [makeYear(2026)]
  switch (channel) {
    case 'company:financialYears':
      return state.years.map((y) => ({ ...y, periods: y.periods.map((p) => ({ ...p, status: state.locked.has(p.periodNumber) && y.id === 'fy2026' ? 'LOCKED' : p.status })) }))
    case 'audit:record':
      state.audit.push(String(input?.summary))
      return null
    case 'company:addFinancialYear':
      state.years.push(makeYear(2026 + state.years.length))
      return null
    case 'company:setPeriodLock': {
      for (const y of state.years) for (const p of y.periods) if (p.id === input?.periodId) p.status = input?.locked ? 'LOCKED' : 'OPEN'
      return null
    }
    default:
      throw new Error(`fakeApi: unexpected channel ${channel}`)
  }
}

export function company(over: Partial<CompanyDetail> = {}): CompanyDetail {
  return {
    id: 'test-co',
    name: 'Test Trading Ltd',
    tradingName: null,
    companyNumber: null,
    addressLine1: '1 High Street',
    addressLine2: null,
    town: 'Leeds',
    county: null,
    postcode: 'LS1 1AA',
    country: 'United Kingdom',
    phone: null,
    email: null,
    website: null,
    vatRegistered: true,
    vatNumber: 'GB123456789',
    vatScheme: 'STANDARD',
    vatReturnFrequency: 'QUARTERLY',
    flatRatePercent: null,
    baseCurrency: 'GBP',
    financialYearStartMonth: 4,
    booksStartDate: '2026-04-01',
    isTraining: true,
    archived: false,
    createdAt: '2026-04-01T00:00:00Z',
    updatedAt: '2026-04-01T00:00:00Z',
    ...over
  }
}

export const admin: UserView = { id: 'u1', username: 'admin', displayName: 'Alex Admin', role: 'ADMINISTRATOR' }

/** A fresh, empty set of books for each test. */
export function freshCtx(over: Partial<CompanyDetail> = {}, user: UserView = admin): BooksCtx {
  const c = company(over)
  forgetBooks(c.id)
  state.locked.clear()
  state.audit.length = 0
  state.years = []
  return { company: c, user }
}

export const books = (ctx: BooksCtx): BooksData => readBooks(ctx.company.id)

/** Every transaction must balance; returns the totals of all debits and credits. */
export function assertAllBalanced(d: BooksData): void {
  for (const t of d.txns) {
    const dr = t.lines.reduce((s, l) => s + l.debit, 0)
    const cr = t.lines.reduce((s, l) => s + l.credit, 0)
    if (dr !== cr) throw new Error(`Transaction ${t.number} (${t.type}) does not balance: ${dr} vs ${cr}`)
  }
}

export function balance(d: BooksData, code: string): number {
  return d.txns.reduce((s, t) => s + t.lines.filter((l) => l.accountCode === code).reduce((x, l) => x + l.debit - l.credit, 0), 0)
}
