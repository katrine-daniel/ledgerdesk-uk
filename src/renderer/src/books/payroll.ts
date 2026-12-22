/**
 * Training payroll calculator using 2025/26 rates and thresholds (most are frozen for 2026/27).
 * Simplified for learning: monthly pay, cumulative PAYE for England/Northern Ireland, Scotland (S
 * codes) and Wales (C codes), Class 1 NI category A, student and postgraduate loans, SSP and SMP
 * basics and auto-enrolment pension on qualifying earnings. It is not a certified payroll service.
 */
import { parseIso } from '@shared/dates'
import type { Pence } from '@shared/money'
import type { BooksData, Employee, Payslip, StudentLoanPlan } from './types'
import { BooksError } from './store'

export const PAYROLL_RATES = {
  personalAllowance: 1257000,
  basicBand: 3770000,
  higherLimit: 12514000,
  niPrimaryThresholdMonthly: 104800,
  niUpperEarningsMonthly: 418900,
  niEmployeeMain: 800,
  niEmployeeUpper: 200,
  niSecondaryThresholdMonthly: 41700,
  niEmployer: 1500,
  pensionLowerMonthly: 52000,
  pensionUpperMonthly: 418900,
  pensionEmployee: 500,
  pensionEmployer: 300,
  /** Lower earnings limit per week: average weekly earnings must reach this for SSP and SMP. */
  lowerEarningsWeekly: 12500,
  sspWeekly: 11875,
  sspWaitingDays: 3,
  smpStandardWeekly: 18718,
  smpWeeks: 39,
  smpHigherWeeks: 6,
  /** Share of SMP an employer can recover from HMRC (not a small employer). */
  smpRecoveryBp: 9200
} as const

export type TaxRegion = 'RUK' | 'SCOTLAND' | 'WALES'
export const REGION_LABEL: Record<TaxRegion, string> = { RUK: 'England and Northern Ireland', SCOTLAND: 'Scotland (S code)', WALES: 'Wales (C code)' }

/** Bands of taxable income above the personal allowance: [width of band in pence a year, rate in basis points]. */
const BANDS: Record<TaxRegion, [number, number][]> = {
  RUK: [[3770000, 2000], [7487000, 4000], [Infinity, 4500]],
  WALES: [[3770000, 2000], [7487000, 4000], [Infinity, 4500]],
  // Scotland 2025/26: starter 19%, basic 20%, intermediate 21%, higher 42%, advanced 45% up to £125,140, top 48%.
  SCOTLAND: [[282700, 1900], [1209400, 2000], [1617100, 2100], [3133800, 4200], [5014000, 4500], [Infinity, 4800]]
}

/** Flat-rate codes: BR is the basic rate; D0, D1 (and in Scotland D2, D3) are the higher bands. */
const FLAT: Record<TaxRegion, Record<string, number>> = {
  RUK: { BR: 2000, D0: 4000, D1: 4500 },
  WALES: { BR: 2000, D0: 4000, D1: 4500 },
  SCOTLAND: { BR: 2000, D0: 2100, D1: 4200, D2: 4500, D3: 4800 }
}

export const STUDENT_LOANS: Record<Exclude<StudentLoanPlan, 'NONE'>, { label: string; annualThreshold: Pence; bp: number }> = {
  PLAN1: { label: 'Plan 1', annualThreshold: 2606500, bp: 900 },
  PLAN2: { label: 'Plan 2', annualThreshold: 2847000, bp: 900 },
  PLAN4: { label: 'Plan 4 (Scotland)', annualThreshold: 3274500, bp: 900 },
  PLAN5: { label: 'Plan 5', annualThreshold: 2500000, bp: 900 }
}
export const POSTGRAD_LOAN = { label: 'Postgraduate loan', annualThreshold: 2100000, bp: 600 }

/** Tax month (1 = 6 April to 5 May) and tax year label for a pay date. */
export function taxPeriodFor(payDate: string): { taxYear: string; taxMonth: number } {
  const { year, month, day } = parseIso(payDate)
  let m = month - 4 + (day >= 6 ? 1 : 0)
  if (m <= 0) m += 12
  const start = month > 4 || (month === 4 && day >= 6) ? year : year - 1
  return { taxYear: `${start}/${String(start + 1).slice(2)}`, taxMonth: m }
}

/** First day of a tax month, e.g. 2026/27 month 1 → 2026-04-06. */
export function taxMonthStart(taxYear: string, taxMonth: number): string {
  const startYear = Number(taxYear.slice(0, 4))
  const calMonth = ((3 + taxMonth - 1) % 12) + 1
  const year = calMonth >= 4 ? startYear : startYear + 1
  return `${year}-${String(calMonth).padStart(2, '0')}-06`
}

export interface ParsedCode {
  kind: 'ALLOWANCE' | 'FLAT' | 'NT'
  region: TaxRegion
  /** Annual allowance in pence (negative for K codes). */
  allowance: Pence
  /** Flat-rate codes only. */
  flatBp: number
  cumulative: boolean
}

export function parseTaxCode(raw: string): ParsedCode {
  let code = raw.trim().toUpperCase().replace(/\s+/g, ' ')
  let cumulative = true
  const suffix = / (W1|M1|X)$/.exec(code)
  if (suffix) {
    cumulative = false
    code = code.slice(0, suffix.index)
  }
  let region: TaxRegion = 'RUK'
  if (/^S(?=\d|K|BR|D\d|NT)/.test(code)) {
    region = 'SCOTLAND'
    code = code.slice(1)
  } else if (/^C(?=\d|K|BR|D\d|NT)/.test(code)) {
    region = 'WALES'
    code = code.slice(1)
  }
  const base = { region, allowance: 0, flatBp: 0, cumulative }
  if (code === 'NT') return { ...base, kind: 'NT' }
  if (FLAT[region][code] !== undefined) return { ...base, kind: 'FLAT', flatBp: FLAT[region][code] }
  if (code === '0T') return { ...base, kind: 'ALLOWANCE' }
  let m = /^(\d{1,5})[LMNT]$/.exec(code)
  if (m) return { ...base, kind: 'ALLOWANCE', allowance: (Number(m[1]) * 10 + 9) * 100 }
  m = /^K(\d{1,5})$/.exec(code)
  if (m) return { ...base, kind: 'ALLOWANCE', allowance: -(Number(m[1]) * 10 + 9) * 100 }
  throw new BooksError(`"${raw}" is not a tax code the training payroll understands (examples: 1257L, S1257L, C1257L, BR, SD1, 0T, K100, 1257L M1)`)
}

const pct = (amount: Pence, bp: number): Pence => Math.floor((amount * bp) / 10000)

export function taxOn(taxable: Pence, months: number, region: TaxRegion = 'RUK'): Pence {
  if (taxable <= 0) return 0
  let tax = 0
  let from = 0
  for (const [width, bp] of BANDS[region]) {
    const to = width === Infinity ? Infinity : from + Math.floor((width * months) / 12)
    if (taxable > from) tax += pct(Math.min(taxable, to) - from, bp)
    if (taxable <= to) break
    from = to
  }
  return tax
}

/** Monthly student or postgraduate loan deduction: rounded down to whole pounds, as HMRC requires. */
export function loanDeduction(gross: Pence, annualThreshold: Pence, bp: number): Pence {
  const over = gross - Math.floor(annualThreshold / 12)
  if (over <= 0) return 0
  return Math.floor((over * bp) / 10000 / 100) * 100
}

/** Average weekly earnings used for SSP and SMP (training: annual salary ÷ 52). */
export const averageWeeklyEarnings = (e: Employee): Pence => Math.floor(e.annualSalary / 52)

/**
 * Statutory Sick Pay for one spell of sickness (training version): the first three qualifying days
 * are waiting days, and SSP is only due if the spell lasts at least four days in a row and average
 * weekly earnings reach the lower earnings limit. Assumes five qualifying days a week.
 */
export function sspFor(e: Employee, sickDays: number): Pence {
  if (sickDays < 4) return 0
  if (averageWeeklyEarnings(e) < PAYROLL_RATES.lowerEarningsWeekly) return 0
  const payable = sickDays - PAYROLL_RATES.sspWaitingDays
  return Math.round((PAYROLL_RATES.sspWeekly * payable) / 5)
}

/** Statutory Maternity Pay for weeks [startWeek, startWeek + weeks) of the 39: 90% of AWE for 6 weeks, then the lower of the standard rate and 90%. */
export function smpFor(e: Employee, startWeek: number, weeks: number): Pence {
  const awe = averageWeeklyEarnings(e)
  if (weeks <= 0 || awe < PAYROLL_RATES.lowerEarningsWeekly) return 0
  const ninety = pct(awe, 9000)
  let total = 0
  for (let w = Math.max(1, startWeek); w < startWeek + weeks && w <= PAYROLL_RATES.smpWeeks; w++) {
    total += w <= PAYROLL_RATES.smpHigherWeeks ? ninety : Math.min(PAYROLL_RATES.smpStandardWeekly, ninety)
  }
  return total
}

/** Per-employee changes for one pay run. */
export interface PayAdjustment {
  /** Days of unpaid absence (salary reduced by 1/260 of annual salary a day). */
  unpaidDays?: number
  /** Qualifying days off sick in this spell (SSP). */
  sickDays?: number
  /** Weeks of maternity leave paid this month and the week number of the leave they start at. */
  smpWeeks?: number
  smpStartWeek?: number
}

export function calculatePayslip(e: Employee, taxMonth: number, previous: Payslip[], adj: PayAdjustment = {}): Payslip {
  const code = parseTaxCode(e.taxCode)
  const monthly = Math.round(e.annualSalary / 12)
  const unpaid = Math.min(monthly, Math.round((e.annualSalary * (adj.unpaidDays ?? 0)) / 260))
  const basicPay = monthly - unpaid
  const ssp = sspFor(e, adj.sickDays ?? 0)
  const smp = smpFor(e, adj.smpStartWeek ?? 1, adj.smpWeeks ?? 0)
  const gross = basicPay + ssp + smp
  const months = code.cumulative ? taxMonth : 1
  const grossToDate = gross + (code.cumulative ? previous.reduce((s, p) => s + p.gross, 0) : 0)
  const taxPaid = code.cumulative ? previous.reduce((s, p) => s + p.tax, 0) : 0
  let taxToDate: Pence
  if (code.kind === 'NT') taxToDate = 0
  else if (code.kind === 'FLAT') taxToDate = pct(grossToDate, code.flatBp)
  else taxToDate = taxOn(grossToDate - Math.floor((code.allowance * months) / 12), months, code.region)
  let tax = taxToDate - taxPaid
  // K codes: tax taken in a period may not exceed half of that period's pay.
  if (code.allowance < 0) tax = Math.min(tax, Math.floor(gross / 2))

  const r = PAYROLL_RATES
  const employeeNi = pct(Math.max(0, Math.min(gross, r.niUpperEarningsMonthly) - r.niPrimaryThresholdMonthly), r.niEmployeeMain) + pct(Math.max(0, gross - r.niUpperEarningsMonthly), r.niEmployeeUpper)
  const employerNi = pct(Math.max(0, gross - r.niSecondaryThresholdMonthly), r.niEmployer)
  const qualifying = e.pensionOptIn ? Math.max(0, Math.min(gross, r.pensionUpperMonthly) - r.pensionLowerMonthly) : 0
  const employeePension = pct(qualifying, r.pensionEmployee)
  const employerPension = pct(qualifying, r.pensionEmployer)
  const plan = e.studentLoanPlan && e.studentLoanPlan !== 'NONE' ? STUDENT_LOANS[e.studentLoanPlan] : null
  const studentLoan = plan ? loanDeduction(gross, plan.annualThreshold, plan.bp) : 0
  const postgradLoan = e.postgraduateLoan ? loanDeduction(gross, POSTGRAD_LOAN.annualThreshold, POSTGRAD_LOAN.bp) : 0
  return {
    employeeId: e.id,
    name: e.name,
    taxCode: e.taxCode,
    basicPay,
    ssp,
    smp,
    smpRecovered: pct(smp, r.smpRecoveryBp),
    gross,
    tax,
    employeeNi,
    employerNi,
    employeePension,
    employerPension,
    studentLoan,
    postgradLoan,
    net: gross - tax - employeeNi - employeePension - studentLoan - postgradLoan
  }
}

/** Total deductions shown on a payslip. */
export const deductions = (s: Payslip): Pence => s.tax + s.employeeNi + s.employeePension + (s.studentLoan ?? 0) + (s.postgradLoan ?? 0)

export interface YearTotals {
  gross: Pence
  tax: Pence
  employeeNi: Pence
  employerNi: Pence
  studentLoan: Pence
  postgradLoan: Pence
  ssp: Pence
  smp: Pence
  lastTaxCode: string
  lastTaxMonth: number
  lastPayDate: string
}

/** Pay and deductions in this employment for a tax year, up to an optional tax month. */
export function yearTotals(d: BooksData, employeeId: string, taxYear: string, upToMonth = 12): YearTotals | null {
  const runs = d.payRuns.filter((r) => r.taxYear === taxYear && r.taxMonth <= upToMonth).sort((a, b) => a.taxMonth - b.taxMonth)
  const slips = runs.flatMap((r) => r.payslips.filter((p) => p.employeeId === employeeId).map((p) => ({ p, r })))
  if (!slips.length) return null
  const sum = (f: (p: Payslip) => number) => slips.reduce((s, x) => s + f(x.p), 0)
  const last = slips[slips.length - 1]
  return {
    gross: sum((p) => p.gross),
    tax: sum((p) => p.tax),
    employeeNi: sum((p) => p.employeeNi),
    employerNi: sum((p) => p.employerNi),
    studentLoan: sum((p) => p.studentLoan ?? 0),
    postgradLoan: sum((p) => p.postgradLoan ?? 0),
    ssp: sum((p) => p.ssp ?? 0),
    smp: sum((p) => p.smp ?? 0),
    lastTaxCode: last.p.taxCode,
    lastTaxMonth: last.r.taxMonth,
    lastPayDate: last.r.payDate
  }
}
