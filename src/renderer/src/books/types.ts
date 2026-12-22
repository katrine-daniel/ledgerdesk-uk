/**
 * Data model of a company's books: chart of accounts, transactions, customer and supplier items,
 * bank statements, VAT returns, fixed assets, budgets and the training payroll.
 * Every amount is integer pence. Dates are ISO YYYY-MM-DD strings.
 */
import type { Pence } from '@shared/money'

export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE'
export type AccountGroup =
  | 'FIXED_ASSET'
  | 'CURRENT_ASSET'
  | 'BANK'
  | 'CURRENT_LIABILITY'
  | 'LONG_TERM_LIABILITY'
  | 'EQUITY'
  | 'SALES'
  | 'OTHER_INCOME'
  | 'COST_OF_SALES'
  | 'OVERHEAD'

export interface Account {
  code: string
  name: string
  type: AccountType
  group: AccountGroup
  /** Accounts the software posts to itself (control accounts, VAT, retained earnings). They cannot be deleted. */
  system?: string
  active: boolean
}

export interface VatRate {
  from: string
  basisPoints: number
}

export interface VatCode {
  code: string
  name: string
  /** Effective-dated rates; the latest rate starting on or before the transaction date applies. */
  rates: VatRate[]
  /** Outside the scope of VAT: not reported in any box. */
  outsideScope: boolean
  /** Domestic reverse charge (construction/CIS): the customer accounts for the VAT, not the supplier. */
  reverseCharge?: boolean
}

/** Books-level VAT scheme options (the scheme itself is in Company Details). */
export interface VatSettings {
  /** Flat Rate Scheme limited cost trader rule: work it out each return, or always / never apply 16.5%. */
  limitedCostTrader: 'AUTO' | 'YES' | 'NO'
}

export type TxnType =
  | 'JOURNAL'
  | 'SALES_INVOICE'
  | 'SALES_CREDIT'
  | 'CUSTOMER_RECEIPT'
  | 'CUSTOMER_REFUND'
  | 'PURCHASE_BILL'
  | 'PURCHASE_CREDIT'
  | 'SUPPLIER_PAYMENT'
  | 'SUPPLIER_REFUND'
  | 'BANK_PAYMENT'
  | 'BANK_RECEIPT'
  | 'BANK_TRANSFER'
  | 'VAT_SETTLEMENT'
  | 'DEPRECIATION'
  | 'ASSET_DISPOSAL'
  | 'PAYROLL'
  | 'ACCRUAL'
  | 'PREPAYMENT'
  | 'YEAR_END'
  | 'REVERSAL'
  | 'STOCK_JOURNAL'
  | 'OPENING_BALANCE'
  | 'BAD_DEBT_RELIEF'

export interface TxnLine {
  accountCode: string
  debit: Pence
  credit: Pence
  description?: string
  contactId?: string
  /** Bank reconciliation this line was reconciled in. */
  reconciliationId?: string
  /** Optional department / cost centre, used to analyse profit and loss. */
  departmentCode?: string
}

export interface Txn {
  id: string
  number: number
  type: TxnType
  date: string
  reference: string
  description: string
  lines: TxnLine[]
  /** The customer/supplier item, asset, pay run or return that created it. */
  sourceId?: string
  reversesId?: string
  reversedById?: string
  createdBy: string
  createdAt: string
}

/**
 * VAT reported on a transaction. Invoice-basis entries feed the standard and flat rate schemes;
 * cash-basis entries are created when money is allocated and feed the cash accounting scheme.
 */
export interface VatEntry {
  id: string
  date: string
  side: 'OUTPUT' | 'INPUT'
  code: string
  net: Pence
  vat: Pence
  basis: 'INVOICE' | 'CASH' | 'BOTH'
  txnId: string
  returnId?: string
}

export type ContactKind = 'CUSTOMER' | 'SUPPLIER'

export interface Contact {
  id: string
  kind: ContactKind
  code: string
  name: string
  contactName: string
  addressLine1: string
  addressLine2: string
  town: string
  postcode: string
  email: string
  phone: string
  vatNumber: string
  creditLimit: Pence
  paymentTermsDays: number
  defaultAccount: string
  defaultVatCode: string
  /** Trading currency; blank or GBP means sterling. */
  currency?: string
  active: boolean
  createdAt: string
}

/** SI sales invoice, SC sales credit, SR customer receipt, SF refund paid to a customer; P* the same for suppliers. */
export type ItemKind = 'SI' | 'SC' | 'SR' | 'SF' | 'PI' | 'PC' | 'PP' | 'PF'

export interface ItemLine {
  description: string
  /** Quantity in hundredths (150 = 1.5). */
  quantity: number
  unitPrice: Pence
  accountCode: string
  vatCode: string
  net: Pence
  vat: Pence
  /** Product sold or bought on this line, if one was picked. */
  productId?: string
  departmentCode?: string
}

export interface Item {
  id: string
  kind: ItemKind
  contactId: string
  number: string
  date: string
  dueDate: string
  reference: string
  description: string
  lines: ItemLine[]
  net: Pence
  vat: Pence
  gross: Pence
  /** Bank account used for receipts, payments and refunds. */
  bankCode?: string
  txnId: string
  voided?: boolean
  /** Unpaid invoice or bill brought forward by the opening balances wizard. */
  opening?: boolean
  /** Credit raised to claim VAT bad debt relief on an unpaid invoice (6+ months overdue). */
  badDebtRelief?: boolean
  /** Foreign currency details. The ledger amounts above are always in sterling. */
  fx?: ForeignAmounts
}

/** A currency other than sterling. `rate` is units of the currency per £1, times 10,000 (1.1500 = 11500). */
export interface Currency {
  code: string
  name: string
  rate: number
  updated: string
  active: boolean
}

export interface ForeignAmounts {
  currency: string
  /** Exchange rate used, units per £1 times 10,000. */
  rate: number
  /** In the currency's minor units (cents). */
  net: number
  vat: number
  gross: number
  /** Invoices and bills: line values in the currency. */
  lines?: { unitPrice: number; net: number; vat: number }[]
  /** Receipts and payments: the invoice or bill settled, and the exchange gain (+) or loss (−) in pence. */
  appliesTo?: string
  gainLoss?: number
}

export interface Allocation {
  id: string
  date: string
  /** The item that increases what is owed (invoice or refund for customers; bill or refund for suppliers). */
  chargeId: string
  /** The item that settles it (receipt or credit note for customers; payment or credit note for suppliers). */
  settlementId: string
  amount: Pence
  txnId?: string
}

export interface StatementLine {
  id: string
  bankCode: string
  date: string
  description: string
  /** Money in is positive, money out is negative. */
  amount: Pence
  source: 'CSV' | 'DEMO_FEED'
  matchedTxnId?: string
  importedAt: string
}

export interface Reconciliation {
  id: string
  bankCode: string
  statementDate: string
  statementBalance: Pence
  reconciledBy: string
  reconciledAt: string
  lineCount: number
}

export interface VatReturn {
  id: string
  periodStart: string
  periodEnd: string
  scheme: 'STANDARD' | 'CASH' | 'FLAT_RATE'
  boxes: [Pence, Pence, Pence, Pence, Pence, Pence, Pence, Pence, Pence]
  settlementTxnId: string
  finalisedBy: string
  finalisedAt: string
  submission?: { receipt: string; submittedAt: string }
}

export interface DepreciationRun {
  month: string
  amount: Pence
  txnId: string
}

export interface FixedAsset {
  id: string
  code: string
  name: string
  costAccount: string
  depreciationAccount: string
  cost: Pence
  residual: Pence
  acquiredDate: string
  method: 'STRAIGHT_LINE' | 'REDUCING_BALANCE'
  /** Straight line: useful life in months. */
  lifeMonths: number
  /** Reducing balance: annual rate in basis points. */
  annualRateBp: number
  runs: DepreciationRun[]
  disposal?: { date: string; proceeds: Pence; txnId: string }
}

export interface Employee {
  id: string
  code: string
  name: string
  niNumber: string
  taxCode: string
  annualSalary: Pence
  pensionOptIn: boolean
  startDate: string
  active: boolean
  studentLoanPlan?: StudentLoanPlan
  postgraduateLoan?: boolean
  /** Last day of employment; used for the P45. */
  leaveDate?: string
}

export type StudentLoanPlan = 'NONE' | 'PLAN1' | 'PLAN2' | 'PLAN4' | 'PLAN5'

export interface Payslip {
  employeeId: string
  name: string
  taxCode: string
  /** Salary for the month after any unpaid days (older payslips: absent, gross is all basic pay). */
  basicPay?: Pence
  ssp?: Pence
  smp?: Pence
  /** Share of SMP recovered from HMRC (reduces what is paid over). */
  smpRecovered?: Pence
  studentLoan?: Pence
  postgradLoan?: Pence
  gross: Pence
  tax: Pence
  employeeNi: Pence
  employerNi: Pence
  employeePension: Pence
  employerPension: Pence
  net: Pence
}

export interface PayRun {
  id: string
  taxYear: string
  taxMonth: number
  payDate: string
  payslips: Payslip[]
  txnId: string
  rti?: { receipt: string; submittedAt: string }
}

export type ProductType = 'STOCK' | 'NON_STOCK' | 'SERVICE'

export interface Product {
  id: string
  code: string
  description: string
  /** STOCK items have quantities tracked; NON_STOCK and SERVICE lines only fill in prices and accounts. */
  type: ProductType
  unit: string
  salesPrice: Pence
  costPrice: Pence
  vatCode: string
  salesAccount: string
  purchaseAccount: string
  /** Quantities are in hundredths (150 = 1.5). */
  reorderLevel: number
  reorderQuantity: number
  preferredSupplierId?: string
  active: boolean
  createdAt: string
}

export type StockMoveType = 'OPENING' | 'ADJ_IN' | 'ADJ_OUT' | 'SALE' | 'SALE_RETURN' | 'PURCHASE' | 'PURCHASE_RETURN' | 'GOODS_RECEIVED' | 'VOID'

/** A movement of stock in or out. Quantity in hundredths, positive = in; cost is the value change in pence. */
export interface StockMove {
  id: string
  seq: number
  productId: string
  date: string
  type: StockMoveType
  quantity: number
  cost: Pence
  reference: string
  reason: string
  /** Invoice, bill, goods received note or adjustment that caused it. */
  sourceId?: string
  reversed?: boolean
  createdBy: string
  createdAt: string
}

export type OrderKind = 'QUOTE' | 'SO' | 'PO'
export type OrderStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'PART_INVOICED' | 'PART_RECEIVED' | 'RECEIVED' | 'COMPLETED' | 'CANCELLED'

export interface OrderLine {
  productId?: string
  description: string
  /** Quantities in hundredths. */
  quantity: number
  unitPrice: Pence
  accountCode: string
  vatCode: string
  departmentCode?: string
  /** Quantity already invoiced (sales orders) or billed (purchase orders). */
  invoiced: number
  /** Quantity delivered into stock (purchase orders only). */
  received: number
}

export interface GoodsReceived {
  id: string
  number: string
  date: string
  lines: { lineIndex: number; quantity: number }[]
  createdBy: string
}

/** Quotation, sales order or purchase order. These never post to the ledgers; only the invoice or bill made from them does. */
export interface Order {
  id: string
  kind: OrderKind
  number: string
  contactId: string
  date: string
  /** Quote: valid until. Orders: delivery date. */
  dueDate: string
  reference: string
  notes: string
  lines: OrderLine[]
  status: OrderStatus
  /** Quote this sales order was made from, or the sales order a quote became. */
  fromId?: string
  toId?: string
  invoiceIds: string[]
  receipts: GoodsReceived[]
  createdBy: string
  createdAt: string
  updatedAt: string
}

export type RecurringKind = 'SI' | 'PI' | 'BANK_PAYMENT' | 'BANK_RECEIPT' | 'JOURNAL'
export type Frequency = 'WEEKLY' | 'MONTHLY' | 'QUARTERLY' | 'YEARLY'

/** A template that is posted again and again on a schedule (rent, subscriptions, monthly fees). */
export interface RecurringEntry {
  id: string
  kind: RecurringKind
  name: string
  frequency: Frequency
  startDate: string
  endDate?: string
  /** How many times it has been posted; the next due date is worked out from this and the start date. */
  postedCount: number
  lastPostedDate?: string
  active: boolean
  contactId?: string
  bankCode?: string
  reference: string
  description: string
  itemLines?: { productId?: string; description: string; quantity: number; unitPrice: Pence; accountCode: string; vatCode: string; departmentCode?: string }[]
  bankLines?: { accountCode: string; description: string; net: Pence; vatCode: string; departmentCode?: string }[]
  journalLines?: { accountCode: string; description?: string; debit: Pence; credit: Pence; departmentCode?: string }[]
  createdAt: string
}

/** A credit control reminder letter sent to a customer (1st, 2nd or final). Nothing is posted. */
export interface CreditReminder {
  id: string
  contactId: string
  level: 1 | 2 | 3
  date: string
  itemIds: string[]
  amount: Pence
  createdBy: string
  createdAt: string
}

/** Department or cost centre used to analyse income and costs (e.g. Retail, Online, Head office). */
export interface Department {
  code: string
  name: string
  active: boolean
}

/** How printed invoices, credit notes and statements look. */
export interface InvoiceLayout {
  /** A small image as a data: URL (PNG, JPEG or SVG). */
  logoDataUrl: string
  accentColour: string
  showDueDate: boolean
  showRemittance: boolean
  bankName: string
  accountName: string
  sortCode: string
  accountNumber: string
  paymentNote: string
  footerText: string
}

export interface BooksData {
  version: 1
  accounts: Account[]
  vatCodes: VatCode[]
  txns: Txn[]
  vatEntries: VatEntry[]
  contacts: Contact[]
  items: Item[]
  allocations: Allocation[]
  statementLines: StatementLine[]
  reconciliations: Reconciliation[]
  vatReturns: VatReturn[]
  assets: FixedAsset[]
  /** Budget per account per month (YYYY-MM), in pence, positive in the account's natural direction. */
  budgets: Record<string, Record<string, Pence>>
  employees: Employee[]
  payRuns: PayRun[]
  products: Product[]
  stockMoves: StockMove[]
  orders: Order[]
  departments: Department[]
  recurring: RecurringEntry[]
  reminders: CreditReminder[]
  vatSettings: VatSettings
  invoiceLayout: InvoiceLayout
  currencies: Currency[]
  counters: Record<string, number>
}
