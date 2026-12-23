import { CheckCircle2, Circle } from 'lucide-react'
import { BeginnerNote, PageHeader } from '../../components/ui'
import { useApp } from '../../state/app-state'
import { itemOutstanding } from '../../books/engine'
import { trialBalance } from '../../books/reports'
import type { BooksData } from '../../books/types'
import { NoCompany, useBooks } from '../../books/ui'
import type { PageId } from '../../lib/modules'

interface Task {
  title: string
  how: string
  page: PageId
  pageTitle: string
  done: (d: BooksData) => boolean
}

const live = (d: BooksData) => d.items.filter((i) => !i.voided)

/** Practice tasks, each checked against the entries actually made in the open company. */
const TASKS: Task[] = [
  { title: 'Add a customer', how: 'Customers → New customer. Give them 30-day terms.', page: 'customers', pageTitle: 'Customers', done: (d) => d.contacts.some((c) => c.kind === 'CUSTOMER') },
  { title: 'Add a supplier', how: 'Suppliers → New supplier.', page: 'suppliers', pageTitle: 'Suppliers', done: (d) => d.contacts.some((c) => c.kind === 'SUPPLIER') },
  { title: 'Raise a sales invoice with two lines', how: 'Sales & Invoicing → New invoice. Add a second line before posting.', page: 'sales', pageTitle: 'Sales & Invoicing', done: (d) => live(d).some((i) => i.kind === 'SI' && i.lines.length >= 2) },
  { title: 'Receive a payment and allocate it to an invoice', how: 'Sales & Invoicing → Receive payment, then Auto-allocate.', page: 'sales', pageTitle: 'Sales & Invoicing', done: (d) => d.allocations.some((a) => d.items.find((i) => i.id === a.settlementId)?.kind === 'SR') },
  { title: 'Issue a credit note and allocate it', how: 'Sales & Invoicing → New credit note, then Allocate it to the invoice.', page: 'sales', pageTitle: 'Sales & Invoicing', done: (d) => d.allocations.some((a) => d.items.find((i) => i.id === a.settlementId)?.kind === 'SC') },
  { title: 'Enter a supplier bill', how: "Purchases → Enter bill. Put the supplier's invoice number in Reference.", page: 'purchases', pageTitle: 'Purchases', done: (d) => live(d).some((i) => i.kind === 'PI') },
  { title: 'Pay a supplier bill in full', how: 'Purchases → Pay supplier and allocate the whole bill.', page: 'purchases', pageTitle: 'Purchases', done: (d) => live(d).some((i) => i.kind === 'PI' && itemOutstanding(d, i) === 0) },
  { title: 'Record a bank payment with VAT', how: 'Bank → Bank payment, e.g. stationery bought by card, VAT code S.', page: 'bank', pageTitle: 'Bank', done: (d) => d.txns.some((t) => t.type === 'BANK_PAYMENT' && !t.reversedById && d.vatEntries.some((v) => v.txnId === t.id && v.vat > 0)) },
  { title: 'Transfer money to petty cash', how: 'Bank → Transfer from the current account to 1250 Petty cash.', page: 'bank', pageTitle: 'Bank', done: (d) => d.txns.some((t) => t.type === 'BANK_TRANSFER' && t.lines.some((l) => l.accountCode === '1250' && l.debit > 0)) },
  { title: 'Reconcile a bank account', how: 'Bank → Reconcile. Enter the statement balance and tick items until the difference is 0.00.', page: 'bank', pageTitle: 'Bank', done: (d) => d.reconciliations.length > 0 },
  { title: 'Post a journal and then reverse it', how: 'Nominal Ledger → New journal; then Transactions, open it and Reverse.', page: 'nominal', pageTitle: 'Nominal Ledger', done: (d) => d.txns.some((t) => t.type === 'JOURNAL' && t.reversedById) },
  { title: 'Finalise a VAT return', how: 'VAT → VAT return → Finalise.', page: 'vat', pageTitle: 'VAT', done: (d) => d.vatReturns.length > 0 },
  { title: 'Add a fixed asset and post depreciation', how: 'Fixed Assets → Add asset, then Post depreciation for a month.', page: 'fixed-assets', pageTitle: 'Fixed Assets', done: (d) => d.assets.some((a) => a.runs.length > 0) },
  { title: 'Post an accrual', how: 'Accountant Tools → Accruals & prepayments.', page: 'accountant', pageTitle: 'Accountant Tools', done: (d) => d.txns.some((t) => t.type === 'ACCRUAL' && !t.reversesId) },
  { title: 'Run a training payroll', how: 'Payroll → add an employee, then Run payroll.', page: 'payroll', pageTitle: 'Payroll (Training)', done: (d) => d.payRuns.length > 0 },
  { title: 'Set up a stock product and record opening stock', how: 'Products → New product (type Stock item), then Stock adjustment → Opening stock.', page: 'products', pageTitle: 'Products', done: (d) => d.stockMoves.some((m) => m.type === 'OPENING') },
  { title: 'Sell a stock product on an invoice', how: 'Sales & Invoicing → New invoice, pick the product in the Product column.', page: 'sales', pageTitle: 'Sales & Invoicing', done: (d) => d.stockMoves.some((m) => m.type === 'SALE' && !m.reversed) },
  { title: 'Post a closing stock journal', how: 'Accountant Tools → Stock journal → choose the month end, check the value from Products and click Post closing stock. Then look at Reports → Profit and Loss: cost of sales shows opening stock + purchases − closing stock.', page: 'accountant', pageTitle: 'Accountant Tools', done: (d) => d.txns.some((t) => t.type === 'STOCK_JOURNAL' && t.reference === 'CLOSING STOCK') },
  { title: 'Convert a quotation into a sales order', how: 'Quotes & Sales Orders → New quotation, save, open it and Convert to sales order.', page: 'sales-orders', pageTitle: 'Quotes & Sales Orders', done: (d) => d.orders.some((o) => o.kind === 'SO' && o.fromId) },
  { title: 'Part-invoice a sales order', how: 'Open a sales order → Invoice… and reduce a quantity, so the order becomes part-invoiced.', page: 'sales-orders', pageTitle: 'Quotes & Sales Orders', done: (d) => d.orders.some((o) => o.kind === 'SO' && (o.status === 'PART_INVOICED' || (o.status === 'COMPLETED' && o.invoiceIds.length > 1))) },
  { title: 'Receive goods on a purchase order and bill it', how: 'Purchase Orders → New purchase order, Receive goods…, then Create bill….', page: 'purchase-orders', pageTitle: 'Purchase Orders', done: (d) => d.orders.some((o) => o.kind === 'PO' && o.receipts.length > 0 && o.invoiceIds.length > 0) },
  { title: 'Set up and post a recurring entry', how: 'Recurring Entries → New recurring entry (e.g. monthly rent bank payment), then Process recurring entries.', page: 'recurring', pageTitle: 'Recurring Entries', done: (d) => d.recurring.some((r) => r.postedCount > 0) },
  { title: 'Enter opening balances and clear suspense', how: 'Opening Balances: enter a nominal balance, a customer invoice, a supplier bill and a bank balance, then check suspense is zero.', page: 'opening-balances', pageTitle: 'Opening Balances', done: (d) => d.txns.some((t) => t.type === 'OPENING_BALANCE') && d.txns.filter((t) => t.type === 'OPENING_BALANCE' || t.type === 'REVERSAL').flatMap((t) => t.lines).length > 0 && d.txns.flatMap((t) => t.lines).filter((l) => l.accountCode === '9999').reduce((s, l) => s + l.debit - l.credit, 0) === 0 },
  { title: 'Send a reminder to an overdue customer', how: 'Post a sales invoice dated more than 30 days ago, then Credit Control → select the customer → 1st reminder… → Record as sent.', page: 'credit-control', pageTitle: 'Credit Control', done: (d) => d.reminders.length > 0 },
  { title: 'Tag a sale to a department', how: 'Nominal Ledger → Departments → New department, then post an invoice with that department on the line and run the Profit and Loss for it in Reports.', page: 'nominal', pageTitle: 'Nominal Ledger', done: (d) => d.txns.some((t) => t.lines.some((l) => l.departmentCode)) },
  { title: 'Post a reverse charge construction bill', how: 'Purchases → New bill with VAT code RC, then look at boxes 1 and 4 of the VAT return.', page: 'purchases', pageTitle: 'Purchases', done: (d) => d.items.some((i) => i.kind === 'PI' && i.lines.some((l) => l.vatCode === 'RC')) },
  { title: 'Claim VAT bad debt relief', how: 'Post a sales invoice dated over seven months ago, then VAT → Bad debt relief → Claim relief….', page: 'vat', pageTitle: 'VAT', done: (d) => d.items.some((i) => i.badDebtRelief) },
  { title: 'Pay a Scottish employee with a student loan', how: 'Payroll → Add employee with tax code S1257L and Plan 2, then Run payroll.', page: 'payroll', pageTitle: 'Payroll (Training)', done: (d) => d.payRuns.some((r) => r.payslips.some((p) => p.taxCode.startsWith('S') && (p.studentLoan ?? 0) > 0)) },
  { title: 'Print a training P60', how: 'Payroll → P45 and P60 → choose P60, an employee and the tax year, then Print.', page: 'payroll', pageTitle: 'Payroll (Training)', done: (d) => d.payRuns.length > 0 },
  { title: 'Import customers from a CSV file', how: 'Backup & Import → Import CSV → download the customer template, add two customers in a spreadsheet, save as CSV and import it.', page: 'backup-import', pageTitle: 'Backup & Import', done: (d) => d.contacts.some((c, i) => c.kind === 'CUSTOMER' && d.contacts.findIndex((x) => x.kind === 'CUSTOMER' && x.createdAt === c.createdAt) !== i) },
  { title: 'Design your invoice layout', how: 'Company → Invoice Layout → choose a colour, add a footer and save. Then open an invoice and click Print.', page: 'invoice-layout', pageTitle: 'Invoice Layout', done: (d) => d.invoiceLayout.footerText !== '' || d.invoiceLayout.accentColour !== '#1e3a5f' || d.invoiceLayout.logoDataUrl !== '' },
  { title: 'Sell in euros and record an exchange difference', how: 'Set a customer\'s currency to EUR, raise an invoice in euros, then Currencies → Foreign invoices → Record receipt at a different rate.', page: 'currencies', pageTitle: 'Currencies', done: (d) => d.items.some((i) => !i.voided && !!i.fx?.gainLoss) },
  { title: 'Check the trial balance balances', how: 'Reports → Trial Balance. Debits must equal credits (and there must be entries).', page: 'reports', pageTitle: 'Reports', done: (d) => { const tb = trialBalance(d, '9999-12-31'); return tb.rows.length > 0 && tb.debit === tb.credit } }
]

export function PracticePage() {
  const { data } = useBooks()
  const { openTab } = useApp()
  if (!data) return <NoCompany />
  const done = TASKS.filter((t) => t.done(data)).length
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Practice Mode" subtitle="Bookkeeping tasks checked against your real entries in the open company" />
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        <BeginnerNote>
          Work through these tasks in the training company. Each tick is decided by looking at what you have actually posted, not by clicking a button here. Use Settings → Reset training company to start again from a clean set of books.
        </BeginnerNote>
        <div className="panel p-3">
          <div className="mb-1 text-[13px] font-semibold">{done} of {TASKS.length} tasks complete</div>
          <div className="h-2 w-full bg-slate-200"><div className="h-2 bg-accent-600" style={{ width: `${(done / TASKS.length) * 100}%` }} /></div>
        </div>
        <div className="panel divide-y divide-slate-200">
          {TASKS.map((t, i) => {
            const ok = t.done(data)
            return (
              <div key={i} className="flex items-center gap-3 px-3 py-2">
                {ok ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600" /> : <Circle size={18} className="shrink-0 text-slate-400" />}
                <div className="flex-1">
                  <div className={`text-[13px] font-semibold ${ok ? 'text-slate-500' : 'text-navy-900'}`}>{i + 1}. {t.title}</div>
                  <div className="text-[12px] text-slate-600">{t.how}</div>
                </div>
                <button className="btn" onClick={() => openTab(t.page, t.pageTitle)}>Open {t.pageTitle}</button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
