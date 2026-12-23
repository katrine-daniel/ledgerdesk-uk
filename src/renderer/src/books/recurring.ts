/**
 * Recurring entries: templates for sales invoices, supplier bills, bank payments and receipts and
 * journals that repeat weekly, monthly, quarterly or yearly. Nothing posts automatically: the
 * "Process recurring entries" screen lists what is due and posts it when you confirm.
 */
import { requireDepartment } from './departments'
import { parseIso, toIso } from '@shared/dates'
import { BooksError, changeBooks, newId } from './store'
import { addDays, assertOpen, audit, bankEntryInside, can, createItemInside, ITEM_INFO, journalInside, requireAccount, type BooksCtx } from './engine'
import type { BooksData, Frequency, RecurringEntry, RecurringKind } from './types'

export const RECURRING_LABEL: Record<RecurringKind, string> = {
  SI: 'Sales invoice',
  PI: 'Supplier bill',
  BANK_PAYMENT: 'Bank payment',
  BANK_RECEIPT: 'Bank receipt',
  JOURNAL: 'Journal'
}

export const FREQUENCY_LABEL: Record<Frequency, string> = { WEEKLY: 'Weekly', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', YEARLY: 'Yearly' }

/** Add whole months, keeping the day of the start date but never running past the end of a month (31 Jan → 28/29 Feb). */
export function addMonthsClamped(date: string, months: number): string {
  const { year, month, day } = parseIso(date)
  const total = year * 12 + (month - 1) + months
  const y = Math.floor(total / 12)
  const m = (total % 12) + 1
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return toIso(y, m, Math.min(day, last))
}

/** Date of the n-th posting (0 = the start date). Always measured from the start so dates never drift. */
export function occurrence(e: Pick<RecurringEntry, 'startDate' | 'frequency'>, n: number): string {
  switch (e.frequency) {
    case 'WEEKLY':
      return addDays(e.startDate, 7 * n)
    case 'MONTHLY':
      return addMonthsClamped(e.startDate, n)
    case 'QUARTERLY':
      return addMonthsClamped(e.startDate, 3 * n)
    case 'YEARLY':
      return addMonthsClamped(e.startDate, 12 * n)
  }
}

export function nextDue(e: RecurringEntry): string | null {
  const next = occurrence(e, e.postedCount)
  return e.endDate && next > e.endDate ? null : next
}

/** Postings due on or before a date, oldest first (several for one entry if it has been missed). */
export function dueOccurrences(d: BooksData, upTo: string): { entry: RecurringEntry; date: string; n: number }[] {
  const out: { entry: RecurringEntry; date: string; n: number }[] = []
  for (const e of d.recurring.filter((x) => x.active)) {
    for (let n = e.postedCount; n < e.postedCount + 60; n++) {
      const date = occurrence(e, n)
      if (date > upTo || (e.endDate && date > e.endDate)) break
      out.push({ entry: e, date, n })
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.entry.name.localeCompare(b.entry.name))
}

export type RecurringInput = Omit<RecurringEntry, 'id' | 'postedCount' | 'lastPostedDate' | 'createdAt' | 'active'> & { id?: string }

function validate(d: BooksData, e: RecurringInput): void {
  if (!e.name.trim()) throw new BooksError('Give the recurring entry a name, e.g. "Office rent"')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.startDate)) throw new BooksError('Enter the first date')
  if (e.endDate && e.endDate < e.startDate) throw new BooksError('The end date is before the start date')
  if (e.kind === 'SI' || e.kind === 'PI') {
    const contact = d.contacts.find((c) => c.id === e.contactId)
    if (!contact || contact.kind !== ITEM_INFO[e.kind].contact) throw new BooksError(`Choose a ${ITEM_INFO[e.kind].contact.toLowerCase()}`)
    if (!e.itemLines?.length) throw new BooksError('Add at least one line')
    for (const l of e.itemLines) {
      if (!l.description.trim()) throw new BooksError('Every line needs a description')
      if (!Number.isInteger(l.quantity) || l.quantity <= 0) throw new BooksError('Quantity must be more than zero')
      requireAccount(d, l.accountCode)
      requireDepartment(d, l.departmentCode)
    }
  } else if (e.kind === 'JOURNAL') {
    const lines = e.journalLines ?? []
    if (lines.filter((l) => l.debit || l.credit).length < 2) throw new BooksError('A journal needs at least two lines')
    const dr = lines.reduce((s, l) => s + l.debit, 0)
    const cr = lines.reduce((s, l) => s + l.credit, 0)
    if (dr !== cr) throw new BooksError(`The journal does not balance: debits ${(dr / 100).toFixed(2)}, credits ${(cr / 100).toFixed(2)}`)
    lines.forEach((l) => { requireAccount(d, l.accountCode); requireDepartment(d, l.departmentCode) })
  } else {
    if (!d.accounts.some((a) => a.code === e.bankCode && a.group === 'BANK')) throw new BooksError('Choose a bank account')
    if (!e.description.trim()) throw new BooksError('Enter who is paid or who pays')
    if (!e.bankLines?.some((l) => l.net > 0)) throw new BooksError('Enter at least one amount')
    e.bankLines.forEach((l) => { requireAccount(d, l.accountCode); requireDepartment(d, l.departmentCode) })
  }
}

export async function saveRecurring(ctx: BooksCtx, input: RecurringInput): Promise<RecurringEntry> {
  can(ctx, 'write')
  const saved = changeBooks(ctx.company.id, (d) => {
    validate(d, input)
    const clean = { ...input, name: input.name.trim(), endDate: input.endDate || undefined }
    if (input.id) {
      const e = d.recurring.find((x) => x.id === input.id)
      if (!e) throw new BooksError('Recurring entry not found')
      if (e.postedCount > 0 && (e.startDate !== clean.startDate || e.frequency !== clean.frequency)) {
        throw new BooksError('The start date and frequency cannot change once the entry has been posted. Set an end date and create a new entry instead.')
      }
      Object.assign(e, clean)
      return e
    }
    const e: RecurringEntry = { ...clean, id: newId(), postedCount: 0, active: true, createdAt: new Date().toISOString() }
    d.recurring.push(e)
    return e
  })
  await audit(ctx, input.id ? 'UPDATE' : 'CREATE', 'Recurring entry', `${input.id ? 'Updated' : 'Created'} recurring ${RECURRING_LABEL[saved.kind].toLowerCase()} "${saved.name}" (${FREQUENCY_LABEL[saved.frequency].toLowerCase()} from ${saved.startDate})`, saved.id)
  return saved
}

export async function setRecurringActive(ctx: BooksCtx, id: string, active: boolean): Promise<void> {
  can(ctx, 'write')
  const e = changeBooks(ctx.company.id, (d) => {
    const x = d.recurring.find((r) => r.id === id)
    if (!x) throw new BooksError('Recurring entry not found')
    x.active = active
    return x
  })
  await audit(ctx, 'UPDATE', 'Recurring entry', `${active ? 'Resumed' : 'Suspended'} recurring entry "${e.name}"`, id)
}

/** Post one occurrence inside a books change. */
function postOccurrence(d: BooksData, ctx: BooksCtx, e: RecurringEntry, date: string): string {
  const ref = e.reference || e.name
  switch (e.kind) {
    case 'SI':
    case 'PI': {
      const item = createItemInside(d, ctx, { kind: e.kind, contactId: e.contactId!, date, reference: ref, description: e.description || e.name, lines: (e.itemLines ?? []).map((l) => ({ ...l })) })
      return `${ITEM_INFO[e.kind].label} ${item.number}`
    }
    case 'BANK_PAYMENT':
    case 'BANK_RECEIPT': {
      const t = bankEntryInside(d, ctx, { kind: e.kind === 'BANK_RECEIPT' ? 'RECEIPT' : 'PAYMENT', bankCode: e.bankCode!, date, reference: ref, description: e.description, lines: (e.bankLines ?? []).map((l) => ({ ...l })) })
      return `Bank ${e.kind === 'BANK_RECEIPT' ? 'receipt' : 'payment'} ${t.number}`
    }
    case 'JOURNAL': {
      const t = journalInside(d, ctx, { date, reference: ref, description: e.description || e.name, lines: (e.journalLines ?? []).map((l) => ({ ...l })) })
      return `Journal ${t.number}`
    }
  }
}

/**
 * Post the chosen due occurrences ("entryId@date" keys), all or nothing. Each must be the next one
 * due for its entry, in order, so nothing is skipped or posted twice.
 */
export async function processRecurring(ctx: BooksCtx, keys: string[]): Promise<string[]> {
  can(ctx, 'write')
  if (!keys.length) throw new BooksError('Tick the entries to post')
  const wanted = keys.map((k) => {
    const [id, date] = k.split('@')
    return { id, date }
  })
  await assertOpen(ctx, ...new Set(wanted.map((w) => w.date)))
  const posted = changeBooks(ctx.company.id, (d) => {
    const done: string[] = []
    for (const w of [...wanted].sort((a, b) => a.date.localeCompare(b.date))) {
      const e = d.recurring.find((x) => x.id === w.id)
      if (!e || !e.active) throw new BooksError('A recurring entry was not found or is suspended')
      const due = nextDue(e)
      if (due !== w.date) throw new BooksError(`"${e.name}": the next posting due is ${due ?? 'none (finished)'}, not ${w.date}. Post earlier dates first.`)
      const what = postOccurrence(d, ctx, e, w.date)
      e.postedCount += 1
      e.lastPostedDate = w.date
      done.push(`${what} – ${e.name} (${w.date})`)
    }
    return done
  })
  for (const p of posted) await audit(ctx, 'POST', 'Recurring entry', `Posted recurring entry: ${p}`)
  return posted
}
