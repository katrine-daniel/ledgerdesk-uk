/** Starting chart of accounts and VAT codes for a new set of books (a general UK small-company layout). */
import type { Account, AccountGroup, AccountType, BooksData, Currency, InvoiceLayout, VatCode } from './types'

const a = (code: string, name: string, type: AccountType, group: AccountGroup, system?: string): Account => ({ code, name, type, group, system, active: true })

export const SYSTEM = {
  debtors: 'DEBTORS',
  creditors: 'CREDITORS',
  vatOutput: 'VAT_OUTPUT',
  vatInput: 'VAT_INPUT',
  vatControl: 'VAT_CONTROL',
  retained: 'RETAINED',
  suspense: 'SUSPENSE',
  payeNi: 'PAYE_NI',
  netWages: 'NET_WAGES',
  pension: 'PENSION',
  grossWages: 'GROSS_WAGES',
  employerNi: 'EMPLOYER_NI',
  employerPension: 'EMPLOYER_PENSION',
  depreciation: 'DEPRECIATION',
  accruals: 'ACCRUALS',
  prepayments: 'PREPAYMENTS',
  otherIncome: 'OTHER_INCOME',
  disposal: 'DISPOSAL',
  stock: 'STOCK',
  stockMovement: 'STOCK_MOVEMENT',
  closingStock: 'CLOSING_STOCK',
  fxGainLoss: 'FX_GAIN_LOSS'
} as const

export function defaultAccounts(): Account[] {
  return [
    a('0100', 'Office equipment – cost', 'ASSET', 'FIXED_ASSET'),
    a('0110', 'Office equipment – accumulated depreciation', 'ASSET', 'FIXED_ASSET'),
    a('0200', 'Motor vehicles – cost', 'ASSET', 'FIXED_ASSET'),
    a('0210', 'Motor vehicles – accumulated depreciation', 'ASSET', 'FIXED_ASSET'),
    a('0300', 'Plant and machinery – cost', 'ASSET', 'FIXED_ASSET'),
    a('0310', 'Plant and machinery – accumulated depreciation', 'ASSET', 'FIXED_ASSET'),
    a('1000', 'Stock', 'ASSET', 'CURRENT_ASSET', SYSTEM.stock),
    a('1050', 'Trade debtors (sales ledger control)', 'ASSET', 'CURRENT_ASSET', SYSTEM.debtors),
    a('1060', 'Prepayments', 'ASSET', 'CURRENT_ASSET', SYSTEM.prepayments),
    a('1070', 'Other debtors', 'ASSET', 'CURRENT_ASSET'),
    a('1200', 'Business current account', 'ASSET', 'BANK'),
    a('1210', 'Business savings account', 'ASSET', 'BANK'),
    a('1250', 'Petty cash', 'ASSET', 'BANK'),
    a('2000', 'Trade creditors (purchase ledger control)', 'LIABILITY', 'CURRENT_LIABILITY', SYSTEM.creditors),
    a('2050', 'Accruals', 'LIABILITY', 'CURRENT_LIABILITY', SYSTEM.accruals),
    a('2100', 'VAT on sales (output VAT)', 'LIABILITY', 'CURRENT_LIABILITY', SYSTEM.vatOutput),
    a('2110', 'VAT on purchases (input VAT)', 'LIABILITY', 'CURRENT_LIABILITY', SYSTEM.vatInput),
    a('2120', 'VAT due to HMRC', 'LIABILITY', 'CURRENT_LIABILITY', SYSTEM.vatControl),
    a('2200', 'PAYE and National Insurance due', 'LIABILITY', 'CURRENT_LIABILITY', SYSTEM.payeNi),
    a('2210', 'Net wages due', 'LIABILITY', 'CURRENT_LIABILITY', SYSTEM.netWages),
    a('2220', 'Pension contributions due', 'LIABILITY', 'CURRENT_LIABILITY', SYSTEM.pension),
    a('2300', 'Bank loan', 'LIABILITY', 'LONG_TERM_LIABILITY'),
    a('2400', "Directors' loan account", 'LIABILITY', 'CURRENT_LIABILITY'),
    a('3000', 'Share capital', 'EQUITY', 'EQUITY'),
    a('3100', 'Retained earnings', 'EQUITY', 'EQUITY', SYSTEM.retained),
    a('3200', 'Dividends', 'EQUITY', 'EQUITY'),
    a('4000', 'Sales – goods', 'INCOME', 'SALES'),
    a('4010', 'Sales – services', 'INCOME', 'SALES'),
    a('4100', 'Other income', 'INCOME', 'OTHER_INCOME', SYSTEM.otherIncome),
    a('4200', 'Bank interest received', 'INCOME', 'OTHER_INCOME'),
    a('5000', 'Purchases – goods for resale', 'EXPENSE', 'COST_OF_SALES'),
    a('5100', 'Carriage and delivery', 'EXPENSE', 'COST_OF_SALES'),
    a('5200', 'Opening stock', 'EXPENSE', 'COST_OF_SALES', SYSTEM.stockMovement),
    a('5201', 'Closing stock', 'EXPENSE', 'COST_OF_SALES', SYSTEM.closingStock),
    a('6000', 'Gross wages and salaries', 'EXPENSE', 'OVERHEAD', SYSTEM.grossWages),
    a('6010', "Employer's National Insurance", 'EXPENSE', 'OVERHEAD', SYSTEM.employerNi),
    a('6020', "Employer's pension contributions", 'EXPENSE', 'OVERHEAD', SYSTEM.employerPension),
    a('6100', 'Rent and rates', 'EXPENSE', 'OVERHEAD'),
    a('6110', 'Light and heat', 'EXPENSE', 'OVERHEAD'),
    a('6200', 'Stationery and postage', 'EXPENSE', 'OVERHEAD'),
    a('6210', 'Telephone and internet', 'EXPENSE', 'OVERHEAD'),
    a('6220', 'Software and subscriptions', 'EXPENSE', 'OVERHEAD'),
    a('6300', 'Motor expenses', 'EXPENSE', 'OVERHEAD'),
    a('6310', 'Travel and subsistence', 'EXPENSE', 'OVERHEAD'),
    a('6400', 'Advertising and marketing', 'EXPENSE', 'OVERHEAD'),
    a('6500', 'Accountancy and legal fees', 'EXPENSE', 'OVERHEAD'),
    a('6600', 'Insurance', 'EXPENSE', 'OVERHEAD'),
    a('6700', 'Repairs and maintenance', 'EXPENSE', 'OVERHEAD'),
    a('6800', 'Bank charges and interest', 'EXPENSE', 'OVERHEAD'),
    a('6900', 'Depreciation', 'EXPENSE', 'OVERHEAD', SYSTEM.depreciation),
    a('6910', 'Profit or loss on disposal of assets', 'EXPENSE', 'OVERHEAD', SYSTEM.disposal),
    a('6950', 'Bad debts written off', 'EXPENSE', 'OVERHEAD'),
    a('6960', 'Exchange rate gains and losses', 'EXPENSE', 'OVERHEAD', SYSTEM.fxGainLoss),
    a('6990', 'Sundry expenses', 'EXPENSE', 'OVERHEAD'),
    a('9999', 'Suspense', 'ASSET', 'CURRENT_ASSET', SYSTEM.suspense)
  ]
}

/** UK VAT rates. Standard 20% since 4 January 2011, reduced 5%. */
export function defaultVatCodes(): VatCode[] {
  return [
    { code: 'S', name: 'Standard rate', rates: [{ from: '2011-01-04', basisPoints: 2000 }], outsideScope: false },
    { code: 'R', name: 'Reduced rate', rates: [{ from: '2011-01-04', basisPoints: 500 }], outsideScope: false },
    { code: 'Z', name: 'Zero rated', rates: [{ from: '2011-01-04', basisPoints: 0 }], outsideScope: false },
    { code: 'E', name: 'Exempt', rates: [{ from: '2011-01-04', basisPoints: 0 }], outsideScope: false },
    { code: 'O', name: 'Outside the scope of VAT', rates: [{ from: '2011-01-04', basisPoints: 0 }], outsideScope: true },
    { code: 'RC', name: 'Domestic reverse charge (construction) 20%', rates: [{ from: '2021-03-01', basisPoints: 2000 }], outsideScope: false, reverseCharge: true }
  ]
}

export function emptyBooks(): BooksData {
  return {
    version: 1,
    accounts: defaultAccounts(),
    vatCodes: defaultVatCodes(),
    txns: [],
    vatEntries: [],
    contacts: [],
    items: [],
    allocations: [],
    statementLines: [],
    reconciliations: [],
    vatReturns: [],
    assets: [],
    budgets: {},
    employees: [],
    payRuns: [],
    products: [],
    stockMoves: [],
    orders: [],
    departments: [],
    recurring: [],
    reminders: [],
    vatSettings: { limitedCostTrader: 'AUTO' },
    invoiceLayout: defaultInvoiceLayout(),
    currencies: defaultCurrencies(),
    counters: {}
  }
}

/**
 * Bring books saved by an earlier version up to date: add any new lists and any new default
 * accounts (by code, never changing accounts the user already has), and mark system accounts.
 */
export function normaliseBooks(saved: Partial<BooksData>): BooksData {
  const d = { ...emptyBooks(), ...saved } as BooksData
  d.invoiceLayout = { ...defaultInvoiceLayout(), ...(saved.invoiceLayout ?? {}) }
  const byCode = new Map(d.accounts.map((acc) => [acc.code, acc]))
  for (const def of defaultAccounts()) {
    const existing = byCode.get(def.code)
    if (!existing) d.accounts.push(def)
    else if (def.system && !existing.system && !d.accounts.some((x) => x.system === def.system)) existing.system = def.system
  }
  // 5200 was one "movement" account before opening and closing stock were split (5200 / 5201).
  const s5200 = d.accounts.find((x) => x.code === '5200' && x.system === SYSTEM.stockMovement)
  if (s5200 && s5200.name === 'Opening and closing stock movement') s5200.name = 'Opening stock'
  d.accounts.sort((x, y) => x.code.localeCompare(y.code))
  for (const def of defaultVatCodes()) if (!d.vatCodes.some((v) => v.code === def.code)) d.vatCodes.push(def)
  return d
}

export function defaultInvoiceLayout(): InvoiceLayout {
  return { logoDataUrl: '', accentColour: '#1e3a5f', showDueDate: true, showRemittance: true, bankName: '', accountName: '', sortCode: '', accountNumber: '', paymentNote: 'Please quote the invoice number as your payment reference.', footerText: '' }
}

/** Training exchange rates (units per £1 × 10,000). Update them in Currencies before use. */
export function defaultCurrencies(): Currency[] {
  return [
    { code: 'EUR', name: 'Euro', rate: 11500, updated: '', active: true },
    { code: 'USD', name: 'US dollar', rate: 12700, updated: '', active: true }
  ]
}
