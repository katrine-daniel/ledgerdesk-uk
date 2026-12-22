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

export interface TxnLine {
  accountCode: string
  debit: Pence
  credit: Pence
  description?: string
  contactId?: string
  /** Bank reconciliation this line was reconciled in. */
  reconciliationId?: string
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
}

export interface Payslip {
  employeeId: string
  name: string
  taxCode: string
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
  counters: Record<string, number>
}
