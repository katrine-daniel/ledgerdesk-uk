/**
 * Money helpers. All monetary amounts in LedgerDesk are integer pence.
 * Never store or calculate money as floating-point pounds.
 */
export type Pence = number

export function assertPence(value: number): asserts value is Pence {
  if (!Number.isSafeInteger(value)) throw new Error(`Monetary amount must be a whole number of pence, got ${value}`)
}

/** Parse user input such as "1,234.56", "£1234.5" or "-12" into integer pence without float maths. */
export function parsePounds(input: string): Pence {
  const cleaned = input.trim().replace(/[£,\s]/g, '')
  const match = /^(-)?(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned)
  if (!match) throw new Error(`"${input}" is not a valid amount (use up to 2 decimal places)`)
  const [, sign, whole, frac = ''] = match
  const pence = Number(whole) * 100 + Number(frac.padEnd(2, '0'))
  assertPence(pence)
  return sign ? -pence : pence
}

/** Format pence as GBP, e.g. 120000 -> "£1,200.00". */
export function formatPence(pence: Pence, opts: { symbol?: boolean } = {}): string {
  assertPence(pence)
  const negative = pence < 0
  const abs = Math.abs(pence)
  const pounds = Math.floor(abs / 100).toLocaleString('en-GB')
  const p = String(abs % 100).padStart(2, '0')
  return `${negative ? '-' : ''}${opts.symbol === false ? '' : '£'}${pounds}.${p}`
}

/** Sum a list of pence values safely. */
export function sumPence(values: Pence[]): Pence {
  return values.reduce((total, v) => {
    assertPence(v)
    const next = total + v
    assertPence(next)
    return next
  }, 0)
}

/**
 * Multiply pence by a rate expressed in basis points (1% = 100bp) using
 * round-half-up (away from zero), e.g. VAT 20% of £1,000 -> 2000bp of 100000p = 20000p.
 */
export function applyBasisPoints(pence: Pence, basisPoints: number): Pence {
  assertPence(pence)
  if (!Number.isInteger(basisPoints)) throw new Error('Rate must be whole basis points')
  const product = BigInt(pence) * BigInt(basisPoints)
  const divisor = 10000n
  const sign = product < 0n ? -1n : 1n
  const abs = product * sign
  const rounded = (abs + divisor / 2n) / divisor
  return Number(rounded * sign)
}
