import { describe, expect, it } from 'vitest'
import { isCompanyNumber, isUkPostcode, isUkVatNumber, normalisePostcode, normaliseVatNumber } from '../../src/shared/uk-validation'

describe('UK validation', () => {
  it('accepts valid postcodes and rejects invalid ones', () => {
    for (const p of ['M1 1AE', 'LE4 9XZ', 'SW1A 1AA', 'ec1a1bb', 'GIR 0AA']) expect(isUkPostcode(p)).toBe(true)
    for (const p of ['12345', 'QQ1 1AA', 'M1 1CI']) expect(isUkPostcode(p)).toBe(false)
    expect(normalisePostcode('ec1a1bb')).toBe('EC1A 1BB')
  })
  it('checks company numbers', () => {
    expect(isCompanyNumber('09876543')).toBe(true)
    expect(isCompanyNumber('SC123456')).toBe(true)
    expect(isCompanyNumber('1234')).toBe(false)
  })
  it('checks VAT numbers with the HMRC checksum', () => {
    expect(isUkVatNumber('GB555987621')).toBe(true)
    expect(isUkVatNumber('555 9876 21')).toBe(true)
    expect(isUkVatNumber('GB555987622')).toBe(false)
    expect(isUkVatNumber('GB12345')).toBe(false)
    expect(normaliseVatNumber('555987621')).toBe('GB555 9876 21')
  })
})
