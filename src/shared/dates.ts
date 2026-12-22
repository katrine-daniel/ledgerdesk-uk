/** Date helpers working on ISO "YYYY-MM-DD" strings (no time zones involved). */
export type IsoDate = string

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function isValidIsoDate(value: string): boolean {
  const m = ISO_RE.exec(value)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo)
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function toIso(year: number, month: number, day: number): IsoDate {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function parseIso(value: IsoDate): { year: number; month: number; day: number } {
  if (!isValidIsoDate(value)) throw new Error(`Invalid date "${value}" (expected YYYY-MM-DD)`)
  const [year, month, day] = value.split('-').map(Number)
  return { year, month, day }
}

export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export function formatUkDate(value: IsoDate): string {
  const { year, month, day } = parseIso(value)
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`
}

export interface PeriodPlan {
  periodNumber: number
  name: string
  startDate: IsoDate
  endDate: IsoDate
}

export interface FinancialYearPlan {
  label: string
  startDate: IsoDate
  endDate: IsoDate
  periods: PeriodPlan[]
}

/**
 * Work out the financial year containing `date` for a company whose year starts
 * on the 1st of `startMonth`, and its 12 monthly accounting periods.
 */
export function financialYearFor(date: IsoDate, startMonth: number): FinancialYearPlan {
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) throw new Error('Financial year start month must be 1-12')
  const { year, month } = parseIso(date)
  const startYear = month >= startMonth ? year : year - 1
  const periods: PeriodPlan[] = []
  for (let i = 0; i < 12; i++) {
    const { year: y, month: m } = addMonths(startYear, startMonth, i)
    periods.push({
      periodNumber: i + 1,
      name: `${MONTHS[m - 1]} ${y}`,
      startDate: toIso(y, m, 1),
      endDate: toIso(y, m, daysInMonth(y, m))
    })
  }
  const first = periods[0]
  const last = periods[11]
  const endYear = parseIso(last.endDate).year
  return {
    label: startYear === endYear ? `FY ${startYear}` : `FY ${startYear}/${String(endYear).slice(-2)}`,
    startDate: first.startDate,
    endDate: last.endDate,
    periods
  }
}

export function todayIso(now: Date = new Date()): IsoDate {
  return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate())
}
