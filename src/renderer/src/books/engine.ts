/**
 * The double-entry accounting engine. Every action checks the user's permission and that its dates
 * fall in an open accounting period, posts balanced transactions (debits = credits, in pence) and
 * writes an audit trail entry. Posted transactions are never edited: mistakes are reversed.
 */
import type { CompanyDetail, UserView } from '@shared/ipc-contract'
import { applyBasisPoints, sumPence, type Pence } from '@shared/money'
import { parseIso, toIso } from '@shared/dates'
import { api } from '../lib/api'
import { SYSTEM } from './defaults'
import { BooksError, changeBooks, newId, nextCounter, readBooks } from './store'
import type {
  Account,
  Allocation,
  BooksData,
  Contact,
  ContactKind,
  Employee,
  FixedAsset,
  Item,
  ItemKind,
  ItemLine,
  PayRun,
  StatementLine,
  Txn,
  TxnLine,
  TxnType,
  VatEntry
} from './types'
import { calculatePayslip, taxMonthStart, taxPeriodFor, type PayAdjustment } from './payroll'
import { computeVatReturn, accountBalance } from './reports'
import { averageCost, moveStockInside, reverseStockForSource } from './stock'
import { requireDepartment } from './departments'
import { roleCan } from '@shared/roles'

export interface BooksCtx {
  company: CompanyDetail
  user: UserView
}

// ---------------------------------------------------------------- helpers

export function sysCode(d: BooksData, system: string): string {
  const acc = d.accounts.find((a) => a.system === system)
  if (!acc) throw new BooksError(`The chart of accounts has no ${system.toLowerCase().replace(/_/g, ' ')} account`)
  return acc.code
}

export function bankAccounts(d: BooksData): Account[] {
  return d.accounts.filter((a) => a.group === 'BANK')
}

export function vatRate(d: BooksData, code: string, date: string): number {
  const vc = d.vatCodes.find((v) => v.code === code)
  if (!vc) throw new BooksError(`Unknown VAT code ${code}`)
  const applicable = vc.rates.filter((r) => r.from <= date).sort((a, b) => b.from.localeCompare(a.from))[0]
  return applicable?.basisPoints ?? 0
}

/** a × b ÷ c rounded half up, using exact integer maths (0 when c is 0). */
export function mulDiv(a: Pence, b: number, c: number): Pence {
  if (!c) return 0
  const n = BigInt(a) * BigInt(b)
  const dv = BigInt(c)
  const neg = n < 0n !== dv < 0n
  const an = n < 0n ? -n : n
  const ad = dv < 0n ? -dv : dv
  const q = (an * 2n + ad) / (ad * 2n)
  return Number(neg ? -q : q)
}

/** Net amount of a line: quantity (in hundredths) × unit price, rounded half up to the penny. */
export function lineNet(quantity: number, unitPrice: Pence): Pence {
  return applyBasisPoints(unitPrice, quantity * 100)
}

export function addDays(date: string, days: number): string {
  const { year, month, day } = parseIso(date)
  const d = new Date(Date.UTC(year, month - 1, day + days))
  return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m, 0))
  return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

export function can(ctx: BooksCtx, permission: 'write' | 'manage'): void {
  if (!roleCan(ctx.user.role, permission)) {
    throw new BooksError(
      permission === 'write'
        ? `${ctx.user.displayName} has read-only access. Switch user (top right) to enter transactions.`
        : `Only an Administrator or Accountant can do this. Switch user (top right) to continue.`
    )
  }
}

/** Every date posted must be inside an accounting period that is open. */
export async function assertOpen(ctx: BooksCtx, ...dates: string[]): Promise<void> {
  const years = await api('company:financialYears', { companyId: ctx.company.id })
  for (const date of dates) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BooksError('Enter a valid date')
    const period = years.flatMap((y) => y.periods).find((p) => p.startDate <= date && p.endDate >= date)
    if (!period) {
      throw new BooksError(
        date < ctx.company.booksStartDate
          ? `${date} is before the books start date (${ctx.company.booksStartDate}).`
          : `No accounting period covers ${date}. Add the next financial year in Financial Years & Periods.`
      )
    }
    if (period.status === 'LOCKED') throw new BooksError(`${period.name} is locked, so nothing can be posted on ${date}. Unlock it first or use a later date.`)
  }
}

export async function audit(ctx: BooksCtx, action: string, entityType: string, summary: string, entityId?: string): Promise<void> {
  await api('audit:record', { companyId: ctx.company.id, action, entityType, entityId, summary })
}

export function requireAccount(d: BooksData, code: string): Account {
  const acc = d.accounts.find((a) => a.code === code)
  if (!acc) throw new BooksError(`Account ${code} does not exist`)
  if (!acc.active) throw new BooksError(`Account ${code} ${acc.name} is inactive`)
  return acc
}

export interface PostInput {
  type: TxnType
  date: string
  reference: string
  description: string
  lines: TxnLine[]
  sourceId?: string
  reversesId?: string
}

/** Validate and record a balanced transaction. */
export function post(d: BooksData, ctx: BooksCtx, input: PostInput): Txn {
  const lines = input.lines.filter((l) => l.debit !== 0 || l.credit !== 0)
  if (!lines.length) throw new BooksError('Nothing to post: every amount is zero')
  for (const l of lines) {
    requireAccount(d, l.accountCode)
    if (!Number.isSafeInteger(l.debit) || !Number.isSafeInteger(l.credit) || l.debit < 0 || l.credit < 0) {
      throw new BooksError('Amounts must be positive and in pence')
    }
    if (l.debit && l.credit) throw new BooksError('A line cannot have both a debit and a credit')
  }
  const debits = sumPence(lines.map((l) => l.debit))
  const credits = sumPence(lines.map((l) => l.credit))
  if (debits !== credits) throw new BooksError(`The transaction does not balance: debits ${debits / 100} ≠ credits ${credits / 100}`)
  const txn: Txn = {
    id: newId(),
    number: nextCounter(d, 'txn'),
    type: input.type,
    date: input.date,
    reference: input.reference.trim(),
    description: input.description.trim(),
    lines,
    sourceId: input.sourceId,
    reversesId: input.reversesId,
    createdBy: ctx.user.displayName,
    createdAt: new Date().toISOString()
  }
  d.txns.push(txn)
  return txn
}

export function addVatEntries(d: BooksData, txn: Txn, side: VatEntry['side'], basis: VatEntry['basis'], parts: { code: string; net: Pence; vat: Pence }[], sign: 1 | -1): void {
  const byCode = new Map<string, { net: Pence; vat: Pence }>()
  for (const p of parts) {
    const cur = byCode.get(p.code) ?? { net: 0, vat: 0 }
    byCode.set(p.code, { net: cur.net + p.net, vat: cur.vat + p.vat })
  }
  for (const [code, v] of byCode) {
    if (!v.net && !v.vat) continue
    d.vatEntries.push({ id: newId(), date: txn.date, side, code, net: v.net * sign, vat: v.vat * sign, basis, txnId: txn.id })
  }
}

// ---------------------------------------------------------------- chart of accounts and VAT codes

export async function saveAccount(ctx: BooksCtx, account: Account, isNew: boolean): Promise<void> {
  can(ctx, 'manage')
  const code = account.code.trim()
  if (!/^\d{4}$/.test(code)) throw new BooksError('Account codes are 4 digits, e.g. 6230')
  if (!account.name.trim()) throw new BooksError('Enter an account name')
  changeBooks(ctx.company.id, (d) => {
    const existing = d.accounts.find((a) => a.code === code)
    if (isNew) {
      if (existing) throw new BooksError(`Account ${code} already exists`)
      d.accounts.push({ ...account, code, name: account.name.trim(), system: undefined, active: true })
      d.accounts.sort((a, b) => a.code.localeCompare(b.code))
    } else {
      if (!existing) throw new BooksError('Account not found')
      const used = d.txns.some((t) => t.lines.some((l) => l.accountCode === code))
      if (used && (existing.type !== account.type || existing.group !== account.group)) {
        throw new BooksError('The type of an account with postings cannot be changed. Create a new account instead.')
      }
      existing.name = account.name.trim()
      existing.type = account.type
      existing.group = account.group
    }
  })
  await audit(ctx, isNew ? 'CREATE' : 'UPDATE', 'Account', `${isNew ? 'Created' : 'Updated'} nominal account ${code} ${account.name.trim()}`, code)
}

export async function setAccountActive(ctx: BooksCtx, code: string, active: boolean): Promise<void> {
  can(ctx, 'manage')
  changeBooks(ctx.company.id, (d) => {
    const acc = d.accounts.find((a) => a.code === code)
    if (!acc) throw new BooksError('Account not found')
    if (acc.system && !active) throw new BooksError('System accounts are used by the software and cannot be made inactive')
    if (!active && accountBalance(d, code) !== 0) throw new BooksError('Only an account with a zero balance can be made inactive')
    acc.active = active
  })
  await audit(ctx, 'UPDATE', 'Account', `${active ? 'Re-activated' : 'Deactivated'} nominal account ${code}`, code)
}

export async function addVatRate(ctx: BooksCtx, code: string, from: string, percent: number): Promise<void> {
  can(ctx, 'manage')
  const bp = Math.round(percent * 100)
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new BooksError('Enter a rate between 0 and 100%')
  changeBooks(ctx.company.id, (d) => {
    const vc = d.vatCodes.find((v) => v.code === code)
    if (!vc) throw new BooksError('VAT code not found')
    if (vc.rates.some((r) => r.from === from)) throw new BooksError(`A rate already starts on ${from}`)
    vc.rates.push({ from, basisPoints: bp })
    vc.rates.sort((a, b) => a.from.localeCompare(b.from))
  })
  await audit(ctx, 'UPDATE', 'VatCode', `VAT code ${code}: rate ${percent}% from ${from}`, code)
}

// ---------------------------------------------------------------- journals and reversals

export interface JournalLineInput {
  accountCode: string
  debit: Pence
  credit: Pence
  description?: string
  departmentCode?: string
}

export async function postJournal(ctx: BooksCtx, input: { date: string; reference: string; description: string; lines: JournalLineInput[] }): Promise<Txn> {
  can(ctx, 'write')
  if (!input.description.trim()) throw new BooksError('Enter a description for the journal')
  if (input.lines.filter((l) => l.debit || l.credit).length < 2) throw new BooksError('A journal needs at least two lines')
  await assertOpen(ctx, input.date)
  const txn = changeBooks(ctx.company.id, (d) => journalInside(d, ctx, input))
  await audit(ctx, 'POST', 'Journal', `Posted journal ${txn.number}: ${txn.description}`, txn.id)
  return txn
}

export function journalInside(d: BooksData, ctx: BooksCtx, input: { date: string; reference: string; description: string; lines: JournalLineInput[] }, type: TxnType = 'JOURNAL'): Txn {
  if (!input.description.trim()) throw new BooksError('Enter a description for the journal')
  if (input.lines.filter((l) => l.debit || l.credit).length < 2) throw new BooksError('A journal needs at least two lines')
  const controls = [SYSTEM.debtors, SYSTEM.creditors].map((s) => d.accounts.find((a) => a.system === s)?.code)
  if (type === 'JOURNAL' && input.lines.some((l) => controls.includes(l.accountCode))) {
    throw new BooksError('Debtors and creditors control accounts can only be changed through Customers and Suppliers, so the ledgers stay in balance')
  }
  input.lines.forEach((l) => requireDepartment(d, l.departmentCode))
  return post(d, ctx, { type, date: input.date, reference: input.reference, description: input.description, lines: input.lines.map((l) => { const { departmentCode, ...rest } = l; return departmentCode ? { ...rest, departmentCode } : rest }) })
}

const REVERSIBLE: TxnType[] = ['JOURNAL', 'BANK_PAYMENT', 'BANK_RECEIPT', 'BANK_TRANSFER', 'ACCRUAL', 'PREPAYMENT']

export function reverseInside(d: BooksData, ctx: BooksCtx, txn: Txn, date: string, type: TxnType = 'REVERSAL'): Txn {
  if (txn.reversedById) throw new BooksError(`Transaction ${txn.number} has already been reversed`)
  if (txn.lines.some((l) => l.reconciliationId)) throw new BooksError('This transaction has been bank reconciled and cannot be reversed')
  const rev = post(d, ctx, {
    type,
    date,
    reference: txn.reference,
    description: `Reversal of ${txn.number}: ${txn.description}`,
    lines: txn.lines.map((l) => ({ accountCode: l.accountCode, debit: l.credit, credit: l.debit, description: l.description, contactId: l.contactId, ...(l.departmentCode ? { departmentCode: l.departmentCode } : {}) })),
    reversesId: txn.id,
    sourceId: txn.sourceId
  })
  const original = d.txns.find((t) => t.id === txn.id)!
  original.reversedById = rev.id
  for (const e of d.vatEntries.filter((v) => v.txnId === txn.id)) {
    d.vatEntries.push({ ...e, id: newId(), date, net: -e.net, vat: -e.vat, txnId: rev.id, returnId: undefined })
  }
  for (const s of d.statementLines.filter((s) => s.matchedTxnId === txn.id)) s.matchedTxnId = undefined
  return rev
}

export async function reverseTxn(ctx: BooksCtx, txnId: string, date: string): Promise<void> {
  can(ctx, 'write')
  const txn = readBooks(ctx.company.id).txns.find((t) => t.id === txnId)
  if (!txn) throw new BooksError('Transaction not found')
  if (!REVERSIBLE.includes(txn.type) && !(txn.type === 'OPENING_BALANCE' && !txn.sourceId)) {
    throw new BooksError('This transaction comes from another module. Use that module to correct it (for example void the invoice in Sales & Invoicing).')
  }
  await assertOpen(ctx, date)
  const rev = changeBooks(ctx.company.id, (d) => reverseInside(d, ctx, txn, date))
  await audit(ctx, 'REVERSE', 'Transaction', `Reversed transaction ${txn.number} with ${rev.number}`, txn.id)
}

// ---------------------------------------------------------------- customers and suppliers

export function emptyContact(kind: ContactKind): Contact {
  return {
    id: '',
    kind,
    code: '',
    name: '',
    contactName: '',
    addressLine1: '',
    addressLine2: '',
    town: '',
    postcode: '',
    email: '',
    phone: '',
    vatNumber: '',
    creditLimit: 0,
    paymentTermsDays: 30,
    defaultAccount: kind === 'CUSTOMER' ? '4000' : '5000',
    defaultVatCode: 'S',
    active: true,
    createdAt: ''
  }
}

export async function saveContact(ctx: BooksCtx, c: Contact): Promise<Contact> {
  can(ctx, 'write')
  const code = c.code.trim().toUpperCase()
  if (!/^[A-Z0-9]{2,10}$/.test(code)) throw new BooksError('Account reference: 2 to 10 letters or digits, e.g. SMITH01')
  if (!c.name.trim()) throw new BooksError('Enter the name')
  if (c.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) throw new BooksError('Enter a valid email address')
  if (!Number.isInteger(c.paymentTermsDays) || c.paymentTermsDays < 0 || c.paymentTermsDays > 365) throw new BooksError('Payment terms must be 0 to 365 days')
  if (c.creditLimit < 0) throw new BooksError('Credit limit cannot be negative')
  const saved = changeBooks(ctx.company.id, (d) => {
    requireAccount(d, c.defaultAccount)
    if (d.contacts.some((x) => x.kind === c.kind && x.code === code && x.id !== c.id)) throw new BooksError(`Account reference ${code} is already used`)
    if (c.id) {
      const existing = d.contacts.find((x) => x.id === c.id)
      if (!existing) throw new BooksError('Record not found')
      Object.assign(existing, { ...c, code, name: c.name.trim() })
      return existing
    }
    const created = { ...c, id: newId(), code, name: c.name.trim(), createdAt: new Date().toISOString() }
    d.contacts.push(created)
    return created
  })
  await audit(ctx, c.id ? 'UPDATE' : 'CREATE', c.kind === 'CUSTOMER' ? 'Customer' : 'Supplier', `${c.id ? 'Updated' : 'Created'} ${c.kind.toLowerCase()} ${code} ${saved.name}`, saved.id)
  return saved
}

export async function setContactActive(ctx: BooksCtx, id: string, active: boolean): Promise<void> {
  can(ctx, 'write')
  const c = changeBooks(ctx.company.id, (d) => {
    const contact = d.contacts.find((x) => x.id === id)
    if (!contact) throw new BooksError('Record not found')
    if (!active && contactBalance(d, id) !== 0) throw new BooksError('Only an account with a zero balance can be made inactive')
    contact.active = active
    return contact
  })
  await audit(ctx, 'UPDATE', c.kind === 'CUSTOMER' ? 'Customer' : 'Supplier', `${active ? 'Re-activated' : 'Deactivated'} ${c.code} ${c.name}`, id)
}

export const ITEM_INFO: Record<ItemKind, { label: string; prefix: string; contact: ContactKind; charge: boolean; money: boolean; txn: TxnType }> = {
  SI: { label: 'Sales invoice', prefix: 'INV', contact: 'CUSTOMER', charge: true, money: false, txn: 'SALES_INVOICE' },
  SC: { label: 'Sales credit note', prefix: 'CN', contact: 'CUSTOMER', charge: false, money: false, txn: 'SALES_CREDIT' },
  SR: { label: 'Customer receipt', prefix: 'REC', contact: 'CUSTOMER', charge: false, money: true, txn: 'CUSTOMER_RECEIPT' },
  SF: { label: 'Refund to customer', prefix: 'REF', contact: 'CUSTOMER', charge: true, money: true, txn: 'CUSTOMER_REFUND' },
  PI: { label: 'Supplier bill', prefix: 'BILL', contact: 'SUPPLIER', charge: true, money: false, txn: 'PURCHASE_BILL' },
  PC: { label: 'Supplier credit note', prefix: 'PCN', contact: 'SUPPLIER', charge: false, money: false, txn: 'PURCHASE_CREDIT' },
  PP: { label: 'Supplier payment', prefix: 'PAY', contact: 'SUPPLIER', charge: false, money: true, txn: 'SUPPLIER_PAYMENT' },
  PF: { label: 'Refund from supplier', prefix: 'PRF', contact: 'SUPPLIER', charge: true, money: true, txn: 'SUPPLIER_REFUND' }
}

export function itemAllocated(d: BooksData, itemId: string): Pence {
  return sumPence(d.allocations.filter((a) => a.chargeId === itemId || a.settlementId === itemId).map((a) => a.amount))
}

export function itemOutstanding(d: BooksData, item: Item): Pence {
  return item.voided ? 0 : item.gross - itemAllocated(d, item.id)
}

/** What the customer owes (or what is owed to the supplier). Positive = owed. */
export function contactBalance(d: BooksData, contactId: string, asAt?: string): Pence {
  return sumPence(
    d.items
      .filter((i) => i.contactId === contactId && !i.voided && (!asAt || i.date <= asAt))
      .map((i) => (ITEM_INFO[i.kind].charge ? i.gross : -i.gross))
  )
}

export interface ItemLineInput {
  description: string
  quantity: number
  unitPrice: Pence
  accountCode: string
  vatCode: string
  /** Override the calculated VAT (e.g. to match a supplier's bill to the penny). */
  vatOverride?: Pence
  productId?: string
  departmentCode?: string
  /** The stock movement has already been recorded (goods received against a purchase order). */
  skipStock?: boolean
}

export interface ItemInput {
  kind: ItemKind
  contactId: string
  date: string
  dueDate?: string
  reference: string
  description: string
  lines?: ItemLineInput[]
  amount?: Pence
  bankCode?: string
  /** For receipts, payments and credit notes: settle these items straight away. */
  allocate?: { itemId: string; amount: Pence }[]
  /** Opening balance item (unpaid invoice or bill brought forward): posts against suspense, no VAT or stock. */
  opening?: boolean
  /** Sales credit that claims VAT bad debt relief: VAT goes to input VAT (box 4) instead of reducing output VAT. */
  badDebtRelief?: boolean
  /** Opening items only: the ledger posting date (the books start date); `date` stays the original invoice date for ageing. */
  postingDate?: string
}

export function buildLines(d: BooksData, ctx: BooksCtx, date: string, lines: ItemLineInput[]): ItemLine[] {
  const out: ItemLine[] = []
  for (const l of lines) {
    if (!l.description.trim() && !l.unitPrice) continue
    if (!l.description.trim()) throw new BooksError('Every line needs a description')
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new BooksError('Quantity must be more than zero')
    if (l.unitPrice < 0) throw new BooksError('Unit price cannot be negative. Use a credit note instead.')
    requireAccount(d, l.accountCode)
    const net = lineNet(l.quantity, l.unitPrice)
    const rc = d.vatCodes.find((v) => v.code === l.vatCode)?.reverseCharge
    if (rc && ctx.company.vatRegistered && ctx.company.vatScheme === 'FLAT_RATE') throw new BooksError('The domestic reverse charge code is not available under the Flat Rate Scheme in this training app')
    const vat = ctx.company.vatRegistered && !rc ? (l.vatOverride ?? applyBasisPoints(net, vatRate(d, l.vatCode, date))) : 0
    if (vat < 0) throw new BooksError('VAT cannot be negative')
    if (l.productId) {
      const product = d.products.find((p) => p.id === l.productId)
      if (!product) throw new BooksError('A line refers to a product that does not exist')
      if (!product.active) throw new BooksError(`Product ${product.code} is inactive`)
    }
    const line: ItemLine = { description: l.description.trim(), quantity: l.quantity, unitPrice: l.unitPrice, accountCode: l.accountCode, vatCode: ctx.company.vatRegistered ? l.vatCode : 'O', net, vat }
    if (l.productId) line.productId = l.productId
    requireDepartment(d, l.departmentCode)
    if (l.departmentCode) line.departmentCode = l.departmentCode
    out.push(line)
  }
  if (!out.length) throw new BooksError('Add at least one line')
  return out
}

export function allocateInside(d: BooksData, chargeId: string, settlementId: string, amount: Pence): Allocation {
  const charge = d.items.find((i) => i.id === chargeId)
  const settlement = d.items.find((i) => i.id === settlementId)
  if (!charge || !settlement) throw new BooksError('Item not found')
  if (!ITEM_INFO[charge.kind].charge || ITEM_INFO[settlement.kind].charge) throw new BooksError('Allocate a payment or credit note against an invoice or refund')
  if (charge.contactId !== settlement.contactId) throw new BooksError('Both items must belong to the same account')
  if (charge.voided || settlement.voided) throw new BooksError('A voided item cannot be allocated')
  if (!Number.isInteger(amount) || amount <= 0) throw new BooksError('Allocation amount must be more than zero')
  if (amount > itemOutstanding(d, charge)) throw new BooksError(`${charge.number} has only ${(itemOutstanding(d, charge) / 100).toFixed(2)} outstanding`)
  if (amount > itemOutstanding(d, settlement)) throw new BooksError(`${settlement.number} has only ${(itemOutstanding(d, settlement) / 100).toFixed(2)} left to allocate`)
  const date = charge.date > settlement.date ? charge.date : settlement.date
  const alloc: Allocation = { id: newId(), date, chargeId, settlementId, amount }
  d.allocations.push(alloc)

  // Cash accounting VAT: money received/paid against an invoice (or refunded against a credit note)
  // brings the matching share of that document's VAT into the return.
  const cashPair =
    (settlement.kind === 'SR' && charge.kind === 'SI') ||
    (settlement.kind === 'PP' && charge.kind === 'PI') ||
    (charge.kind === 'SF' && settlement.kind === 'SC') ||
    (charge.kind === 'PF' && settlement.kind === 'PC')
  if (cashPair) {
    const doc = charge.kind === 'SI' || charge.kind === 'PI' ? charge : settlement
    const sign = doc.kind === 'SC' || doc.kind === 'PC' ? -1 : 1
    const side = doc.kind === 'SI' || doc.kind === 'SC' ? 'OUTPUT' : 'INPUT'
    const byCode = new Map<string, { net: Pence; vat: Pence }>()
    for (const l of doc.lines) {
      const cur = byCode.get(l.vatCode) ?? { net: 0, vat: 0 }
      byCode.set(l.vatCode, { net: cur.net + l.net, vat: cur.vat + l.vat })
    }
    // Share of the document paid: split into net and VAT, then across VAT codes; the last code takes any rounding penny.
    const shareNet = mulDiv(doc.net, amount, doc.gross)
    const shareVat = amount - shareNet
    let remainingNet = shareNet
    let remainingVat = shareVat
    const codes = [...byCode.entries()]
    codes.forEach(([code, v], i) => {
      const last = i === codes.length - 1
      const net = last ? remainingNet : mulDiv(v.net, shareNet, doc.net)
      const vat = last ? remainingVat : mulDiv(v.vat, shareVat, doc.vat)
      remainingNet -= net
      remainingVat -= vat
      // Reverse charge lines are outside cash accounting: they were counted on the invoice date.
      if ((net || vat) && !d.vatCodes.find((x) => x.code === code)?.reverseCharge) d.vatEntries.push({ id: newId(), date, side, code, net: net * sign, vat: vat * sign, basis: 'CASH', txnId: doc.txnId })
    })
  }
  return alloc
}

export async function createItem(ctx: BooksCtx, input: ItemInput): Promise<Item> {
  can(ctx, 'write')
  const info = ITEM_INFO[input.kind]
  await assertOpen(ctx, input.date)
  const item = changeBooks(ctx.company.id, (d) => createItemInside(d, ctx, input))
  await audit(ctx, 'POST', info.label, `Posted ${info.label.toLowerCase()} ${item.number} for ${(item.gross / 100).toFixed(2)}`, item.id)
  return item
}

/** Create a customer/supplier item inside a books change (no permission, period or audit checks). */
export function createItemInside(d: BooksData, ctx: BooksCtx, input: ItemInput): Item {
  const info = ITEM_INFO[input.kind]
  {
    const contact = d.contacts.find((c) => c.id === input.contactId)
    if (!contact || contact.kind !== info.contact) throw new BooksError(`Choose a ${info.contact.toLowerCase()}`)
    if (!contact.active) throw new BooksError(`${contact.name} is inactive`)
    const debtors = sysCode(d, SYSTEM.debtors)
    const creditors = sysCode(d, SYSTEM.creditors)
    const control = info.contact === 'CUSTOMER' ? debtors : creditors
    const id = newId()
    const number = `${info.prefix}-${String(nextCounter(d, input.kind)).padStart(5, '0')}`
    let lines: ItemLine[] = []
    let net = 0
    let vat = 0
    let gross: Pence
    let rcVat: Pence = 0
    let rcNetTotal: Pence = 0
    const txnLines: TxnLine[] = []

    if (info.money) {
      const amount = input.amount ?? 0
      if (!Number.isInteger(amount) || amount <= 0) throw new BooksError('Enter an amount more than zero')
      const bank = input.bankCode ?? ''
      if (!bankAccounts(d).some((b) => b.code === bank)) throw new BooksError('Choose a bank account')
      gross = amount
      // Money in (receipt, supplier refund) debits the bank; money out credits it.
      const moneyIn = input.kind === 'SR' || input.kind === 'PF'
      txnLines.push(
        { accountCode: bank, debit: moneyIn ? amount : 0, credit: moneyIn ? 0 : amount, contactId: contact.id },
        { accountCode: control, debit: moneyIn ? 0 : amount, credit: moneyIn ? amount : 0, contactId: contact.id }
      )
    } else {
      lines = buildLines(d, ctx, input.date, input.lines ?? [])
      if (input.opening) {
        if (input.kind !== 'SI' && input.kind !== 'PI') throw new BooksError('Opening balances are entered as unpaid invoices or bills')
        const suspense = sysCode(d, SYSTEM.suspense)
        if (lines.some((l) => l.accountCode !== suspense || l.vat !== 0)) throw new BooksError('Opening balance items post to the suspense account with no VAT')
      }
      net = sumPence(lines.map((l) => l.net))
      vat = sumPence(lines.map((l) => l.vat))
      gross = net + vat
      if (gross <= 0) throw new BooksError('The total must be more than zero')
      const sales = info.contact === 'CUSTOMER'
      // Invoices: sales credit income, purchases debit expenses. Credit notes do the opposite.
      const isCredit = input.kind === 'SC' || input.kind === 'PC'
      const incomeSideCredit = sales !== isCredit
      const byAccount = new Map<string, Pence>()
      for (const l of lines) {
        const k = `${l.accountCode}|${l.departmentCode ?? ''}`
        byAccount.set(k, (byAccount.get(k) ?? 0) + l.net)
      }
      for (const [k, amt] of byAccount) {
        const [code, dept] = k.split('|')
        const tl: TxnLine = { accountCode: code, debit: incomeSideCredit ? 0 : amt, credit: incomeSideCredit ? amt : 0 }
        if (dept) tl.departmentCode = dept
        txnLines.push(tl)
      }
      if (input.badDebtRelief && input.kind !== 'SC') throw new BooksError('Bad debt relief is recorded as a sales credit')
      const vatCode = sysCode(d, sales && !input.badDebtRelief ? SYSTEM.vatOutput : SYSTEM.vatInput)
      if (vat) txnLines.push({ accountCode: vatCode, debit: incomeSideCredit ? 0 : vat, credit: incomeSideCredit ? vat : 0 })
      // Domestic reverse charge on purchases: the buyer charges itself output VAT and reclaims the same as input VAT.
      if (!sales && ctx.company.vatRegistered) {
        const rcNet = sumPence(lines.filter((l) => d.vatCodes.find((v) => v.code === l.vatCode)?.reverseCharge).map((l) => l.net))
        if (rcNet) {
          rcVat = applyBasisPoints(rcNet, vatRate(d, 'RC', input.date))
          rcNetTotal = rcNet
          const dr = !isCredit
          txnLines.push(
            { accountCode: sysCode(d, SYSTEM.vatInput), debit: dr ? rcVat : 0, credit: dr ? 0 : rcVat, description: 'Reverse charge VAT reclaimed' },
            { accountCode: sysCode(d, SYSTEM.vatOutput), debit: dr ? 0 : rcVat, credit: dr ? rcVat : 0, description: 'Reverse charge VAT due' }
          )
        }
      }
      txnLines.push({ accountCode: control, debit: incomeSideCredit ? gross : 0, credit: incomeSideCredit ? 0 : gross, contactId: contact.id })
    }

    const txn = post(d, ctx, {
      type: input.opening ? 'OPENING_BALANCE' : input.badDebtRelief ? 'BAD_DEBT_RELIEF' : info.txn,
      date: input.opening ? input.postingDate ?? input.date : input.date,
      reference: input.reference || number,
      description: input.description || `${info.label} ${number} – ${contact.name}`,
      lines: txnLines,
      sourceId: id
    })
    if (input.badDebtRelief) {
      // Claimed in box 4 (input VAT) for the return covering the claim date; nothing goes in boxes 6 or 7.
      addVatEntries(d, txn, 'INPUT', 'BOTH', [{ code: lines[0].vatCode, net: 0, vat }], 1)
    } else if (!info.money && !input.opening && vat + net !== 0) {
      const side = info.contact === 'CUSTOMER' ? 'OUTPUT' : 'INPUT'
      const sign = input.kind === 'SC' || input.kind === 'PC' ? -1 : 1
      const isRc = (code: string) => !!d.vatCodes.find((v) => v.code === code)?.reverseCharge
      const normal = lines.filter((l) => !isRc(l.vatCode))
      if (normal.length) addVatEntries(d, txn, side, 'INVOICE', normal.map((l) => ({ code: l.vatCode, net: l.net, vat: l.vat })), sign)
      // Reverse charge sales: no VAT charged, the net value still goes in box 6 on the invoice date.
      const rcSales = side === 'OUTPUT' ? sumPence(lines.filter((l) => isRc(l.vatCode)).map((l) => l.net)) : 0
      if (rcSales) addVatEntries(d, txn, 'OUTPUT', 'BOTH', [{ code: lines.find((l) => isRc(l.vatCode))!.vatCode, net: rcSales, vat: 0 }], sign)
      if (rcNetTotal) {
        // Reverse charge is outside cash accounting, so it always counts on the invoice date (basis BOTH).
        addVatEntries(d, txn, 'INPUT', 'BOTH', [{ code: 'RC', net: rcNetTotal, vat: rcVat }], sign)
        addVatEntries(d, txn, 'OUTPUT', 'BOTH', [{ code: 'RC', net: 0, vat: rcVat }], sign)
      }
    }
    const dueDate = input.dueDate || (info.charge && !info.money ? addDays(input.date, contact.paymentTermsDays) : input.date)
    const created: Item = {
      id,
      kind: input.kind,
      contactId: contact.id,
      number,
      date: input.date,
      dueDate,
      reference: input.reference.trim(),
      description: input.description.trim(),
      lines,
      net,
      vat,
      gross,
      bankCode: input.bankCode,
      txnId: txn.id,
      ...(input.opening ? { opening: true } : {}),
      ...(input.badDebtRelief ? { badDebtRelief: true } : {})
    }
    d.items.push(created)
    // Stock items on invoices, bills and credit notes move stock in or out.
    if (!info.money && !input.opening) {
      const skip = new Set((input.lines ?? []).map((l, i) => (l.skipStock ? i : -1)))
      lines.forEach((l, i) => {
        if (!l.productId || skip.has(i)) return
        const product = d.products.find((p) => p.id === l.productId)!
        const base = { productId: l.productId, date: input.date, reference: number, reason: `${info.label} ${number} – ${contact.name}`, sourceId: id }
        if (input.kind === 'SI') moveStockInside(d, ctx, { ...base, type: 'SALE', quantity: -l.quantity })
        else if (input.kind === 'SC') moveStockInside(d, ctx, { ...base, type: 'SALE_RETURN', quantity: l.quantity, inCost: lineNet(l.quantity, averageCost(d, product)) })
        else if (input.kind === 'PI') moveStockInside(d, ctx, { ...base, type: 'PURCHASE', quantity: l.quantity, inCost: l.net })
        else if (input.kind === 'PC') moveStockInside(d, ctx, { ...base, type: 'PURCHASE_RETURN', quantity: -l.quantity })
      })
    }
    for (const a of input.allocate ?? []) {
      if (!a.amount) continue
      if (info.charge) allocateInside(d, id, a.itemId, a.amount)
      else allocateInside(d, a.itemId, id, a.amount)
    }
    return created
  }
}

export async function allocate(ctx: BooksCtx, chargeId: string, settlementId: string, amount: Pence): Promise<void> {
  can(ctx, 'write')
  const a = changeBooks(ctx.company.id, (d) => allocateInside(d, chargeId, settlementId, amount))
  const d = readBooks(ctx.company.id)
  const c = d.items.find((i) => i.id === a.chargeId)!
  const s = d.items.find((i) => i.id === a.settlementId)!
  await audit(ctx, 'ALLOCATE', 'Allocation', `Allocated ${(amount / 100).toFixed(2)} of ${s.number} to ${c.number}`, a.id)
}

/** Cancel an invoice, credit note or payment that has not been allocated, by posting its reversal. */
export async function voidItem(ctx: BooksCtx, itemId: string, date: string): Promise<void> {
  can(ctx, 'write')
  const d0 = readBooks(ctx.company.id)
  const item = d0.items.find((i) => i.id === itemId)
  if (!item) throw new BooksError('Item not found')
  if (item.voided) throw new BooksError(`${item.number} is already void`)
  if (itemAllocated(d0, itemId)) throw new BooksError(`${item.number} has allocations. It is already part of a payment or credit, so issue a credit note instead.`)
  if (date < item.date) throw new BooksError('The void date cannot be before the original date')
  await assertOpen(ctx, date)
  changeBooks(ctx.company.id, (d) => {
    const txn = d.txns.find((t) => t.id === item.txnId)!
    reverseInside(d, ctx, txn, date)
    d.items.find((i) => i.id === itemId)!.voided = true
    reverseStockForSource(d, ctx, itemId, date)
  })
  await audit(ctx, 'VOID', ITEM_INFO[item.kind].label, `Voided ${item.number}`, itemId)
}

// ---------------------------------------------------------------- bank

export interface BankLineInput {
  accountCode: string
  description: string
  net: Pence
  vatCode: string
  vatOverride?: Pence
  departmentCode?: string
}

export async function bankEntry(ctx: BooksCtx, input: BankEntryInput): Promise<Txn> {
  can(ctx, 'write')
  if (!input.description.trim()) throw new BooksError('Enter who the money was paid to or received from')
  await assertOpen(ctx, input.date)
  const txn = changeBooks(ctx.company.id, (d) => bankEntryInside(d, ctx, input))
  await audit(ctx, 'POST', input.kind === 'RECEIPT' ? 'Bank receipt' : 'Bank payment', `Posted bank ${input.kind.toLowerCase()} ${txn.number}: ${txn.description}`, txn.id)
  return txn
}

export interface BankEntryInput {
  kind: 'PAYMENT' | 'RECEIPT'
  bankCode: string
  date: string
  reference: string
  description: string
  lines: BankLineInput[]
  statementLineId?: string
}

export function bankEntryInside(d: BooksData, ctx: BooksCtx, input: BankEntryInput): Txn {
  if (!input.description.trim()) throw new BooksError('Enter who the money was paid to or received from')
  {
    if (!bankAccounts(d).some((b) => b.code === input.bankCode)) throw new BooksError('Choose a bank account')
    const controls = [SYSTEM.debtors, SYSTEM.creditors].map((s) => sysCode(d, s))
    const parts: { code: string; net: Pence; vat: Pence }[] = []
    const out: TxnLine[] = []
    const moneyIn = input.kind === 'RECEIPT'
    for (const l of input.lines) {
      if (!l.net) continue
      if (l.net < 0) throw new BooksError('Amounts must be positive')
      requireAccount(d, l.accountCode)
      if (controls.includes(l.accountCode)) throw new BooksError('Use Customers or Suppliers to record money from customers or to suppliers')
      if (bankAccounts(d).some((b) => b.code === l.accountCode)) throw new BooksError('Use a bank transfer to move money between bank accounts')
      const vat = ctx.company.vatRegistered ? (l.vatOverride ?? applyBasisPoints(l.net, vatRate(d, l.vatCode, input.date))) : 0
      requireDepartment(d, l.departmentCode)
      out.push({ accountCode: l.accountCode, debit: moneyIn ? 0 : l.net, credit: moneyIn ? l.net : 0, description: l.description, ...(l.departmentCode ? { departmentCode: l.departmentCode } : {}) })
      parts.push({ code: ctx.company.vatRegistered ? l.vatCode : 'O', net: l.net, vat })
    }
    if (!out.length) throw new BooksError('Enter at least one amount')
    const vatTotal = sumPence(parts.map((p) => p.vat))
    const gross = sumPence(parts.map((p) => p.net)) + vatTotal
    if (vatTotal) out.push({ accountCode: sysCode(d, moneyIn ? SYSTEM.vatOutput : SYSTEM.vatInput), debit: moneyIn ? 0 : vatTotal, credit: moneyIn ? vatTotal : 0 })
    out.push({ accountCode: input.bankCode, debit: moneyIn ? gross : 0, credit: moneyIn ? 0 : gross })
    const t = post(d, ctx, { type: moneyIn ? 'BANK_RECEIPT' : 'BANK_PAYMENT', date: input.date, reference: input.reference, description: input.description, lines: out })
    addVatEntries(d, t, moneyIn ? 'OUTPUT' : 'INPUT', 'BOTH', parts, 1)
    if (input.statementLineId) matchInside(d, input.statementLineId, t.id)
    return t
  }
}

export async function bankTransfer(ctx: BooksCtx, input: { from: string; to: string; date: string; amount: Pence; reference: string; description: string }): Promise<void> {
  can(ctx, 'write')
  if (input.from === input.to) throw new BooksError('Choose two different bank accounts')
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new BooksError('Enter an amount more than zero')
  await assertOpen(ctx, input.date)
  const txn = changeBooks(ctx.company.id, (d) => {
    const banks = bankAccounts(d).map((b) => b.code)
    if (!banks.includes(input.from) || !banks.includes(input.to)) throw new BooksError('Choose bank accounts')
    return post(d, ctx, {
      type: 'BANK_TRANSFER',
      date: input.date,
      reference: input.reference,
      description: input.description || `Transfer ${input.from} to ${input.to}`,
      lines: [
        { accountCode: input.to, debit: input.amount, credit: 0 },
        { accountCode: input.from, debit: 0, credit: input.amount }
      ]
    })
  })
  await audit(ctx, 'POST', 'Bank transfer', `Transferred ${(input.amount / 100).toFixed(2)} from ${input.from} to ${input.to}`, txn.id)
}

/** Amount a transaction moved through a bank account: positive = money in. */
export function bankMovement(txn: Txn, bankCode: string): Pence {
  return sumPence(txn.lines.filter((l) => l.accountCode === bankCode).map((l) => l.debit - l.credit))
}

export async function addStatementLines(ctx: BooksCtx, bankCode: string, lines: { date: string; description: string; amount: Pence }[], source: StatementLine['source']): Promise<number> {
  can(ctx, 'write')
  if (!lines.length) throw new BooksError('There are no statement lines to add')
  const added = changeBooks(ctx.company.id, (d) => {
    if (!bankAccounts(d).some((b) => b.code === bankCode)) throw new BooksError('Choose a bank account')
    let count = 0
    for (const l of lines) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date)) throw new BooksError(`Invalid date "${l.date}"`)
      if (!Number.isInteger(l.amount) || l.amount === 0) throw new BooksError(`Invalid amount on ${l.date}`)
      const duplicate = d.statementLines.some((s) => s.bankCode === bankCode && s.date === l.date && s.amount === l.amount && s.description === l.description)
      if (duplicate) continue
      d.statementLines.push({ id: newId(), bankCode, date: l.date, description: l.description, amount: l.amount, source, importedAt: new Date().toISOString() })
      count++
    }
    return count
  })
  await audit(ctx, 'IMPORT', 'Bank statement', `Added ${added} statement line(s) to bank ${bankCode}${source === 'DEMO_FEED' ? ' from the DEMO bank feed' : ' from a CSV file'}`, bankCode)
  return added
}

function matchInside(d: BooksData, lineId: string, txnId: string): void {
  const line = d.statementLines.find((s) => s.id === lineId)
  const txn = d.txns.find((t) => t.id === txnId)
  if (!line || !txn) throw new BooksError('Not found')
  if (bankMovement(txn, line.bankCode) !== line.amount) throw new BooksError('The amounts do not match')
  if (d.statementLines.some((s) => s.matchedTxnId === txnId && s.id !== lineId)) throw new BooksError('That transaction is already matched to another statement line')
  line.matchedTxnId = txnId
}

export async function matchStatementLine(ctx: BooksCtx, lineId: string, txnId: string | null): Promise<void> {
  can(ctx, 'write')
  changeBooks(ctx.company.id, (d) => {
    if (txnId) matchInside(d, lineId, txnId)
    else {
      const line = d.statementLines.find((s) => s.id === lineId)
      if (line) line.matchedTxnId = undefined
    }
  })
}

export async function deleteStatementLine(ctx: BooksCtx, lineId: string): Promise<void> {
  can(ctx, 'write')
  changeBooks(ctx.company.id, (d) => {
    const line = d.statementLines.find((s) => s.id === lineId)
    if (line?.matchedTxnId) throw new BooksError('Unmatch the line before deleting it')
    d.statementLines = d.statementLines.filter((s) => s.id !== lineId)
  })
}

export function reconciledBalance(d: BooksData, bankCode: string): Pence {
  return sumPence(d.txns.flatMap((t) => t.lines.filter((l) => l.accountCode === bankCode && l.reconciliationId).map((l) => l.debit - l.credit)))
}

/** Mark ticked bank lines as reconciled; only allowed when they explain the statement balance exactly. */
export async function reconcile(ctx: BooksCtx, input: { bankCode: string; statementDate: string; statementBalance: Pence; lineKeys: string[] }): Promise<void> {
  can(ctx, 'write')
  const rec = changeBooks(ctx.company.id, (d) => {
    const opening = reconciledBalance(d, input.bankCode)
    let movement = 0
    const targets: TxnLine[] = []
    for (const key of input.lineKeys) {
      const [txnId, index] = key.split('#')
      const line = d.txns.find((t) => t.id === txnId)?.lines[Number(index)]
      const txn = d.txns.find((t) => t.id === txnId)
      if (!line || !txn || line.accountCode !== input.bankCode) throw new BooksError('A selected line was not found')
      if (line.reconciliationId) throw new BooksError('A selected line is already reconciled')
      if (txn.date > input.statementDate) throw new BooksError(`Transaction ${txn.number} is dated after the statement date`)
      movement += line.debit - line.credit
      targets.push(line)
    }
    if (!targets.length) throw new BooksError('Tick the transactions that appear on the statement')
    const difference = input.statementBalance - (opening + movement)
    if (difference !== 0) throw new BooksError(`The reconciliation is out by ${(difference / 100).toFixed(2)}. Tick or untick items until the difference is 0.00.`)
    const id = newId()
    for (const l of targets) l.reconciliationId = id
    const r = { id, bankCode: input.bankCode, statementDate: input.statementDate, statementBalance: input.statementBalance, reconciledBy: ctx.user.displayName, reconciledAt: new Date().toISOString(), lineCount: targets.length }
    d.reconciliations.push(r)
    return r
  })
  await audit(ctx, 'RECONCILE', 'Bank reconciliation', `Reconciled bank ${input.bankCode} to statement dated ${input.statementDate} (${rec.lineCount} item(s))`, rec.id)
}

// ---------------------------------------------------------------- VAT returns

export async function finaliseVatReturn(ctx: BooksCtx, periodStart: string, periodEnd: string): Promise<void> {
  can(ctx, 'manage')
  if (!ctx.company.vatRegistered) throw new BooksError('This company is not VAT registered')
  if (periodEnd < periodStart) throw new BooksError('The period end is before its start')
  await assertOpen(ctx, periodEnd)
  const ret = changeBooks(ctx.company.id, (d) => {
    if (d.vatReturns.some((r) => r.periodEnd >= periodStart && r.periodStart <= periodEnd)) throw new BooksError('A VAT return already covers part of this period')
    const calc = computeVatReturn(d, ctx.company, periodEnd, periodStart)
    const output = sumPence(calc.entries.filter((e) => e.side === 'OUTPUT').map((e) => e.vat))
    const input = sumPence(calc.entries.filter((e) => e.side === 'INPUT').map((e) => e.vat))
    const vatOut = sysCode(d, SYSTEM.vatOutput)
    const vatIn = sysCode(d, SYSTEM.vatInput)
    const control = sysCode(d, SYSTEM.vatControl)
    const lines: TxnLine[] = [
      { accountCode: vatOut, debit: output > 0 ? output : 0, credit: output < 0 ? -output : 0 },
      { accountCode: vatIn, debit: input < 0 ? -input : 0, credit: input > 0 ? input : 0 }
    ]
    const box5 = calc.boxes[4]
    if (calc.scheme === 'FLAT_RATE') {
      // Flat rate: HMRC is paid the flat percentage; input VAT is not reclaimed and becomes a cost.
      const due = calc.boxes[0]
      lines.push({ accountCode: control, debit: 0, credit: due })
      if (input) lines.push({ accountCode: '6990', debit: input > 0 ? input : 0, credit: input < 0 ? -input : 0 })
      const diff = output - due
      lines.push({ accountCode: sysCode(d, SYSTEM.otherIncome), debit: diff < 0 ? -diff : 0, credit: diff > 0 ? diff : 0 })
    } else {
      lines.push({ accountCode: control, debit: box5 < 0 ? -box5 : 0, credit: box5 > 0 ? box5 : 0 })
    }
    const id = newId()
    const txn = post(d, ctx, { type: 'VAT_SETTLEMENT', date: periodEnd, reference: `VAT ${periodEnd}`, description: `VAT return ${periodStart} to ${periodEnd}`, lines, sourceId: id })
    for (const e of calc.entries) d.vatEntries.find((v) => v.id === e.id)!.returnId = id
    const r = { id, periodStart, periodEnd, scheme: calc.scheme, boxes: calc.boxes, settlementTxnId: txn.id, finalisedBy: ctx.user.displayName, finalisedAt: new Date().toISOString() }
    d.vatReturns.push(r)
    return r
  })
  await audit(ctx, 'FINALISE', 'VAT return', `Finalised VAT return ${periodStart} to ${periodEnd}: box 5 ${(ret.boxes[4] / 100).toFixed(2)}`, ret.id)
}

/** DEMO only: pretend to send a finalised return to HMRC and record a demo receipt. Nothing leaves the computer. */
export async function simulateVatSubmission(ctx: BooksCtx, returnId: string): Promise<string> {
  can(ctx, 'manage')
  const receipt = changeBooks(ctx.company.id, (d) => {
    const r = d.vatReturns.find((x) => x.id === returnId)
    if (!r) throw new BooksError('VAT return not found')
    if (r.submission) throw new BooksError('This return has already been submitted to the simulator')
    const code = `DEMO-VAT-${Date.now().toString(36).toUpperCase()}`
    r.submission = { receipt: code, submittedAt: new Date().toISOString() }
    return code
  })
  await audit(ctx, 'SUBMIT', 'VAT return', `DEMO submission of VAT return to the HMRC simulator, receipt ${receipt}`, returnId)
  return receipt
}

// ---------------------------------------------------------------- fixed assets

export async function addAsset(ctx: BooksCtx, a: Omit<FixedAsset, 'id' | 'runs' | 'disposal'>, purchaseFromBank?: string): Promise<void> {
  can(ctx, 'write')
  if (!a.name.trim()) throw new BooksError('Enter the asset description')
  if (!/^[A-Z0-9-]{2,12}$/i.test(a.code)) throw new BooksError('Asset reference: 2 to 12 letters, digits or dashes')
  if (a.cost <= 0) throw new BooksError('Enter the cost')
  if (a.residual < 0 || a.residual >= a.cost) throw new BooksError('Residual value must be less than the cost')
  if (a.method === 'STRAIGHT_LINE' && (!Number.isInteger(a.lifeMonths) || a.lifeMonths < 1 || a.lifeMonths > 600)) throw new BooksError('Useful life: 1 to 600 months')
  if (a.method === 'REDUCING_BALANCE' && (a.annualRateBp < 1 || a.annualRateBp > 10000)) throw new BooksError('Rate: more than 0% and up to 100%')
  if (purchaseFromBank) await assertOpen(ctx, a.acquiredDate)
  changeBooks(ctx.company.id, (d) => {
    requireAccount(d, a.costAccount)
    requireAccount(d, a.depreciationAccount)
    if (d.assets.some((x) => x.code.toUpperCase() === a.code.toUpperCase())) throw new BooksError(`Asset reference ${a.code} is already used`)
    const id = newId()
    d.assets.push({ ...a, code: a.code.toUpperCase(), name: a.name.trim(), id, runs: [] })
    if (purchaseFromBank) {
      post(d, ctx, {
        type: 'BANK_PAYMENT',
        date: a.acquiredDate,
        reference: a.code,
        description: `Purchase of ${a.name}`,
        lines: [
          { accountCode: a.costAccount, debit: a.cost, credit: 0 },
          { accountCode: purchaseFromBank, debit: 0, credit: a.cost }
        ],
        sourceId: id
      })
    }
  })
  await audit(ctx, 'CREATE', 'Fixed asset', `Added fixed asset ${a.code} ${a.name}`, a.code)
}

export function assetDepreciated(a: FixedAsset): Pence {
  return sumPence(a.runs.map((r) => r.amount))
}

export function depreciationFor(a: FixedAsset, month: string): Pence {
  const end = monthEnd(month)
  if (a.acquiredDate > end) return 0
  if (a.disposal && a.disposal.date < `${month}-01`) return 0
  if (a.runs.some((r) => r.month === month)) return 0
  const nbv = a.cost - assetDepreciated(a)
  const room = nbv - a.residual
  if (room <= 0) return 0
  const charge = a.method === 'STRAIGHT_LINE' ? Math.round((a.cost - a.residual) / a.lifeMonths) : applyBasisPoints(nbv, Math.round(a.annualRateBp / 12))
  return Math.min(Math.max(charge, 0), room)
}

export async function runDepreciation(ctx: BooksCtx, month: string): Promise<Pence> {
  can(ctx, 'write')
  if (!/^\d{4}-\d{2}$/.test(month)) throw new BooksError('Choose a month')
  const date = monthEnd(month)
  await assertOpen(ctx, date)
  const total = changeBooks(ctx.company.id, (d) => {
    const charges = d.assets.map((a) => ({ a, amount: depreciationFor(a, month) })).filter((x) => x.amount > 0)
    if (!charges.length) throw new BooksError(`There is no depreciation to post for ${month}: every asset has been depreciated for this month or is fully written down`)
    const sum = sumPence(charges.map((c) => c.amount))
    const lines: TxnLine[] = [{ accountCode: sysCode(d, SYSTEM.depreciation), debit: sum, credit: 0 }]
    for (const c of charges) lines.push({ accountCode: c.a.depreciationAccount, debit: 0, credit: c.amount, description: `${c.a.code} ${c.a.name}` })
    const txn = post(d, ctx, { type: 'DEPRECIATION', date, reference: `DEP ${month}`, description: `Depreciation for ${month}`, lines })
    for (const c of charges) d.assets.find((x) => x.id === c.a.id)!.runs.push({ month, amount: c.amount, txnId: txn.id })
    return sum
  })
  await audit(ctx, 'POST', 'Depreciation', `Posted depreciation for ${month}: ${(total / 100).toFixed(2)}`)
  return total
}

export async function disposeAsset(ctx: BooksCtx, assetId: string, date: string, proceeds: Pence, bankCode: string): Promise<void> {
  can(ctx, 'write')
  if (proceeds < 0) throw new BooksError('Proceeds cannot be negative')
  await assertOpen(ctx, date)
  const asset = changeBooks(ctx.company.id, (d) => {
    const a = d.assets.find((x) => x.id === assetId)
    if (!a) throw new BooksError('Asset not found')
    if (a.disposal) throw new BooksError('This asset has already been disposed of')
    if (date < a.acquiredDate) throw new BooksError('Disposal date is before the purchase date')
    if (proceeds && !bankAccounts(d).some((b) => b.code === bankCode)) throw new BooksError('Choose the bank account the money was paid into')
    const acc = assetDepreciated(a)
    const nbv = a.cost - acc
    const gainLoss = proceeds - nbv
    const lines: TxnLine[] = [
      { accountCode: a.costAccount, debit: 0, credit: a.cost },
      { accountCode: a.depreciationAccount, debit: acc, credit: 0 },
      { accountCode: bankCode || a.costAccount, debit: proceeds, credit: 0 },
      { accountCode: sysCode(d, SYSTEM.disposal), debit: gainLoss < 0 ? -gainLoss : 0, credit: gainLoss > 0 ? gainLoss : 0 }
    ]
    const txn = post(d, ctx, { type: 'ASSET_DISPOSAL', date, reference: a.code, description: `Disposal of ${a.code} ${a.name}`, lines, sourceId: a.id })
    a.disposal = { date, proceeds, txnId: txn.id }
    return a
  })
  await audit(ctx, 'DISPOSE', 'Fixed asset', `Disposed of fixed asset ${asset.code} for ${(proceeds / 100).toFixed(2)}`, asset.code)
}

// ---------------------------------------------------------------- accountant tools

/** Accrual (expense not yet billed) or prepayment (paid in advance), reversed automatically on a later date. */
export async function postAdjustment(
  ctx: BooksCtx,
  input: { kind: 'ACCRUAL' | 'PREPAYMENT'; date: string; reverseOn: string; accountCode: string; amount: Pence; description: string }
): Promise<void> {
  can(ctx, 'write')
  if (!Number.isInteger(input.amount) || input.amount <= 0) throw new BooksError('Enter an amount more than zero')
  if (!input.description.trim()) throw new BooksError('Enter a description')
  if (input.reverseOn <= input.date) throw new BooksError('The reversal date must be after the posting date')
  await assertOpen(ctx, input.date, input.reverseOn)
  changeBooks(ctx.company.id, (d) => {
    const balancing = sysCode(d, input.kind === 'ACCRUAL' ? SYSTEM.accruals : SYSTEM.prepayments)
    const expenseDebit = input.kind === 'ACCRUAL'
    const txn = post(d, ctx, {
      type: input.kind,
      date: input.date,
      reference: input.kind === 'ACCRUAL' ? 'ACCRUAL' : 'PREPAYMENT',
      description: input.description,
      lines: [
        { accountCode: input.accountCode, debit: expenseDebit ? input.amount : 0, credit: expenseDebit ? 0 : input.amount },
        { accountCode: balancing, debit: expenseDebit ? 0 : input.amount, credit: expenseDebit ? input.amount : 0 }
      ]
    })
    reverseInside(d, ctx, txn, input.reverseOn, input.kind)
  })
  await audit(ctx, 'POST', input.kind === 'ACCRUAL' ? 'Accrual' : 'Prepayment', `Posted ${input.kind.toLowerCase()} of ${(input.amount / 100).toFixed(2)} on ${input.date}, reversing ${input.reverseOn}`)
}

export async function setBudget(ctx: BooksCtx, accountCode: string, month: string, amount: Pence): Promise<void> {
  can(ctx, 'manage')
  changeBooks(ctx.company.id, (d) => {
    requireAccount(d, accountCode)
    d.budgets[accountCode] = { ...(d.budgets[accountCode] ?? {}), [month]: amount }
    if (!amount) delete d.budgets[accountCode][month]
  })
}

/** Close a financial year: move its profit or loss to retained earnings and lock all its periods. */
export async function runYearEnd(ctx: BooksCtx, yearId: string): Promise<void> {
  can(ctx, 'manage')
  const years = await api('company:financialYears', { companyId: ctx.company.id })
  const year = years.find((y) => y.id === yearId)
  if (!year) throw new BooksError('Financial year not found')
  const d0 = readBooks(ctx.company.id)
  if (d0.txns.some((t) => t.type === 'YEAR_END' && t.date === year.endDate && !t.reversedById)) throw new BooksError(`${year.label} has already been closed`)
  const earlier = years.find((y) => y.endDate < year.startDate && !d0.txns.some((t) => t.type === 'YEAR_END' && t.date === y.endDate))
  if (earlier && d0.txns.some((t) => t.date >= earlier.startDate && t.date <= earlier.endDate)) throw new BooksError(`Close ${earlier.label} first`)
  const lockedPeriods = year.periods.filter((p) => p.status === 'LOCKED')
  if (lockedPeriods.length === year.periods.length) throw new BooksError(`Every period of ${year.label} is already locked. Unlock the last period to post the year-end journal.`)
  await assertOpen(ctx, year.endDate)
  if (!years.some((y) => y.startDate > year.endDate)) await api('company:addFinancialYear', { companyId: ctx.company.id })

  const profit = changeBooks(ctx.company.id, (d) => {
    const plAccounts = d.accounts.filter((a) => a.type === 'INCOME' || a.type === 'EXPENSE')
    const lines: TxnLine[] = []
    let net = 0
    for (const acc of plAccounts) {
      const bal = accountBalance(d, acc.code, { from: year.startDate, to: year.endDate })
      if (!bal) continue
      lines.push({ accountCode: acc.code, debit: bal < 0 ? -bal : 0, credit: bal > 0 ? bal : 0 })
      net += bal
    }
    if (!lines.length) throw new BooksError(`${year.label} has no income or expense postings to close`)
    // net is debit-positive: a negative net (credits > debits) is a profit.
    lines.push({ accountCode: sysCode(d, SYSTEM.retained), debit: net > 0 ? net : 0, credit: net < 0 ? -net : 0 })
    post(d, ctx, { type: 'YEAR_END', date: year.endDate, reference: `YE ${year.label}`, description: `Year end: transfer ${year.label} result to retained earnings`, lines })
    return -net
  })
  for (const p of year.periods) {
    if (p.status === 'OPEN') await api('company:setPeriodLock', { periodId: p.id, locked: true })
  }
  await audit(ctx, 'YEAR_END', 'FinancialYear', `Closed ${year.label}: ${profit >= 0 ? 'profit' : 'loss'} of ${(Math.abs(profit) / 100).toFixed(2)} moved to retained earnings; all periods locked`, year.id)
}

// ---------------------------------------------------------------- training payroll

export async function saveEmployee(ctx: BooksCtx, e: Employee): Promise<void> {
  can(ctx, 'write')
  if (!e.name.trim()) throw new BooksError('Enter the employee name')
  if (!/^[A-Z0-9]{2,10}$/i.test(e.code)) throw new BooksError('Employee reference: 2 to 10 letters or digits')
  if (e.niNumber && !/^[A-CEGHJ-PR-TW-Z]{2}\d{6}[A-D]$/i.test(e.niNumber.replace(/\s/g, ''))) throw new BooksError('National Insurance number format: two letters, six digits, one letter A–D (e.g. QQ123456C)')
  if (e.annualSalary <= 0) throw new BooksError('Enter the annual salary')
  calculatePayslip(e, 1, []) // validates the tax code
  changeBooks(ctx.company.id, (d) => {
    const code = e.code.toUpperCase()
    if (d.employees.some((x) => x.code === code && x.id !== e.id)) throw new BooksError(`Employee reference ${code} is already used`)
    const clean = { ...e, code, name: e.name.trim(), niNumber: e.niNumber.replace(/\s/g, '').toUpperCase(), taxCode: e.taxCode.trim().toUpperCase() }
    if (e.id) Object.assign(d.employees.find((x) => x.id === e.id)!, clean)
    else d.employees.push({ ...clean, id: newId() })
  })
  await audit(ctx, e.id ? 'UPDATE' : 'CREATE', 'Employee', `${e.id ? 'Updated' : 'Added'} training employee ${e.code.toUpperCase()} ${e.name.trim()}`)
}

export async function runPayroll(ctx: BooksCtx, payDate: string, adjustments: Record<string, PayAdjustment> = {}): Promise<PayRun> {
  can(ctx, 'write')
  await assertOpen(ctx, payDate)
  const { taxYear, taxMonth } = taxPeriodFor(payDate)
  const run = changeBooks(ctx.company.id, (d) => {
    if (d.payRuns.some((r) => r.taxYear === taxYear && r.taxMonth === taxMonth)) throw new BooksError(`Tax month ${taxMonth} of ${taxYear} has already been paid`)
    const monthStart = taxMonthStart(taxYear, taxMonth)
    const employees = d.employees.filter((e) => e.active && e.startDate <= payDate && (!e.leaveDate || e.leaveDate >= monthStart))
    if (!employees.length) throw new BooksError('There are no active employees to pay')
    const payslips = employees.map((e) => {
      const previous = d.payRuns.filter((r) => r.taxYear === taxYear && r.taxMonth < taxMonth).flatMap((r) => r.payslips.filter((p) => p.employeeId === e.id))
      return calculatePayslip(e, taxMonth, previous, adjustments[e.id])
    })
    const t = (k: keyof (typeof payslips)[number]) => sumPence(payslips.map((p) => (p[k] as number | undefined) ?? 0))
    const loans = t('studentLoan') + t('postgradLoan')
    const recovered = t('smpRecovered')
    const hmrc = t('tax') + t('employeeNi') + t('employerNi') + loans - recovered
    const id = newId()
    const txn = post(d, ctx, {
      type: 'PAYROLL',
      date: payDate,
      reference: `PAY ${taxYear} M${taxMonth}`,
      description: `Training payroll ${taxYear} month ${taxMonth}`,
      lines: [
        { accountCode: sysCode(d, SYSTEM.grossWages), debit: t('gross'), credit: 0 },
        { accountCode: sysCode(d, SYSTEM.employerNi), debit: t('employerNi'), credit: 0 },
        { accountCode: sysCode(d, SYSTEM.employerPension), debit: t('employerPension'), credit: 0 },
        // HMRC is owed tax, NI and loan repayments less SMP recovered (can be a refund due in a quiet month).
        { accountCode: sysCode(d, SYSTEM.payeNi), debit: Math.max(0, -hmrc), credit: Math.max(0, hmrc) },
        // SMP recovered from HMRC reduces the cost of wages.
        { accountCode: sysCode(d, SYSTEM.grossWages), debit: 0, credit: recovered, description: 'SMP recovered from HMRC' },
        { accountCode: sysCode(d, SYSTEM.pension), debit: 0, credit: t('employeePension') + t('employerPension') },
        { accountCode: sysCode(d, SYSTEM.netWages), debit: 0, credit: t('net') }
      ],
      sourceId: id
    })
    const r: PayRun = { id, taxYear, taxMonth, payDate, payslips, txnId: txn.id }
    d.payRuns.push(r)
    return r
  })
  await audit(ctx, 'POST', 'Payroll', `Ran training payroll ${taxYear} month ${taxMonth} for ${run.payslips.length} employee(s)`, run.id)
  return run
}

/** DEMO only: simulate a Full Payment Submission (RTI) for a pay run. Nothing is sent to HMRC. */
export async function simulateRti(ctx: BooksCtx, payRunId: string): Promise<string> {
  can(ctx, 'write')
  const receipt = changeBooks(ctx.company.id, (d) => {
    const r = d.payRuns.find((x) => x.id === payRunId)
    if (!r) throw new BooksError('Pay run not found')
    if (r.rti) throw new BooksError('This pay run has already been submitted to the simulator')
    const code = `DEMO-FPS-${Date.now().toString(36).toUpperCase()}`
    r.rti = { receipt: code, submittedAt: new Date().toISOString() }
    return code
  })
  await audit(ctx, 'SUBMIT', 'Payroll', `DEMO RTI Full Payment Submission to the simulator, receipt ${receipt}`, payRunId)
  return receipt
}
