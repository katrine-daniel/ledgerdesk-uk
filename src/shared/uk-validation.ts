/** UK-specific format checks used by both the renderer (live hints) and the main process (authoritative). */

// Simplified official pattern covering all current UK postcode formats, incl. GIR 0AA.
const POSTCODE_RE = /^(GIR ?0AA|[A-PR-UWYZ]([0-9]{1,2}|[A-HK-Y][0-9]{1,2}|[0-9][A-HJKPS-UW]|[A-HK-Y][0-9][ABEHMNPRV-Y]) ?[0-9][ABD-HJLNP-UW-Z]{2})$/i

export function isUkPostcode(value: string): boolean {
  return POSTCODE_RE.test(value.trim())
}

export function normalisePostcode(value: string): string {
  const compact = value.replace(/\s+/g, '').toUpperCase()
  return compact.length > 3 ? `${compact.slice(0, -3)} ${compact.slice(-3)}` : compact
}

/** Companies House number: 8 digits, or 2 letters (e.g. SC, NI, OC) + 6 digits. */
export function isCompanyNumber(value: string): boolean {
  return /^([0-9]{8}|[A-Z]{2}[0-9]{6})$/i.test(value.trim())
}

/**
 * UK VAT registration number: "GB" optional + 9 digits (or 12 for branch traders).
 * Applies the HMRC modulus 97 / 9755 check to the 9-digit form.
 */
export function isUkVatNumber(value: string): boolean {
  const v = value.replace(/\s+/g, '').toUpperCase().replace(/^GB/, '')
  if (!/^(\d{9}|\d{12})$/.test(v)) return false
  const digits = v.slice(0, 9).split('').map(Number)
  const weighted = digits.slice(0, 7).reduce((sum, d, i) => sum + d * (8 - i), 0)
  const check = digits[7] * 10 + digits[8]
  const mod97 = (weighted + check) % 97
  const mod9755 = (weighted + 55 + check) % 97
  return mod97 === 0 || mod9755 === 0
}

export function normaliseVatNumber(value: string): string {
  const v = value.replace(/\s+/g, '').toUpperCase().replace(/^GB/, '')
  return `GB${v.slice(0, 3)} ${v.slice(3, 7)} ${v.slice(7, 9)}${v.length > 9 ? ' ' + v.slice(9) : ''}`
}
