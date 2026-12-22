/**
 * Training payroll calculator (England and Northern Ireland rates, 2025/26 thresholds, which are
 * frozen for 2026/27). Simplified for learning: monthly pay, cumulative PAYE, Class 1 NI category A,
 * auto-enrolment pension on qualifying earnings (relief at source). It is not a certified payroll service.
 */
import { parseIso } from '@shared/dates'
import type { Pence } from '@shared/money'
import type { Employee, Payslip } from './types'
import { BooksError } from './store'

export const PAYROLL_RATES = {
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
  pensionEmployer: 300
} as const

/** Tax month (1 = 6 April to 5 May) and tax year label for a pay date. */
export function taxPeriodFor(payDate: string): { taxYear: string; taxMonth: number } {
  const { year, month, day } = parseIso(payDate)
  let m = month - 4 + (day >= 6 ? 1 : 0)
  if (m <= 0) m += 12
  const start = month > 4 || (month === 4 && day >= 6) ? year : year - 1
  return { taxYear: `${start}/${String(start + 1).slice(2)}`, taxMonth: m }
}

interface ParsedCode {
  kind: 'ALLOWANCE' | 'BR' | 'D0' | 'D1' | 'NT'
  /** Annual allowance in pence (negative for K codes). */
  allowance: Pence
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
  if (code.startsWith('S')) throw new BooksError('Scottish tax codes are not supported by the training payroll')
  if (code.startsWith('C')) code = code.slice(1)
  if (code === 'BR' || code === 'D0' || code === 'D1' || code === 'NT') return { kind: code, allowance: 0, cumulative }
  if (code === '0T') return { kind: 'ALLOWANCE', allowance: 0, cumulative }
  let m = /^(\d{1,5})[LMNT]$/.exec(code)
  if (m) return { kind: 'ALLOWANCE', allowance: (Number(m[1]) * 10 + 9) * 100, cumulative }
  m = /^K(\d{1,5})$/.exec(code)
  if (m) return { kind: 'ALLOWANCE', allowance: -(Number(m[1]) * 10 + 9) * 100, cumulative }
  throw new BooksError(`"${raw}" is not a tax code the training payroll understands (examples: 1257L, BR, 0T, K100, 1257L M1)`)
}

const pct = (amount: Pence, bp: number): Pence => Math.floor((amount * bp) / 10000)

function taxOn(taxable: Pence, months: number): Pence {
  if (taxable <= 0) return 0
  const basic = Math.floor((PAYROLL_RATES.basicBand * months) / 12)
  const higher = Math.floor(((PAYROLL_RATES.higherLimit - 1257000) * months) / 12)
  let tax = pct(Math.min(taxable, basic), 2000)
  if (taxable > basic) tax += pct(Math.min(taxable, higher) - basic, 4000)
  if (taxable > higher) tax += pct(taxable - higher, 4500)
  return tax
}

export function calculatePayslip(e: Employee, taxMonth: number, previous: Payslip[]): Payslip {
  const code = parseTaxCode(e.taxCode)
  const gross = Math.round(e.annualSalary / 12)
  const months = code.cumulative ? taxMonth : 1
  const grossToDate = gross + (code.cumulative ? previous.reduce((s, p) => s + p.gross, 0) : 0)
  const taxPaid = code.cumulative ? previous.reduce((s, p) => s + p.tax, 0) : 0
  let taxToDate: Pence
  switch (code.kind) {
    case 'NT':
      taxToDate = 0
      break
    case 'BR':
      taxToDate = pct(grossToDate, 2000)
      break
    case 'D0':
      taxToDate = pct(grossToDate, 4000)
      break
    case 'D1':
      taxToDate = pct(grossToDate, 4500)
      break
    default: {
      const allowanceToDate = Math.floor((code.allowance * months) / 12)
      taxToDate = taxOn(grossToDate - allowanceToDate, months)
    }
  }
  let tax = taxToDate - taxPaid
  // K codes: tax taken in a period may not exceed half of that period's pay.
  if (code.allowance < 0) tax = Math.min(tax, Math.floor(gross / 2))

  const r = PAYROLL_RATES
  const employeeNi = pct(Math.max(0, Math.min(gross, r.niUpperEarningsMonthly) - r.niPrimaryThresholdMonthly), r.niEmployeeMain) + pct(Math.max(0, gross - r.niUpperEarningsMonthly), r.niEmployeeUpper)
  const employerNi = pct(Math.max(0, gross - r.niSecondaryThresholdMonthly), r.niEmployer)
  const qualifying = e.pensionOptIn ? Math.max(0, Math.min(gross, r.pensionUpperMonthly) - r.pensionLowerMonthly) : 0
  const employeePension = pct(qualifying, r.pensionEmployee)
  const employerPension = pct(qualifying, r.pensionEmployer)
  return {
    employeeId: e.id,
    name: e.name,
    taxCode: e.taxCode,
    gross,
    tax,
    employeeNi,
    employerNi,
    employeePension,
    employerPension,
    net: gross - tax - employeeNi - employeePension
  }
}
