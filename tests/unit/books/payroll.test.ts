import { describe, expect, it } from 'vitest'
import { runPayroll, saveEmployee } from '../../../src/renderer/src/books/engine'
import { calculatePayslip, loanDeduction, parseTaxCode, smpFor, sspFor, taxMonthStart, yearTotals } from '../../../src/renderer/src/books/payroll'
import type { Employee, Payslip } from '../../../src/renderer/src/books/types'
import { assertAllBalanced, balance, books, freshCtx } from './harness'

const emp = (over: Partial<Employee> = {}): Employee => ({ id: 'e1', code: 'E1', name: 'Test', niNumber: '', taxCode: '1257L', annualSalary: 3000000, pensionOptIn: false, startDate: '2026-04-01', active: true, ...over })

function fullYear(e: Employee): number {
  const prev: Payslip[] = []
  for (let m = 1; m <= 12; m++) prev.push(calculatePayslip(e, m, prev))
  return prev.reduce((s, p) => s + p.tax, 0)
}

describe('payroll tax codes', () => {
  it('reads Scottish (S) and Welsh (C) prefixes and flat-rate codes', () => {
    expect(parseTaxCode('S1257L')).toMatchObject({ region: 'SCOTLAND', kind: 'ALLOWANCE', allowance: 1257900 })
    expect(parseTaxCode('C1257L M1')).toMatchObject({ region: 'WALES', cumulative: false })
    expect(parseTaxCode('SBR').flatBp).toBe(2000)
    expect(parseTaxCode('SD0').flatBp).toBe(2100)
    expect(parseTaxCode('SD1').flatBp).toBe(4200)
    expect(parseTaxCode('SD2').flatBp).toBe(4500)
    expect(parseTaxCode('SD3').flatBp).toBe(4800)
    expect(parseTaxCode('CD0').flatBp).toBe(4000)
    expect(parseTaxCode('D1').flatBp).toBe(4500)
    expect(parseTaxCode('SK100')).toMatchObject({ region: 'SCOTLAND', allowance: -100900 })
    expect(() => parseTaxCode('CD3')).toThrow(/not a tax code/)
  })

  it('month 1 tax on £30,000 for England, Scotland and Wales', () => {
    expect(calculatePayslip(emp(), 1, []).tax).toBe(29035)
    expect(calculatePayslip(emp({ taxCode: 'S1257L' }), 1, []).tax).toBe(29007)
    expect(calculatePayslip(emp({ taxCode: 'C1257L' }), 1, []).tax).toBe(29035)
  })

  it('a full year on £60,000 matches the annual band calculation', () => {
    // rUK: 20% of 37,700 + 40% of 9,721 = 11,428.40. Scotland: 537.13 + 2,418.80 + 3,395.91 + 42% of 16,329 = 13,210.02
    expect(Math.abs(fullYear(emp({ annualSalary: 6000000 })) - 1142840)).toBeLessThan(100)
    expect(Math.abs(fullYear(emp({ annualSalary: 6000000, taxCode: 'S1257L' })) - 1321002)).toBeLessThan(100)
  })
})

describe('student loans', () => {
  it('deducts 9% (6% postgraduate) above the monthly threshold, rounded down to whole pounds', () => {
    const slip = (plan: Employee['studentLoanPlan'], pg = false) => calculatePayslip(emp({ annualSalary: 3600000, studentLoanPlan: plan, postgraduateLoan: pg }), 1, [])
    expect(slip('PLAN1').studentLoan).toBe(7400)
    expect(slip('PLAN2').studentLoan).toBe(5600)
    expect(slip('PLAN4').studentLoan).toBe(2400)
    expect(slip('PLAN5').studentLoan).toBe(8200)
    const both = slip('PLAN2', true)
    expect(both.postgradLoan).toBe(7500)
    expect(both.net).toBe(both.gross - both.tax - both.employeeNi - both.employeePension - 5600 - 7500)
    expect(loanDeduction(200000, 2847000, 900)).toBe(0)
  })
})

describe('statutory pay', () => {
  it('SSP: three waiting days, at least four days of sickness, lower earnings limit', () => {
    const e = emp({ annualSalary: 2600000 })
    expect(sspFor(e, 3)).toBe(0)
    expect(sspFor(e, 8)).toBe(11875)
    expect(sspFor(emp({ annualSalary: 600000 }), 8)).toBe(0)
  })
  it('SMP: 90% for six weeks then the standard rate', () => {
    const e = emp({ annualSalary: 2600000 }) // AWE £500
    expect(smpFor(e, 1, 4)).toBe(180000)
    expect(smpFor(e, 6, 4)).toBe(45000 + 3 * 18718)
    expect(smpFor(e, 38, 4)).toBe(2 * 18718)
    expect(smpFor(emp({ annualSalary: 600000 }), 1, 4)).toBe(0)
  })
})

describe('pay runs', () => {
  it('posts loans, statutory pay and SMP recovery in a balanced journal and skips leavers', async () => {
    const ctx = freshCtx()
    await saveEmployee(ctx, emp({ id: '', code: 'MUM', name: 'On Leave', annualSalary: 2600000, studentLoanPlan: 'PLAN2' }))
    await saveEmployee(ctx, emp({ id: '', code: 'GONE', name: 'Leaver', leaveDate: '2026-05-31' }))
    const [mum, gone] = books(ctx).employees
    const run1 = await runPayroll(ctx, '2026-04-30', { [mum.id]: { unpaidDays: 20, smpWeeks: 4, smpStartWeek: 1 } })
    const s = run1.payslips.find((p) => p.employeeId === mum.id)!
    expect(s.smp).toBe(180000)
    expect(s.smpRecovered).toBe(165600)
    expect(s.basicPay).toBe(216667 - 200000)
    expect(run1.payslips).toHaveLength(2)
    const run3 = await runPayroll(ctx, '2026-06-30')
    expect(run3.payslips.map((p) => p.employeeId)).toEqual([mum.id])
    expect(taxMonthStart('2026/27', 3)).toBe('2026-06-06')
    const d = books(ctx)
    assertAllBalanced(d)
    const t = yearTotals(d, gone.id, '2026/27')!
    expect(t.lastTaxMonth).toBe(1)
    expect(t.gross).toBe(250000)
    const totalsMum = yearTotals(d, mum.id, '2026/27')!
    expect(totalsMum.smp).toBe(180000)
    // 2200 holds tax + NI + loans less SMP recovered
    const due = d.payRuns.flatMap((r) => r.payslips).reduce((x, p) => x + p.tax + p.employeeNi + p.employerNi + (p.studentLoan ?? 0) + (p.postgradLoan ?? 0) - (p.smpRecovered ?? 0), 0)
    expect(balance(d, '2200')).toBe(-due)
  })
})
