/**
 * Foreign currency invoices, bills, receipts and payments. The ledger is always kept in sterling:
 * a foreign invoice is converted at its own exchange rate, and when it is paid at a different rate
 * the difference is a realised exchange gain or loss, posted to the exchange rate account in the
 * same balanced transaction as the receipt or payment.
 */
import { applyBasisPoints, sumPence } from '@shared/money'
import { SYSTEM } from './defaults'
import { assertOpen, audit, buildLines, can, createItemInside, itemOutstanding, mulDiv, sysCode, type BooksCtx, type ItemInput } from './engine'
import { BooksError, changeBooks } from './store'
import type { BooksData, Contact, Currency, Item, ItemKind } from './types'

export const RATE_SCALE = 10000

/** Parse "1.1500" into 11500; throws for anything that is not a positive rate with up to 4 decimals. */
export function parseRate(text: string): number {
  const m = /^(\d{1,6})(?:\.(\d{1,4}))?$/.exec(text.trim())
  if (!m) throw new BooksError('Enter the exchange rate as units per £1 with up to 4 decimal places, for example 1.1500')
  const rate = Number(m[1]) * RATE_SCALE + Number((m[2] ?? '').padEnd(4, '0'))
  if (rate <= 0) throw new BooksError('The exchange rate must be more than zero')
  return rate
}

export const formatRate = (rate: number) => `${Math.floor(rate / RATE_SCALE)}.${String(rate % RATE_SCALE).padStart(4, '0')}`

/** Convert an amount in the currency's minor units to pence at `rate` (units per £1 × 10,000), rounding half up. */
export const toGbp = (foreign: number, rate: number): number => mulDiv(foreign, RATE_SCALE, rate)

/** Format an amount in a currency's minor units, e.g. "EUR 1,234.56". */
export function fmtForeign(code: string, minor: number): string {
  const neg = minor < 0
  const abs = Math.abs(minor)
  return `${neg ? '-' : ''}${code} ${Math.floor(abs / 100).toLocaleString('en-GB')}.${String(abs % 100).padStart(2, '0')}`
}

export function contactCurrency(c?: Contact): string {
  return c?.currency && c.currency !== 'GBP' ? c.currency : 'GBP'
}

export function requireCurrency(d: BooksData, code: string): Currency {
  const c = d.currencies.find((x) => x.code === code)
  if (!c) throw new BooksError(`Currency ${code} is not set up. Add it in Currencies.`)
  if (!c.active) throw new BooksError(`Currency ${code} is inactive`)
  return c
}

export async function saveCurrency(ctx: BooksCtx, input: { code: string; name: string; rate: number; active: boolean }, today: string): Promise<void> {
  can(ctx, 'manage')
  const code = input.code.trim().toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) throw new BooksError('Use the three-letter ISO code, for example EUR')
  if (code === 'GBP') throw new BooksError('Sterling is the base currency and needs no exchange rate')
  if (!input.name.trim()) throw new BooksError('Enter the currency name')
  if (!Number.isInteger(input.rate) || input.rate <= 0) throw new BooksError('The exchange rate must be more than zero')
  const isNew = changeBooks(ctx.company.id, (d) => {
    const existing = d.currencies.find((c) => c.code === code)
    if (!input.active && d.contacts.some((c) => c.currency === code && c.active)) throw new BooksError(`${code} is used by active customers or suppliers`)
    if (existing) Object.assign(existing, { name: input.name.trim(), rate: input.rate, active: input.active, updated: today })
    else d.currencies.push({ code, name: input.name.trim(), rate: input.rate, active: input.active, updated: today })
    return !existing
  })
  await audit(ctx, isNew ? 'CREATE' : 'UPDATE', 'Currency', `${isNew ? 'Added' : 'Updated'} currency ${code} at ${formatRate(input.rate)} per £1`)
}

const FOREIGN_KINDS: ItemKind[] = ['SI', 'SC', 'PI', 'PC']

/**
 * Post an invoice, credit note or bill whose line prices are in the contact's currency. The lines
 * are converted to sterling at `rate`; the foreign amounts are kept on the item for printing.
 */
export async function createForeignItem(ctx: BooksCtx, input: ItemInput & { rate: number }): Promise<Item> {
  can(ctx, 'write')
  if (!FOREIGN_KINDS.includes(input.kind)) throw new BooksError('Only invoices, credit notes and bills can be entered in a foreign currency')
  if (input.opening || input.badDebtRelief) throw new BooksError('Opening balances and bad debt relief are entered in sterling')
  if (!Number.isInteger(input.rate) || input.rate <= 0) throw new BooksError('Enter the exchange rate')
  await assertOpen(ctx, input.date)
  const item = changeBooks(ctx.company.id, (d) => {
    const contact = d.contacts.find((c) => c.id === input.contactId)
    const code = contactCurrency(contact)
    if (code === 'GBP') throw new BooksError('This account trades in sterling')
    requireCurrency(d, code)
    // Foreign values exactly as entered (VAT worked out on the foreign net for display only).
    const foreign = buildLines(d, ctx, input.date, input.lines ?? [])
    const sterling = (input.lines ?? []).filter((l) => l.description.trim() || l.unitPrice).map((l) => ({ ...l, unitPrice: toGbp(l.unitPrice, input.rate), vatOverride: undefined }))
    const created = createItemInside(d, ctx, { ...input, lines: sterling })
    const fNet = sumPence(foreign.map((l) => l.net))
    const fVat = sumPence(foreign.map((l) => l.vat))
    created.fx = { currency: code, rate: input.rate, net: fNet, vat: fVat, gross: fNet + fVat, lines: foreign.map((l) => ({ unitPrice: l.unitPrice, net: l.net, vat: l.vat })) }
    return created
  })
  await audit(ctx, 'POST', 'Foreign currency item', `Posted ${item.number} for ${fmtForeign(item.fx!.currency, item.fx!.gross)} at ${formatRate(item.fx!.rate)} = £${(item.gross / 100).toFixed(2)}`, item.id)
  return item
}

/** How much of a foreign invoice or bill is still unpaid, in its own currency. */
export function foreignOutstanding(d: BooksData, item: Item): number {
  if (!item.fx || item.voided) return 0
  if (itemOutstanding(d, item) === 0) return 0
  const settled = d.items.filter((i) => i.fx?.appliesTo === item.id && !i.voided).reduce((s, i) => s + (i.fx?.gross ?? 0), 0)
  return Math.max(0, item.fx.gross - settled)
}

/** Foreign invoices (SI) and bills (PI) with something still to pay. */
export function openForeignItems(d: BooksData): Item[] {
  return d.items.filter((i) => (i.kind === 'SI' || i.kind === 'PI') && i.fx && foreignOutstanding(d, i) > 0).sort((a, b) => a.date.localeCompare(b.date))
}

export interface SettlePreview {
  /** Sterling value of the part of the invoice being settled, at the invoice rate. */
  bookValue: number
  /** Sterling actually received or paid, at today's rate. */
  sterling: number
  /** Positive = gain, negative = loss. */
  gainLoss: number
}

export function previewSettlement(d: BooksData, item: Item, foreignAmount: number, rate: number): SettlePreview {
  if (!item.fx) throw new BooksError('This is not a foreign currency item')
  const left = foreignOutstanding(d, item)
  if (!Number.isInteger(foreignAmount) || foreignAmount <= 0) throw new BooksError('Enter the amount in the currency')
  if (foreignAmount > left) throw new BooksError(`Only ${fmtForeign(item.fx.currency, left)} is outstanding on ${item.number}`)
  const outstanding = itemOutstanding(d, item)
  const bookValue = foreignAmount === left ? outstanding : Math.min(outstanding, toGbp(foreignAmount, item.fx.rate))
  const sterling = toGbp(foreignAmount, rate)
  if (sterling <= 0) throw new BooksError('The sterling amount must be more than zero')
  const sale = item.kind === 'SI'
  // Receiving more sterling than the invoice was booked at is a gain; paying more for a bill is a loss.
  return { bookValue, sterling, gainLoss: sale ? sterling - bookValue : bookValue - sterling }
}

/**
 * Record money received for a foreign invoice, or paid for a foreign bill, at today's rate. The
 * receipt or payment settles the invoice at its booked sterling value; the bank gets the sterling
 * actually received or paid; the difference goes to the exchange rate gains and losses account.
 */
export async function settleForeign(ctx: BooksCtx, input: { itemId: string; date: string; foreignAmount: number; rate: number; bankCode: string; reference?: string }): Promise<Item> {
  can(ctx, 'write')
  await assertOpen(ctx, input.date)
  const settlement = changeBooks(ctx.company.id, (d) => {
    const item = d.items.find((i) => i.id === input.itemId)
    if (!item || (item.kind !== 'SI' && item.kind !== 'PI') || !item.fx) throw new BooksError('Choose a foreign currency invoice or bill')
    if (input.date < item.date) throw new BooksError('The payment date cannot be before the invoice date')
    const p = previewSettlement(d, item, input.foreignAmount, input.rate)
    const sale = item.kind === 'SI'
    const s = createItemInside(d, ctx, {
      kind: sale ? 'SR' : 'PP',
      contactId: item.contactId,
      date: input.date,
      reference: input.reference || item.number,
      description: `${sale ? 'Receipt' : 'Payment'} of ${fmtForeign(item.fx.currency, input.foreignAmount)} for ${item.number} at ${formatRate(input.rate)}`,
      amount: p.bookValue,
      bankCode: input.bankCode,
      allocate: [{ itemId: item.id, amount: p.bookValue }]
    })
    const txn = d.txns.find((t) => t.id === s.txnId)!
    const bankLine = txn.lines.find((l) => l.accountCode === input.bankCode)!
    if (sale) bankLine.debit = p.sterling
    else bankLine.credit = p.sterling
    if (p.gainLoss !== 0) {
      // A gain is a credit to the exchange account, a loss a debit.
      txn.lines.push({ accountCode: sysCode(d, SYSTEM.fxGainLoss), debit: p.gainLoss < 0 ? -p.gainLoss : 0, credit: p.gainLoss > 0 ? p.gainLoss : 0, description: `Exchange ${p.gainLoss > 0 ? 'gain' : 'loss'} on ${item.number}` })
    }
    const dr = sumPence(txn.lines.map((l) => l.debit))
    const cr = sumPence(txn.lines.map((l) => l.credit))
    if (dr !== cr) throw new BooksError('Internal error: the exchange posting does not balance')
    s.fx = { currency: item.fx.currency, rate: input.rate, net: input.foreignAmount, vat: 0, gross: input.foreignAmount, appliesTo: item.id, gainLoss: p.gainLoss }
    return s
  })
  const g = settlement.fx!.gainLoss ?? 0
  await audit(ctx, 'POST', settlement.kind === 'SR' ? 'Customer receipt' : 'Supplier payment', `Posted ${settlement.number}: ${fmtForeign(settlement.fx!.currency, settlement.fx!.gross)} at ${formatRate(input.rate)}${g ? `, exchange ${g > 0 ? 'gain' : 'loss'} £${(Math.abs(g) / 100).toFixed(2)}` : ''}`, settlement.id)
  return settlement
}

/** Realised exchange gains and losses in a date range (positive = net gain). */
export function realisedGainLoss(d: BooksData, from: string, to: string): { item: Item; gainLoss: number }[] {
  return d.items.filter((i) => !i.voided && i.fx?.gainLoss && i.date >= from && i.date <= to).map((i) => ({ item: i, gainLoss: i.fx!.gainLoss! }))
}

/** VAT shown in the currency, for display, from a sterling VAT rate in basis points. */
export const foreignVat = (net: number, bp: number) => applyBasisPoints(net, bp)
