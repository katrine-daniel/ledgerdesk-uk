/**
 * VAT scheme extras: scheme options (flat rate limited cost trader) and VAT bad debt relief.
 * The scheme itself (standard, cash accounting, flat rate) is chosen in Company Details.
 */
import { BooksError, changeBooks } from './store'
import { assertOpen, audit, can, createItemInside, itemOutstanding, mulDiv, type BooksCtx } from './engine'
import type { BooksData, Item, VatSettings } from './types'

export const BAD_DEBT_ACCOUNT = '6950'

export async function saveVatSettings(ctx: BooksCtx, settings: VatSettings): Promise<void> {
  can(ctx, 'manage')
  changeBooks(ctx.company.id, (d) => {
    d.vatSettings = { ...d.vatSettings, ...settings }
  })
  const label = settings.limitedCostTrader === 'AUTO' ? 'work out each return' : settings.limitedCostTrader === 'YES' ? 'always apply 16.5%' : 'never apply'
  await audit(ctx, 'UPDATE', 'VAT settings', `Flat rate limited cost trader rule set to: ${label}`)
}

/** Same day n months later, clamped to the month end. */
export function addMonthsIso(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const total = y * 12 + (m - 1) + months
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

export interface BadDebtCandidate {
  item: Item
  outstanding: number
  /** VAT share of the unpaid amount: what can be reclaimed. */
  vat: number
  /** First date relief can be claimed: six months after the later of the invoice date and due date. */
  eligibleFrom: string
  eligible: boolean
}

/** Overdue unpaid sales invoices that carry VAT, and when bad debt relief can be claimed on each. */
export function badDebtCandidates(d: BooksData, asAt: string): BadDebtCandidate[] {
  return d.items
    .filter((i) => i.kind === 'SI' && !i.voided && !i.opening && i.vat > 0 && i.date <= asAt && i.dueDate < asAt)
    .map((item) => {
      const outstanding = itemOutstanding(d, item)
      const eligibleFrom = addMonthsIso(item.dueDate > item.date ? item.dueDate : item.date, 6)
      return { item, outstanding, vat: mulDiv(item.vat, outstanding, item.gross), eligibleFrom, eligible: eligibleFrom <= asAt }
    })
    .filter((c) => c.outstanding > 0)
    .sort((a, b) => a.eligibleFrom.localeCompare(b.eligibleFrom))
}

/**
 * Write off an unpaid invoice and claim back the VAT already paid to HMRC on it.
 * Posts Dr 6950 Bad debts (net), Dr 2110 input VAT (VAT, box 4), Cr 1050 Debtors (unpaid amount),
 * as a sales credit allocated to the invoice.
 */
export async function claimBadDebtRelief(ctx: BooksCtx, itemId: string, date: string): Promise<Item> {
  can(ctx, 'write')
  if (!ctx.company.vatRegistered) throw new BooksError('Bad debt relief is only for VAT registered businesses')
  if (ctx.company.vatScheme === 'CASH') throw new BooksError('Under cash accounting no VAT was paid on an unpaid invoice, so there is no bad debt relief to claim. Write the debt off with a credit note instead.')
  if (ctx.company.vatScheme === 'FLAT_RATE') throw new BooksError('Bad debt relief under the Flat Rate Scheme is not covered by this training app')
  await assertOpen(ctx, date)
  const credit = changeBooks(ctx.company.id, (d) => {
    const c = badDebtCandidates(d, date).find((x) => x.item.id === itemId)
    if (!c) throw new BooksError('This invoice is not an unpaid, overdue VAT invoice')
    if (!c.eligible) throw new BooksError(`Bad debt relief can only be claimed once the invoice is six months overdue: from ${c.eligibleFrom}`)
    const net = c.outstanding - c.vat
    const code = c.item.lines.find((l) => l.vat > 0)?.vatCode ?? 'S'
    return createItemInside(d, ctx, {
      kind: 'SC',
      contactId: c.item.contactId,
      date,
      reference: `BDR ${c.item.number}`,
      description: `VAT bad debt relief – ${c.item.number} written off`,
      badDebtRelief: true,
      lines: [{ description: `Bad debt written off: ${c.item.number}`, quantity: 100, unitPrice: net, accountCode: BAD_DEBT_ACCOUNT, vatCode: code, vatOverride: c.vat }],
      allocate: [{ itemId: c.item.id, amount: c.outstanding }]
    })
  })
  await audit(ctx, 'POST', 'VAT bad debt relief', `Claimed VAT bad debt relief of ${(credit.vat / 100).toFixed(2)} and wrote off ${(credit.gross / 100).toFixed(2)} (${credit.number})`, credit.id)
  return credit
}
