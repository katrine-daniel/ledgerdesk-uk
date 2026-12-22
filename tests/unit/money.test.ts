import { describe, expect, it } from 'vitest'
import { applyBasisPoints, formatPence, parsePounds, sumPence } from '../../src/shared/money'

describe('money (integer pence)', () => {
  it('parses pounds into pence without floating-point error', () => {
    expect(parsePounds('1,200.00')).toBe(120000)
    expect(parsePounds('£0.10')).toBe(10)
    expect(parsePounds('19.9')).toBe(1990)
    expect(parsePounds('-12')).toBe(-1200)
    expect(parsePounds('0.29')).toBe(29) // 0.29 * 100 = 28.999999999999996 in float maths
  })
  it('rejects invalid or over-precise amounts', () => {
    expect(() => parsePounds('12.345')).toThrow()
    expect(() => parsePounds('abc')).toThrow()
  })
  it('formats GBP', () => {
    expect(formatPence(120000)).toBe('£1,200.00')
    expect(formatPence(-505)).toBe('-£5.05')
    expect(formatPence(7, { symbol: false })).toBe('0.07')
  })
  it('sums and refuses non-integers', () => {
    expect(sumPence([100000, 20000])).toBe(120000)
    expect(() => sumPence([1.5])).toThrow()
  })
  it('applies basis-point rates with half-up rounding', () => {
    expect(applyBasisPoints(100000, 2000)).toBe(20000) // 20% VAT on £1,000
    expect(applyBasisPoints(999, 2000)).toBe(200) // 199.8 -> 200
    expect(applyBasisPoints(1, 500)).toBe(0) // 0.05 -> 0
    expect(applyBasisPoints(10, 500)).toBe(1) // 0.5 -> 1
    expect(applyBasisPoints(-10, 500)).toBe(-1)
  })
})
