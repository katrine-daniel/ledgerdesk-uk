import { describe, expect, it } from 'vitest'
import { financialYearFor, formatUkDate, isValidIsoDate } from '../../src/shared/dates'

describe('dates and financial years', () => {
  it('validates ISO dates including leap years', () => {
    expect(isValidIsoDate('2028-02-29')).toBe(true)
    expect(isValidIsoDate('2027-02-29')).toBe(false)
    expect(isValidIsoDate('2026-13-01')).toBe(false)
  })
  it('builds an April-March financial year with 12 monthly periods', () => {
    const fy = financialYearFor('2026-12-22', 4)
    expect(fy.label).toBe('FY 2026/27')
    expect(fy.startDate).toBe('2026-04-01')
    expect(fy.endDate).toBe('2027-03-31')
    expect(fy.periods).toHaveLength(12)
    expect(fy.periods[0]).toMatchObject({ periodNumber: 1, name: 'Apr 2026', startDate: '2026-04-01', endDate: '2026-04-30' })
    expect(fy.periods[10]).toMatchObject({ name: 'Feb 2027', endDate: '2027-02-28' })
  })
  it('handles dates before the year-start month and calendar years', () => {
    expect(financialYearFor('2027-02-10', 4).startDate).toBe('2026-04-01')
    const cal = financialYearFor('2026-06-30', 1)
    expect(cal.label).toBe('FY 2026')
    expect(cal.endDate).toBe('2026-12-31')
  })
  it('formats UK dates', () => {
    expect(formatUkDate('2026-04-01')).toBe('01/04/2026')
  })
})
