/** Invoice layout settings: logo, colour, bank details for payment and footer text. */
import { audit, can, type BooksCtx } from './engine'
import { BooksError, changeBooks } from './store'
import type { InvoiceLayout } from './types'

export const MAX_LOGO_BYTES = 150_000

/** Check and tidy layout settings; throws a BooksError for anything invalid. */
export function cleanLayout(l: InvoiceLayout): InvoiceLayout {
  const out: InvoiceLayout = {
    ...l,
    bankName: l.bankName.trim(),
    accountName: l.accountName.trim(),
    sortCode: l.sortCode.replace(/\s/g, ''),
    accountNumber: l.accountNumber.replace(/\s/g, ''),
    paymentNote: l.paymentNote.trim(),
    footerText: l.footerText.trim()
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(out.accentColour)) throw new BooksError('Choose a colour such as #1e3a5f')
  if (out.logoDataUrl) {
    if (!/^data:image\/(png|jpeg|svg\+xml);base64,/.test(out.logoDataUrl)) throw new BooksError('The logo must be a PNG, JPEG or SVG image')
    if (out.logoDataUrl.length > MAX_LOGO_BYTES * 1.37) throw new BooksError('The logo is too large: use an image under 150 KB')
  }
  if (out.sortCode) {
    const m = /^(\d{2})-?(\d{2})-?(\d{2})$/.exec(out.sortCode)
    if (!m) throw new BooksError('Sort code must be six digits, for example 12-34-56')
    out.sortCode = `${m[1]}-${m[2]}-${m[3]}`
  }
  if (out.accountNumber && !/^\d{8}$/.test(out.accountNumber)) throw new BooksError('Account number must be eight digits')
  if (out.footerText.length > 400) throw new BooksError('Keep the footer under 400 characters')
  if (out.paymentNote.length > 200) throw new BooksError('Keep the payment note under 200 characters')
  return out
}

export async function saveInvoiceLayout(ctx: BooksCtx, layout: InvoiceLayout): Promise<InvoiceLayout> {
  can(ctx, 'manage')
  const clean = cleanLayout(layout)
  changeBooks(ctx.company.id, (d) => {
    d.invoiceLayout = clean
  })
  await audit(ctx, 'UPDATE', 'Invoice layout', `Updated the invoice layout${clean.logoDataUrl ? ' (with logo)' : ''}${clean.accountNumber ? ', bank details shown for payment' : ''}`)
  return clean
}
