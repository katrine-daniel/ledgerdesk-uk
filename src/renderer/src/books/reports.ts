/** Read-only calculations over the books: balances, financial statements, aged reports and the VAT return. */
import type { CompanyDetail } from '@shared/ipc-contract'
import { applyBasisPoints, sumPence, type Pence } from '@shared/money'
import type { Account, AccountGroup, BooksData, Item, Txn, VatEntry } from './types'

interface Range {
  from?: string
  to?: string
}

const inRange = (date: string, r: Range) => (!r.from || date >= r.from) && (!r.to || date <= r.to)

/** Debit-positive balance of an account over a date range. */
export function accountBalance(d: BooksData, code: string, range: Range = {}): Pence {
  let total = 0
  for (const t of d.txns) {
    if (!inRange(t.date, range)) continue
    for (const l of t.lines) if (l.accountCode === code) total += l.debit - l.credit
  }
  return total
}

/** department: a code, '__NONE__' for lines with no department, or undefined for everything. */
export function allBalances(d: BooksData, range: Range = {}, exclude?: (t: Txn) => boolean, department?: string): Map<string, { debit: Pence; credit: Pence }> {
  const map = new Map<string, { debit: Pence; credit: Pence }>()
  for (const t of d.txns) {
    if (!inRange(t.date, range) || exclude?.(t)) continue
    for (const l of t.lines) {
      if (department !== undefined && (department === '__NONE__' ? !!l.departmentCode : l.departmentCode !== department)) continue
      const cur = map.get(l.accountCode) ?? { debit: 0, credit: 0 }
      cur.debit += l.debit
      cur.credit += l.credit
      map.set(l.accountCode, cur)
    }
  }
  return map
}

export interface TbRow {
  account: Account
  debit: Pence
  credit: Pence
}

export function trialBalance(d: BooksData, asAt: string): { rows: TbRow[]; debit: Pence; credit: Pence } {
  const balances = allBalances(d, { to: asAt })
  const rows: TbRow[] = []
  for (const account of d.accounts) {
    const b = balances.get(account.code)
    if (!b) continue
    const net = b.debit - b.credit
    if (!net) continue
    rows.push({ account, debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 })
  }
  return { rows, debit: sumPence(rows.map((r) => r.debit)), credit: sumPence(rows.map((r) => r.credit)) }
}

export interface StatementSection {
  title: string
  rows: { code: string; name: string; amount: Pence }[]
  total: Pence
}

function section(d: BooksData, title: string, groups: AccountGroup[], balances: Map<string, { debit: Pence; credit: Pence }>, sign: 1 | -1): StatementSection {
  const rows = d.accounts
    .filter((a) => groups.includes(a.group))
    .map((a) => {
      const b = balances.get(a.code)
      return { code: a.code, name: a.name, amount: b ? (b.debit - b.credit) * sign : 0 }
    })
    .filter((r) => r.amount !== 0)
  return { title, rows, total: sumPence(rows.map((r) => r.amount)) }
}

/** Profit and loss for a date range. Year-end closing entries are left out so closed years still report. */
export function profitAndLoss(d: BooksData, from: string, to: string, department?: string) {
  const b = allBalances(d, { from, to }, (t) => t.type === 'YEAR_END', department)
  const sales = section(d, 'Sales', ['SALES'], b, -1)
  const costOfSales = section(d, 'Cost of sales', ['COST_OF_SALES'], b, 1)
  // Show cost of sales as opening stock + purchases (and other costs) − closing stock.
  const sys = (code: string) => d.accounts.find((a) => a.code === code)?.system
  const rank = (code: string) => (sys(code) === 'STOCK_MOVEMENT' ? 0 : sys(code) === 'CLOSING_STOCK' ? 2 : 1)
  costOfSales.rows.sort((x, y) => rank(x.code) - rank(y.code) || x.code.localeCompare(y.code))
  const otherIncome = section(d, 'Other income', ['OTHER_INCOME'], b, -1)
  const overheads = section(d, 'Overheads', ['OVERHEAD'], b, 1)
  const grossProfit = sales.total - costOfSales.total
  const netProfit = grossProfit + otherIncome.total - overheads.total
  return { sales, costOfSales, grossProfit, otherIncome, overheads, netProfit }
}

export function balanceSheet(d: BooksData, asAt: string) {
  const b = allBalances(d, { to: asAt })
  const fixed = section(d, 'Fixed assets', ['FIXED_ASSET'], b, 1)
  const current = section(d, 'Current assets', ['CURRENT_ASSET', 'BANK'], b, 1)
  const currentLiabilities = section(d, 'Current liabilities', ['CURRENT_LIABILITY'], b, -1)
  const longTerm = section(d, 'Long-term liabilities', ['LONG_TERM_LIABILITY'], b, -1)
  const equity = section(d, 'Capital and reserves', ['EQUITY'], b, -1)
  // Income and expense not yet closed to retained earnings: the profit for the current period.
  const unclosed = -sumPence(d.accounts.filter((a) => a.type === 'INCOME' || a.type === 'EXPENSE').map((a) => { const x = b.get(a.code); return x ? x.debit - x.credit : 0 }))
  if (unclosed) {
    equity.rows.push({ code: '', name: 'Profit/(loss) for the current period', amount: unclosed })
    equity.total += unclosed
  }
  const netCurrent = current.total - currentLiabilities.total
  const netAssets = fixed.total + netCurrent - longTerm.total
  return { fixed, current, currentLiabilities, netCurrent, longTerm, netAssets, equity }
}

export interface AgedRow {
  contactId: string
  code: string
  name: string
  current: Pence
  d30: Pence
  d60: Pence
  d90: Pence
  older: Pence
  total: Pence
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
}

/** Outstanding items as at a date, aged by days past their due date. */
export function agedReport(d: BooksData, kind: 'CUSTOMER' | 'SUPPLIER', asAt: string): AgedRow[] {
  const charges = kind === 'CUSTOMER' ? ['SI', 'SF'] : ['PI', 'PF']
  const rows: AgedRow[] = []
  for (const c of d.contacts.filter((x) => x.kind === kind)) {
    const row: AgedRow = { contactId: c.id, code: c.code, name: c.name, current: 0, d30: 0, d60: 0, d90: 0, older: 0, total: 0 }
    for (const i of d.items.filter((x) => x.contactId === c.id && !x.voided && x.date <= asAt)) {
      const allocated = sumPence(d.allocations.filter((a) => (a.chargeId === i.id || a.settlementId === i.id) && a.date <= asAt).map((a) => a.amount))
      const out = (i.gross - allocated) * (charges.includes(i.kind) ? 1 : -1)
      if (!out) continue
      const age = daysBetween(i.dueDate, asAt)
      if (age <= 0 || out < 0) row.current += out
      else if (age <= 30) row.d30 += out
      else if (age <= 60) row.d60 += out
      else if (age <= 90) row.d90 += out
      else row.older += out
      row.total += out
    }
    if (row.total || row.current || row.d30 || row.d60 || row.d90 || row.older) rows.push(row)
  }
  return rows
}

export interface LedgerRow {
  txn: Txn
  debit: Pence
  credit: Pence
  balance: Pence
  description: string
}

export function accountActivity(d: BooksData, code: string, from: string, to: string): { opening: Pence; rows: LedgerRow[]; closing: Pence } {
  const opening = accountBalance(d, code, { to: dayBefore(from) })
  let balance = opening
  const rows: LedgerRow[] = []
  for (const t of [...d.txns].sort((a, b) => a.date.localeCompare(b.date) || a.number - b.number)) {
    if (!inRange(t.date, { from, to })) continue
    for (const l of t.lines) {
      if (l.accountCode !== code) continue
      balance += l.debit - l.credit
      rows.push({ txn: t, debit: l.debit, credit: l.credit, balance, description: l.description || t.description })
    }
  }
  return { opening, rows, closing: balance }
}

export function dayBefore(date: string): string {
  const t = new Date(`${date}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() - 1)
  return t.toISOString().slice(0, 10)
}

export interface StatementRow {
  item: Item
  debit: Pence
  credit: Pence
  balance: Pence
}

/** Customer or supplier statement: every item in date order with a running balance (positive = owed). */
export function contactStatement(d: BooksData, contactId: string, from: string, to: string): { opening: Pence; rows: StatementRow[]; closing: Pence } {
  const items = d.items.filter((i) => i.contactId === contactId && !i.voided).sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
  const isCharge = (i: Item) => ['SI', 'SF', 'PI', 'PF'].includes(i.kind)
  let opening = 0
  for (const i of items) if (i.date < from) opening += isCharge(i) ? i.gross : -i.gross
  let balance = opening
  const rows: StatementRow[] = []
  for (const i of items) {
    if (i.date < from || i.date > to) continue
    const charge = isCharge(i)
    balance += charge ? i.gross : -i.gross
    rows.push({ item: i, debit: charge ? i.gross : 0, credit: charge ? 0 : i.gross, balance })
  }
  return { opening, rows, closing: balance }
}

export function budgetVsActual(d: BooksData, from: string, to: string, department?: string) {
  const months: string[] = []
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); ) {
    months.push(m)
    const [y, mm] = m.split('-').map(Number)
    m = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`
  }
  const b = allBalances(d, { from, to }, (t) => t.type === 'YEAR_END', department)
  return d.accounts
    .filter((a) => a.type === 'INCOME' || a.type === 'EXPENSE')
    .map((a) => {
      const sign = a.type === 'INCOME' ? -1 : 1
      const x = b.get(a.code)
      const actual = x ? (x.debit - x.credit) * sign : 0
      const budget = sumPence(months.map((m) => d.budgets[a.code]?.[m] ?? 0))
      return { account: a, budget, actual, variance: actual - budget }
    })
    .filter((r) => r.budget || r.actual)
}

export type VatScheme = 'STANDARD' | 'CASH' | 'FLAT_RATE'

export function vatScheme(company: CompanyDetail): VatScheme {
  return company.vatScheme === 'CASH' ? 'CASH' : company.vatScheme === 'FLAT_RATE' ? 'FLAT_RATE' : 'STANDARD'
}

const wholePounds = (p: Pence) => Math.trunc(p / 100) * 100

/**
 * The nine-box VAT return for everything up to the period end not already in a finalised return
 * (so late entries are picked up by the next return). Boxes 6–9 are in whole pounds, as HMRC requires.
 */
export const LIMITED_COST_RATE = 16.5

export interface LimitedCostTest {
  mode: 'AUTO' | 'YES' | 'NO'
  /** VAT-inclusive cost of relevant goods (purchases posted to cost of sales accounts) in the period. */
  goods: Pence
  /** VAT-inclusive turnover (box 6 under the flat rate scheme). */
  turnover: Pence
  /** 2% of turnover. */
  twoPercent: Pence
  /** £1,000 a year, pro rata to the length of the return period. */
  minimum: Pence
  applies: boolean
  rate: number
}

function monthsInPeriod(start: string, end: string): number {
  const [sy, sm, sd] = start.split('-').map(Number)
  const [ey, em, ed] = end.split('-').map(Number)
  return Math.max(1, Math.round((ey - sy) * 12 + (em - sm) + (ed + 1 - sd) / 30))
}

/**
 * Flat Rate Scheme limited cost trader test (training version): a business is a limited cost
 * trader if its relevant goods cost less than 2% of its VAT-inclusive turnover, or less than £1,000
 * a year (pro rata), and must then use 16.5%. Relevant goods are approximated as purchases posted
 * to cost of sales accounts (HMRC's full rules exclude capital items, food for staff, vehicles and fuel).
 */
export function limitedCostTest(d: BooksData, entries: VatEntry[], turnover: Pence, periodStart: string, periodEnd: string): Omit<LimitedCostTest, 'mode' | 'rate' | 'applies'> & { lowCost: boolean } {
  const cos = new Set(d.accounts.filter((a) => a.group === 'COST_OF_SALES').map((a) => a.code))
  const byTxn = new Map<string, { net: Pence; vat: Pence }>()
  for (const e of entries.filter((x) => x.side === 'INPUT')) {
    const cur = byTxn.get(e.txnId) ?? { net: 0, vat: 0 }
    byTxn.set(e.txnId, { net: cur.net + e.net, vat: cur.vat + e.vat })
  }
  let goods = 0
  for (const [txnId, v] of byTxn) {
    const t = d.txns.find((x) => x.id === txnId)
    if (!t) continue
    const cosNet = sumPence(t.lines.filter((l) => cos.has(l.accountCode)).map((l) => l.debit - l.credit))
    if (!cosNet) continue
    goods += cosNet + (v.net ? Math.round((v.vat * cosNet) / v.net) : 0)
  }
  const twoPercent = Math.round(turnover * 0.02)
  const minimum = Math.round((100000 * monthsInPeriod(periodStart, periodEnd)) / 12)
  return { goods, turnover, twoPercent, minimum, lowCost: goods < twoPercent || goods < minimum }
}

/**
 * The nine-box VAT return for everything up to the period end not already in a finalised return
 * (so late entries are picked up by the next return). Boxes 6–9 are in whole pounds, as HMRC requires.
 *  - Standard: invoice-date VAT. Cash accounting: VAT when paid or received.
 *  - Flat rate: box 1 = flat % (or 16.5% for a limited cost trader) of VAT-inclusive turnover.
 *  - Domestic reverse charge and bad debt relief entries count on their own date under every scheme.
 */
export function computeVatReturn(d: BooksData, company: CompanyDetail, periodEnd: string, periodStart?: string) {
  const scheme = vatScheme(company)
  const start = periodStart ?? (() => { const t = new Date(`${periodEnd}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); t.setUTCMonth(t.getUTCMonth() - 3); return t.toISOString().slice(0, 10) })()
  const outside = new Set(d.vatCodes.filter((v) => v.outsideScope).map((v) => v.code))
  const entries: VatEntry[] = d.vatEntries.filter(
    (e) => !e.returnId && e.date <= periodEnd && !outside.has(e.code) && (e.basis === 'BOTH' || (scheme === 'CASH' ? e.basis === 'CASH' : e.basis === 'INVOICE'))
  )
  const outputs = entries.filter((e) => e.side === 'OUTPUT')
  const inputs = entries.filter((e) => e.side === 'INPUT')
  const outVat = sumPence(outputs.map((e) => e.vat))
  const outNet = sumPence(outputs.map((e) => e.net))
  const inVat = sumPence(inputs.map((e) => e.vat))
  const inNet = sumPence(inputs.map((e) => e.net))
  let box1: Pence
  let box4: Pence
  let box6: Pence
  let lct: LimitedCostTest | undefined
  if (scheme === 'FLAT_RATE') {
    box6 = outNet + outVat
    const mode = d.vatSettings?.limitedCostTrader ?? 'AUTO'
    const test = limitedCostTest(d, entries, box6, start, periodEnd)
    const applies = mode === 'YES' || (mode === 'AUTO' && test.lowCost)
    const rate = applies ? LIMITED_COST_RATE : company.flatRatePercent ?? 0
    lct = { mode, goods: test.goods, turnover: test.turnover, twoPercent: test.twoPercent, minimum: test.minimum, applies, rate }
    box1 = applyBasisPoints(box6, Math.round(rate * 100))
    box4 = 0
  } else {
    box1 = outVat
    box4 = inVat
    box6 = outNet
  }
  const box2 = 0
  const box3 = box1 + box2
  const box5 = box3 - box4
  const boxes: [Pence, Pence, Pence, Pence, Pence, Pence, Pence, Pence, Pence] = [box1, box2, box3, box4, box5, wholePounds(box6), wholePounds(inNet), 0, 0]
  return { scheme, entries, boxes, lct }
}

export const VAT_BOX_LABELS = [
  'VAT due on sales and other outputs',
  'VAT due on acquisitions from the EU (Northern Ireland goods only)',
  'Total VAT due (box 1 + box 2)',
  'VAT reclaimed on purchases and other inputs',
  'Net VAT to pay to HMRC or reclaim (box 3 – box 4)',
  'Total value of sales and other outputs, excluding VAT',
  'Total value of purchases and other inputs, excluding VAT',
  'Total value of supplies of goods to the EU (Northern Ireland only)',
  'Total value of acquisitions of goods from the EU (Northern Ireland only)'
]

/** Turn rows into a CSV file and download it. */
export function downloadCsv(filename: string, header: string[], rows: (string | number)[][]): void {
  const esc = (v: string | number) => {
    const s = String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
