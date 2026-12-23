/** Plain-English explanations used by tooltips, info icons and the Help glossary. */
export interface HelpTopic {
  term: string
  what: string
  why?: string
  when?: string
  example?: string
  after?: string
}

export const GLOSSARY: Record<string, HelpTopic> = {
  company: {
    term: 'Company',
    what: 'A separate set of accounts for one business. Each company has its own customers, suppliers, ledgers and reports.',
    why: 'Bookkeepers and accountants often look after several businesses, and their figures must never mix.',
    example: 'Daniel Office Supplies Ltd is the fictional training company included with LedgerDesk.'
  },
  companyNumber: {
    term: 'Company registration number',
    what: 'The number Companies House gives a limited company when it is incorporated.',
    why: 'It must appear on invoices and letters of a limited company.',
    example: '8 digits such as 09876543, or 2 letters + 6 digits for Scotland (SC123456).'
  },
  vatRegistered: {
    term: 'VAT registered',
    what: 'Whether the business is registered with HMRC for Value Added Tax.',
    why: 'A VAT-registered business charges VAT on its sales and can reclaim VAT on its purchases.',
    when: 'Registration is compulsory once VAT-taxable turnover goes over the registration threshold.',
    after: 'When ticked, LedgerDesk will add VAT to invoices and prepare VAT returns for this company.'
  },
  vatNumber: {
    term: 'VAT registration number',
    what: 'The 9-digit number HMRC gives a VAT-registered business, usually written with a GB prefix.',
    why: 'It must be shown on VAT invoices. LedgerDesk checks it with the HMRC check-digit rule.',
    example: 'GB555 9876 21 (fictional).'
  },
  vatScheme: {
    term: 'VAT scheme',
    what: 'The method the business uses to work out the VAT it pays to HMRC.',
    example:
      'Standard (invoice) accounting: VAT is due when invoices are issued. Cash accounting: VAT is due when money is received or paid. Flat Rate: a fixed percentage of gross turnover is paid.'
  },
  vatReturnFrequency: {
    term: 'VAT return frequency',
    what: 'How often VAT returns are sent to HMRC.',
    example: 'Most businesses file quarterly. The Annual Accounting Scheme uses one return a year.'
  },
  flatRate: {
    term: 'Flat rate percentage',
    what: 'Under the Flat Rate Scheme, the percentage of VAT-inclusive turnover paid to HMRC. It depends on the trade sector.',
    example: '16.5% for a limited cost trader.'
  },
  financialYear: {
    term: 'Financial year',
    what: 'The 12-month period the business prepares its annual accounts for. It does not have to match the calendar year.',
    example: 'Many UK companies use 1 April to 31 March, matching the tax year.',
    after: 'LedgerDesk splits each financial year into 12 monthly accounting periods.'
  },
  accountingPeriod: {
    term: 'Accounting period',
    what: 'One month within the financial year. Transactions are dated into a period and reports can be run by period.',
    why: 'Working in periods lets you close off and check each month (month-end).'
  },
  periodLock: {
    term: 'Period locking',
    what: 'Locking a period stops any transaction from being posted with a date inside it.',
    why: 'Once a month has been reconciled, reported or included in a VAT return, its figures should not change.',
    when: 'Lock a period after month-end checks. Periods are locked in date order.',
    after: 'Corrections must then be made in an open period, which keeps a clear audit trail.'
  },
  booksStartDate: {
    term: 'Books start date',
    what: 'The first date LedgerDesk will hold transactions for this company.',
    why: 'Balances before this date are entered as opening balances instead of individual transactions.',
    example: 'A company moving to LedgerDesk on 1 April 2026 enters its balances as at 31 March 2026.'
  },
  baseCurrency: {
    term: 'Base currency',
    what: 'The currency the accounts are kept in. All reports are produced in this currency.',
    example: 'Pound sterling (GBP) for UK businesses.'
  },
  auditTrail: {
    term: 'Audit trail',
    what: 'A permanent record of who did what and when in the accounts.',
    why: 'It proves how figures were produced and makes errors and changes traceable.'
  },
  beginnerMode: {
    term: 'Beginner Mode',
    what: 'Shows extra explanations, examples and guidance beside screens and forms.',
    after: 'Turn it off for a compact layout once you are comfortable with the software.'
  },
  userRole: {
    term: 'User role',
    what: 'Controls what a user may do. Administrators can do everything, including managing users. Accountants can do everything except manage users. Bookkeepers can work in all the ledgers and bank but cannot change settings, lock periods, run the year end or manage users. Read-only users can only view screens and run reports.',
    why: 'Giving each person only the access they need (segregation of duties) reduces mistakes and fraud, and the Audit Trail shows who posted each entry.',
    example: 'Switch user from the menu at the top right. Users can have an optional PIN; this training app has no passwords.'
  },
  nominalCode: {
    term: 'Nominal code',
    what: 'An account number used to classify financial transactions.',
    example: '4000 may represent Sales Revenue.'
  },
  debtors: { term: 'Debtors', what: 'Customers who owe money to the business because they have received goods or services but have not paid yet.' },
  creditors: { term: 'Creditors', what: 'Suppliers the business owes money to.' },
  reconciliation: {
    term: 'Reconciliation',
    what: 'Comparing transactions recorded in your accounting software against your bank statement to check that they match.'
  },
  vatControl: { term: 'VAT Control Account', what: 'An account that tracks VAT collected from customers and VAT paid to suppliers.' },
  trialBalance: {
    term: 'Trial Balance',
    what: 'A report showing the debit and credit balances of nominal accounts. Total debits should equal total credits.'
  },
  doubleEntry: {
    term: 'Double-entry',
    what: 'Every transaction is recorded in at least two accounts: a debit in one and an equal credit in another.',
    example: 'A £1,200 customer payment: Debit Bank £1,200, Credit Trade Debtors £1,200.'
  },
  product: {
    term: 'Product record',
    what: 'A thing the business sells or buys, set up once with its code, description, prices, VAT code and nominal accounts.',
    why: 'Picking a product on an invoice fills in the details and, for stock items, keeps the stock count right.',
    example: 'CHAIR-01 Ergonomic office chair, sells at £150.00 + VAT, costs £85.00.'
  },
  stockItem: {
    term: 'Stock item',
    what: 'A product whose quantity is counted. Sales take it out of stock and purchases or goods received put it in. Non-stock items and services are not counted.',
    example: 'Office chairs are stock items; delivery charges and installation are services.'
  },
  averageCost: {
    term: 'Average cost (AVCO)',
    what: 'A way of valuing stock: the cost of everything in stock divided by the quantity. Each new delivery re-calculates the average, and items sold are costed at it.',
    example: '10 chairs at £80 and 10 at £90 give an average of £85; selling 5 takes £425 out of the stock value.'
  },
  reorderLevel: {
    term: 'Re-order level',
    what: 'The stock quantity at which you want to order more. Products at or below it appear on the Low stock report.'
  },
  stockValuation: {
    term: 'Stock valuation',
    what: 'The value of the goods still held at a date. It appears on the balance sheet as a current asset (1000 Stock) and reduces cost of sales.',
    when: 'Post it at each month or year end, after a stock take.'
  },
  stockAdjustment: {
    term: 'Stock adjustment',
    what: 'A change to stock quantities that is not a sale or purchase, such as opening stock, a stock-take correction, damage or loss. A reason must be recorded.'
  },
  quotation: {
    term: 'Quotation',
    what: 'A written price offer to a customer for goods or services. It does not post to the accounts and is not a VAT invoice.',
    after: 'If the customer accepts, convert it into a sales order and then invoice it.'
  },
  salesOrder: {
    term: 'Sales order',
    what: 'A record of what a customer has agreed to buy. Nothing is posted until it is invoiced. An order can be invoiced in parts (part-invoiced) until it is completed.'
  },
  purchaseOrder: {
    term: 'Purchase order (PO)',
    what: 'A document sent to a supplier asking them to deliver goods or services at an agreed price. It does not post to the accounts.',
    after: 'Record a goods received note when the goods arrive, then turn the order into a supplier bill.'
  },
  goodsReceived: {
    term: 'Goods received note (GRN)',
    what: 'A record of the goods actually delivered against a purchase order. Stock items come into stock at the order price; the ledger is only posted when the supplier bill is entered.'
  },
  recurringEntry: {
    term: 'Recurring entry',
    what: 'A template for a transaction that repeats on a schedule, such as monthly rent or a yearly insurance premium. It is posted from Process recurring entries when it falls due.',
    why: 'It saves re-typing the same entry every month and makes sure none is forgotten.'
  },
  openingBalance: {
    term: 'Opening balance',
    what: 'A balance brought forward from the previous accounting system on the day the new books start: assets, liabilities, capital, unpaid customer invoices, unpaid supplier bills and bank balances.',
    why: 'Without them the balance sheet, aged debtors and creditors and bank reconciliation would all be wrong from day one.',
    after: 'Each is posted against the suspense account; when all are in, suspense is zero and the trial balance balances.'
  },
  suspenseAccount: {
    term: 'Suspense account',
    what: 'A temporary holding account (9999) for amounts whose proper place is not yet known, and the other side of every opening balance.',
    when: 'It should be cleared to zero once the opening balances are complete or the unknown item is identified.'
  },
  creditControl: {
    term: 'Credit control',
    what: 'Managing the money customers owe: checking who is overdue, sending reminders and statements, and deciding whether to stop further credit.',
    why: 'Unpaid invoices are profit without cash. Chasing promptly is the cheapest way to improve cash flow.'
  },
  reminderLetter: {
    term: 'Reminder letter',
    what: 'A letter asking a customer to pay overdue invoices. Usually a polite 1st reminder, a firmer 2nd reminder and a final reminder that warns of further action such as statutory late payment interest.'
  },
  customerStatement: {
    term: 'Customer statement',
    what: "A summary of a customer's account for a period: balance brought forward, invoices, credit notes and payments, the balance now owed and how much of it is overdue."
  },
  daysOverdue: {
    term: 'Days overdue',
    what: 'How many days have passed since an invoice\'s due date (invoice date plus the customer\'s payment terms) without it being paid.'
  },
  department: {
    term: 'Department (cost centre)',
    what: 'An optional label on a transaction line showing which part of the business it belongs to, for example Retail or Online.',
    why: 'It lets you run the Profit and Loss for each department and see which parts of the business make money.',
    example: 'Sales of £1,000 tagged RETAIL and £600 tagged ONLINE show up separately when the P&L is filtered by department.'
  },
  limitedCostTrader: {
    term: 'Limited cost trader (Flat Rate Scheme)',
    what: 'A flat rate business whose spending on goods is less than 2% of its VAT-inclusive turnover, or less than £1,000 a year. It must use the 16.5% flat rate instead of its trade sector rate.',
    why: 'The rule stops businesses with almost no costs (often services) gaining from a low flat rate.',
    example: 'Turnover £12,000 in a quarter, goods bought £150: under both 2% (£240) and £250 for the quarter, so 16.5% applies.'
  },
  reverseCharge: {
    term: 'Domestic reverse charge (construction)',
    what: 'For most building and construction services under the Construction Industry Scheme (CIS), the customer accounts for the VAT instead of the supplier. The supplier invoices without VAT; the customer puts the VAT in both box 1 and box 4 of its own return.',
    when: 'Use VAT code RC on the invoice or bill. Not for end users or for the Flat Rate Scheme in this app.'
  },
  badDebtRelief: {
    term: 'VAT bad debt relief',
    what: 'Reclaiming the output VAT already paid to HMRC on a sales invoice the customer has not paid, once it is more than six months past its due date and has been written off.',
    after: 'The VAT is claimed in box 4. If the customer later pays, the VAT must be repaid.'
  },
  cashAccounting: {
    term: 'Cash accounting scheme',
    what: 'A VAT scheme where VAT is accounted for when money is received from customers and paid to suppliers, instead of on invoice dates. Available to businesses with taxable turnover up to £1.35 million.',
    why: 'It helps cash flow: you do not pay HMRC VAT on sales until the customer has paid you.'
  },
  taxCode: {
    term: 'Tax code',
    what: 'The code HMRC gives each employee that tells the employer how much tax-free pay to allow. 1257L means £12,579 a year tax-free. An S prefix means Scottish rates and bands, C means Welsh. BR, D0 and D1 tax all pay at one rate; K codes add to taxable pay; M1 or W1 means non-cumulative.'
  },
  studentLoan: {
    term: 'Student and postgraduate loans',
    what: 'Repayments taken through payroll: 9% of pay above the plan threshold (Plan 1, 2, 4 or 5) and 6% above the postgraduate threshold, rounded down to whole pounds and paid to HMRC with PAYE.'
  },
  ssp: {
    term: 'Statutory Sick Pay (SSP)',
    what: 'The minimum sick pay employers must pay employees who are off sick for at least four days in a row and earn at least the lower earnings limit. Nothing is paid for the first three waiting days.'
  },
  smp: {
    term: 'Statutory Maternity Pay (SMP)',
    what: 'Paid for up to 39 weeks: 90% of average weekly earnings for the first six weeks, then the standard weekly rate (or 90% if lower). Most employers recover 92% from HMRC by paying less PAYE.'
  },
  p60: {
    term: 'P60',
    what: "The end of year certificate every employee still employed on 5 April receives, showing the year's pay, tax, NI and student loan deductions in that job."
  },
  p45: {
    term: 'P45',
    what: 'The form given to an employee who leaves, showing their tax code, pay and tax to date. The new employer uses it so the right tax continues to be taken.'
  },
  backup: {
    term: 'Backup and restore',
    what: 'A backup is a copy of all the books saved as a file. Restoring a backup replaces the current books with the copy, so take backups regularly (at least every month end) and before risky changes such as the year end.'
  },
  csvImport: {
    term: 'CSV import',
    what: 'A CSV (comma-separated values) file is a plain spreadsheet that almost any program can save. Importing one adds many customers, suppliers or products at once instead of typing each record.'
  },
  invoiceLayout: {
    term: 'Invoice layout',
    what: 'The design used for printed invoices and credit notes: logo, colour, bank details for payment and footer. A VAT invoice must show the supplier\'s name, address and VAT number, an invoice number, the date, the customer, a description of each item, VAT rates and the VAT total.'
  },
  foreignCurrency: {
    term: 'Foreign currency and exchange rates',
    what: 'The books are kept in pounds sterling (the base currency). An invoice in euros or dollars is converted at the exchange rate on its date. The rate is how many units of the currency £1 buys, for example 1.15 euros.'
  },
  exchangeGainLoss: {
    term: 'Exchange gain or loss',
    what: 'The difference in pounds when a foreign invoice or bill is paid at a different exchange rate from the one it was booked at. Receiving more pounds than booked, or paying fewer, is a gain; the opposite is a loss. It is shown in the profit and loss account.'
  },
  closingStock: {
    term: 'Closing stock',
    what: 'The value of goods still held at the end of a period, found by a stock take or the stock valuation. It is posted Dr 1000 Stock / Cr 5201 Closing stock, so it shows as an asset on the balance sheet and reduces cost of sales.',
    example: 'Bought £10,000 of chairs, £3,000 still in the warehouse at 31/03: closing stock £3,000, so only £7,000 is cost of sales.'
  },
  openingStock: {
    term: 'Opening stock',
    what: 'The closing stock of the previous period carried forward. On the first day of the new period it is moved out of 1000 Stock into 5200 Opening stock (Dr 5200 / Cr 1000), because those goods will be sold, and so become a cost, during the new period.'
  },
  periodicStock: {
    term: 'Periodic stock',
    what: 'A way of accounting for stock where purchases are charged to cost of sales when bought and the stock figure is only updated at period ends by a closing stock journal. It is how Sage 50 and most small-business systems work.',
    why: 'Cost of sales = opening stock + purchases − closing stock, which is the cost of the goods actually sold.',
    example: 'Opening stock £2,000 + purchases £10,000 − closing stock £3,000 = cost of sales £9,000.'
  },
  segregationOfDuties: {
    term: 'Segregation of duties',
    what: 'Splitting work so that no single person controls a whole process, for example one person enters supplier bills and another approves payments or locks the period.',
    why: 'It makes errors and fraud much harder, which is why accounting systems give users different roles.'
  }
}
