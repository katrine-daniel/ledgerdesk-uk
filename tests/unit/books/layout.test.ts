import { describe, expect, it } from 'vitest'
import { defaultInvoiceLayout, normaliseBooks } from '../../../src/renderer/src/books/defaults'
import { cleanLayout, saveInvoiceLayout } from '../../../src/renderer/src/books/layout'
import { books, freshCtx, state } from './harness'

describe('invoice layout', () => {
  it('formats and validates bank details, colour and logo', () => {
    const base = defaultInvoiceLayout()
    expect(cleanLayout({ ...base, sortCode: '000000', accountNumber: '0000 0000' })).toMatchObject({ sortCode: '00-00-00', accountNumber: '00000000' })
    expect(() => cleanLayout({ ...base, sortCode: '12345' })).toThrow(/Sort code/)
    expect(() => cleanLayout({ ...base, accountNumber: '1234567' })).toThrow(/eight digits/)
    expect(() => cleanLayout({ ...base, accentColour: 'red' })).toThrow(/colour/)
    expect(() => cleanLayout({ ...base, logoDataUrl: 'data:text/html;base64,AAAA' })).toThrow(/PNG, JPEG or SVG/)
  })

  it('saves for administrators, is audited, and older books get the defaults', async () => {
    const ctx = freshCtx()
    await saveInvoiceLayout(ctx, { ...defaultInvoiceLayout(), footerText: '  Thank you for your business  ' })
    expect(books(ctx).invoiceLayout.footerText).toBe('Thank you for your business')
    expect(state.audit.at(-1)).toMatch(/invoice layout/)
    await expect(saveInvoiceLayout({ ...ctx, user: { ...ctx.user, role: 'BOOKKEEPER' } }, defaultInvoiceLayout())).rejects.toThrow(/Administrator or Accountant/)
    const old = normaliseBooks({ txns: [] } as never)
    expect(old.invoiceLayout.showRemittance).toBe(true)
  })
})
