/**
 * Opening balances: bringing an existing business's figures into LedgerDesk on the books start date.
 *
 * Everything is posted against 9999 Suspense, as Sage 50 does:
 *  - nominal balances (assets, liabilities, capital) from the old trial balance,
 *  - each customer's unpaid invoices and each supplier's unpaid bills, one by one, so they can be
 *    aged and allocated against later (they carry no VAT: it was dealt with in the old system),
 *  - each bank account's balance.
 * When everything is in, the suspense account nets to zero and the trial balance balances.
 */
import { sumPence, type Pence } from '@shared/money'
import { BooksError, changeBooks } from './store'
import { assertOpen, audit, can, createItemInside, journalInside, post, requireAccount, sysCode, type BooksCtx } from './engine'
import { SYSTEM } from './defaults'
import { accountBalance, trialBalance } from './reports'
import type { BooksData, Item, Txn } from './types'

export function openingDate(ctx: BooksCtx): string {
  return ctx.company.booksStartDate
}

export interface OpeningNominalLine {
  accountCode: string
  debit: Pence
  credit: Pence
}

/** Accounts that cannot take a nominal opening balance because they have their own wizard step. */
export function reservedAccounts(d: BooksData): Set<string> {
  return new Set([
    sysCode(d, SYSTEM.debtors),
    sysCode(d, SYSTEM.creditors),
    sysCode(d, SYSTEM.suspense),
    ...d.accounts.filter((a) => a.group === 'BANK').map((a) => a.code)
  ])
}

export async function postOpeningNominal(ctx: BooksCtx, lines: OpeningNominalLine[]): Promise<Txn> {
  can(ctx, 'write')
  const date = openingDate(ctx)
  await assertOpen(ctx, date)
  const txn = changeBooks(ctx.company.id, (d) => {
    const reserved = reservedAccounts(d)
    const used = lines.filter((l) => l.debit || l.credit)
    if (!used.length) throw new BooksError('Enter at least one balance')
    for (const l of used) {
      requireAccount(d, l.accountCode)
      if (reserved.has(l.accountCode)) {
        throw new BooksError(`${l.accountCode} is entered in its own step: customers and suppliers by unpaid invoice or bill, banks in the bank step`)
      }
      if (l.debit && l.credit) throw new BooksError(`${l.accountCode}: enter either a debit or a credit, not both`)
    }
    const dr = sumPence(used.map((l) => l.debit))
    const cr = sumPence(used.map((l) => l.credit))
    const suspense = sysCode(d, SYSTEM.suspense)
    const balancing = dr === cr ? [] : [{ accountCode: suspense, debit: cr > dr ? cr - dr : 0, credit: dr > cr ? dr - cr : 0 }]
    return journalInside(d, ctx, { date, reference: 'O/BAL', description: 'Opening balances – nominal ledger', lines: [...used.map((l) => ({ ...l })), ...balancing] }, 'OPENING_BALANCE')
  })
  await audit(ctx, 'POST', 'Opening balance', `Posted nominal opening balances (${lines.filter((l) => l.debit || l.credit).length} accounts) on ${date}`, txn.id)
  return txn
}

/** Bank balance brought forward: positive = money in the bank, negative = overdrawn. */
export async function postOpeningBank(ctx: BooksCtx, bankCode: string, amount: Pence): Promise<Txn> {
  can(ctx, 'write')
  const date = openingDate(ctx)
  await assertOpen(ctx, date)
  const txn = changeBooks(ctx.company.id, (d) => {
    if (!d.accounts.some((a) => a.code === bankCode && a.group === 'BANK')) throw new BooksError('Choose a bank account')
    if (!Number.isSafeInteger(amount) || amount === 0) throw new BooksError('Enter the bank balance (use a minus sign if overdrawn)')
    const suspense = sysCode(d, SYSTEM.suspense)
    const abs = Math.abs(amount)
    return post(d, ctx, {
      type: 'OPENING_BALANCE',
      date,
      reference: 'O/BAL',
      description: `Opening balance – bank ${bankCode}`,
      lines: [
        { accountCode: bankCode, debit: amount > 0 ? abs : 0, credit: amount < 0 ? abs : 0 },
        { accountCode: suspense, debit: amount < 0 ? abs : 0, credit: amount > 0 ? abs : 0 }
      ]
    })
  })
  await audit(ctx, 'POST', 'Opening balance', `Posted bank opening balance for ${bankCode}: ${(amount / 100).toFixed(2)} on ${date}`, txn.id)
  return txn
}

export interface OpeningItemRow {
  contactId: string
  /** Original invoice or bill date (used for ageing). */
  date: string
  dueDate: string
  reference: string
  amount: Pence
}

/** Unpaid invoices (customers) or bills (suppliers) brought forward, all posted together. */
export async function postOpeningItems(ctx: BooksCtx, kind: 'SI' | 'PI', rows: OpeningItemRow[]): Promise<Item[]> {
  can(ctx, 'write')
  const postingDate = openingDate(ctx)
  await assertOpen(ctx, postingDate)
  const used = rows.filter((r) => r.contactId || r.amount)
  if (!used.length) throw new BooksError(`Enter at least one unpaid ${kind === 'SI' ? 'invoice' : 'bill'}`)
  const items = changeBooks(ctx.company.id, (d) => {
    const suspense = sysCode(d, SYSTEM.suspense)
    return used.map((r, i) => {
      if (!r.contactId) throw new BooksError(`Line ${i + 1}: choose the ${kind === 'SI' ? 'customer' : 'supplier'}`)
      if (!Number.isSafeInteger(r.amount) || r.amount <= 0) throw new BooksError(`Line ${i + 1}: enter the amount still unpaid`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new BooksError(`Line ${i + 1}: enter the original ${kind === 'SI' ? 'invoice' : 'bill'} date`)
      if (r.date > postingDate) throw new BooksError(`Line ${i + 1}: an opening balance must be dated on or before the books start date (${postingDate}). Enter later invoices normally.`)
      return createItemInside(d, ctx, {
        kind,
        contactId: r.contactId,
        date: r.date,
        dueDate: r.dueDate || undefined,
        postingDate,
        opening: true,
        reference: r.reference,
        description: `Opening balance${r.reference ? ` – ${r.reference}` : ''}`,
        lines: [{ description: 'Opening balance brought forward', quantity: 100, unitPrice: r.amount, accountCode: suspense, vatCode: 'O' }]
      })
    })
  })
  for (const it of items) await audit(ctx, 'POST', 'Opening balance', `Posted ${kind === 'SI' ? 'customer' : 'supplier'} opening balance ${it.number} for ${(it.gross / 100).toFixed(2)}`, it.id)
  return items
}

/** Where the opening balances stand: what is in, the suspense balance and whether the trial balance agrees. */
export function openingStatus(d: BooksData, startDate: string) {
  const suspense = sysCode(d, SYSTEM.suspense)
  const txns = d.txns.filter((t) => t.type === 'OPENING_BALANCE')
  const opening = new Set(txns.map((t) => t.id))
  const tb = trialBalance(d, startDate)
  const reversed = new Set(d.txns.filter((t) => t.reversesId).map((t) => t.reversesId))
  return {
    txns,
    customers: d.items.filter((i) => i.opening && i.kind === 'SI' && !i.voided),
    suppliers: d.items.filter((i) => i.opening && i.kind === 'PI' && !i.voided),
    banks: txns.filter((t) => t.description.startsWith('Opening balance – bank') && !reversed.has(t.id)),
    nominal: txns.filter((t) => t.reference === 'O/BAL' && t.description.endsWith('nominal ledger') && !reversed.has(t.id)),
    suspense: accountBalance(d, suspense),
    suspenseFromOpening: sumPence(d.txns.filter((t) => opening.has(t.id) || (t.reversesId && opening.has(t.reversesId))).flatMap((t) => t.lines.filter((l) => l.accountCode === suspense).map((l) => l.debit - l.credit))),
    tbDebit: tb.debit,
    tbCredit: tb.credit
  }
}
