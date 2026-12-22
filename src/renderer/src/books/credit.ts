/**
 * Credit control: which customers are overdue and by how long, reminder letters (1st, 2nd, final)
 * and statements. Nothing here posts to the ledgers; reminders are recorded and audited.
 */
import { sumPence, type Pence } from '@shared/money'
import { BooksError, changeBooks, newId } from './store'
import { audit, can, contactBalance, ITEM_INFO, itemOutstanding, type BooksCtx } from './engine'
import type { BooksData, Contact, CreditReminder, Item } from './types'

export const REMINDER_LABEL: Record<1 | 2 | 3, string> = { 1: '1st reminder', 2: '2nd reminder', 3: 'Final reminder' }
/** Days to wait after a reminder before the next one is suggested. */
export const REMINDER_GAP_DAYS = 14

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export interface OverdueItem {
  item: Item
  outstanding: Pence
  daysOverdue: number
}

export interface OverdueAccount {
  contact: Contact
  balance: Pence
  overdue: Pence
  /** Payments and credit notes not yet matched to an invoice. */
  unallocated: Pence
  oldestDays: number
  items: OverdueItem[]
  lastReminder?: CreditReminder
  /** Suggested next letter, or null if a reminder was sent recently or a final one has gone. */
  suggested: 1 | 2 | 3 | null
  overLimit: boolean
}

export function overdueItems(d: BooksData, contactId: string, asAt: string): OverdueItem[] {
  return d.items
    .filter((i) => i.contactId === contactId && ITEM_INFO[i.kind].charge && !i.voided && i.date <= asAt && i.dueDate < asAt)
    .map((item) => ({ item, outstanding: itemOutstanding(d, item), daysOverdue: daysBetween(item.dueDate, asAt) }))
    .filter((x) => x.outstanding > 0)
    .sort((a, b) => b.daysOverdue - a.daysOverdue)
}

export function lastReminder(d: BooksData, contactId: string): CreditReminder | undefined {
  return d.reminders.filter((r) => r.contactId === contactId).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))[0]
}

export function suggestedLevel(last: CreditReminder | undefined, asAt: string, overdueIds: string[]): 1 | 2 | 3 | null {
  // A reminder only counts if it covered something still overdue; once those are paid, start again at 1st.
  if (!last || !last.itemIds.some((id) => overdueIds.includes(id))) return 1
  if (daysBetween(last.date, asAt) < REMINDER_GAP_DAYS) return null
  return last.level >= 3 ? null : ((last.level + 1) as 2 | 3)
}

/** Customers with overdue invoices, worst first. */
export function overdueAccounts(d: BooksData, asAt: string): OverdueAccount[] {
  const out: OverdueAccount[] = []
  for (const contact of d.contacts.filter((c) => c.kind === 'CUSTOMER')) {
    const items = overdueItems(d, contact.id, asAt)
    if (!items.length) continue
    const balance = contactBalance(d, contact.id, asAt)
    const unallocated = sumPence(d.items.filter((i) => i.contactId === contact.id && !ITEM_INFO[i.kind].charge && !i.voided && i.date <= asAt).map((i) => itemOutstanding(d, i)))
    const last = lastReminder(d, contact.id)
    out.push({
      contact,
      balance,
      overdue: sumPence(items.map((x) => x.outstanding)),
      unallocated,
      oldestDays: items[0].daysOverdue,
      items,
      lastReminder: last,
      suggested: suggestedLevel(last, asAt, items.map((x) => x.item.id)),
      overLimit: contact.creditLimit > 0 && balance > contact.creditLimit
    })
  }
  return out.sort((a, b) => b.oldestDays - a.oldestDays || b.overdue - a.overdue)
}

export async function recordReminder(ctx: BooksCtx, contactId: string, level: 1 | 2 | 3, date: string): Promise<CreditReminder> {
  can(ctx, 'write')
  const r = changeBooks(ctx.company.id, (d) => {
    const contact = d.contacts.find((c) => c.id === contactId && c.kind === 'CUSTOMER')
    if (!contact) throw new BooksError('Customer not found')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new BooksError('Enter the letter date')
    const items = overdueItems(d, contactId, date)
    if (!items.length) throw new BooksError(`${contact.name} has nothing overdue on ${date}`)
    const reminder: CreditReminder = {
      id: newId(),
      contactId,
      level,
      date,
      itemIds: items.map((x) => x.item.id),
      amount: sumPence(items.map((x) => x.outstanding)),
      createdBy: ctx.user.displayName,
      createdAt: new Date().toISOString()
    }
    d.reminders.push(reminder)
    return { reminder, name: contact.name }
  })
  await audit(ctx, 'CREATE', 'Credit control', `Sent ${REMINDER_LABEL[level].toLowerCase()} to ${r.name} for ${(r.reminder.amount / 100).toFixed(2)} overdue`, r.reminder.id)
  return r.reminder
}

/** Standard UK letter wording for each reminder level (training example text). */
export function reminderWording(level: 1 | 2 | 3, companyName: string): { subject: string; body: string[] } {
  if (level === 1)
    return {
      subject: 'Payment reminder',
      body: [
        'We notice that the invoices listed below are now past their due date. This may simply be an oversight, so we would be grateful if you could arrange payment at your earliest convenience.',
        'If you have already made payment, please accept our thanks and disregard this letter.'
      ]
    }
  if (level === 2)
    return {
      subject: 'Second reminder: overdue account',
      body: [
        'We wrote to you recently about the overdue invoices listed below, which remain unpaid. Please arrange payment within 7 days of the date of this letter.',
        'If there is a problem with any of these invoices, please contact us straight away so that we can resolve it.'
      ]
    }
  return {
    subject: 'Final reminder before further action',
    body: [
      'Despite our previous reminders, the invoices listed below are still unpaid. Unless payment in full is received within 7 days of the date of this letter, we may suspend further credit and take further steps to recover the debt, which may include claiming statutory interest and compensation under the Late Payment of Commercial Debts (Interest) Act 1998.',
      `Please contact ${companyName} immediately if you wish to discuss this account.`
    ]
  }
}
