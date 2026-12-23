# Changelog

All notable changes to LedgerDesk UK are recorded here. Versions follow the milestone plan in the README.

## [Unreleased]

### Added
- Smoke test (`npm run test:smoke`): opens every module and every section tab of the web demo with
  sample data loaded, as Administrator and as Read-only, on both the dev server (React development
  warnings) and the built site, and fails on any console error or warning, uncaught error, unhandled
  promise rejection, failed request or HTTP error.
- Users & Access (Administrators only): add, edit, deactivate and re-activate users, set their role
  and an optional 4–6 digit PIN (stored as a salted hash; training app, no passwords). Roles:
  Administrator (everything), Accountant (everything except users), Bookkeeper (ledgers and bank,
  but no settings, period locking, year end or user management) and Read-only (view and reports).
  The rules live in one shared module used by the desktop router, the web demo and the screens;
  menus hide what the role cannot open and buttons are disabled for what it cannot do. Switch user
  from the top-right menu (asks for the PIN when set); user changes and switches are audited, and
  every posting already records its user. There is always an active Administrator, and you cannot
  deactivate or demote yourself. Company details now need an Administrator or Accountant.
- Departments everywhere: manage them (create, edit, make inactive) in Settings as well as Nominal
  Ledger → Departments; a Department column on recurring bank entries and journals (invoices, bills,
  credit notes, bank entries and journals already had one); the Budget vs Actual report can be
  filtered by department like the Profit and Loss; departments can be imported from CSV in
  Backup & Import (and are in every backup); the sample data has three departments.
- Closing stock journal (Sage-style periodic stock): Accountant Tools → Stock journal, and a step on
  the Year end tab. Posts Dr 1000 Stock / Cr 5201 Closing stock at a period end, using the Products
  stock valuation (or an overridden value with a note), and carries it forward the next day as
  opening stock (Dr 5200 Opening stock / Cr 1000 Stock). Warns, and offers to replace, when a journal
  already exists for the date; respects locked periods; recorded in the Audit Trail. The Profit and
  Loss shows cost of sales as opening stock + purchases − closing stock. New account 5201 Closing
  stock; 5200 is now Opening stock. Sample data includes a closing stock journal. This replaces the
  older "Post stock valuation" difference journal on the Products screen.
- Products module: products and services with prices, VAT code and nominal accounts; stock items
  with quantities, re-order levels, stock adjustments (with a reason), stock movements, stock
  valuation at weighted average cost, low stock report and a "Post stock valuation" journal
  (1000 Stock / 5200 Opening and closing stock movement). Invoices, bills and credit notes can pick a
  product, which fills in price, VAT code and account and moves stock in or out; voiding puts it back.
- Quotes & Sales Orders: quotations (draft, sent, accepted, expired, converted, cancelled) convert
  to sales orders, which are invoiced in full or in part (part-invoiced, completed). Quotes and orders
  never post to the ledgers; only the invoices made from them do. Printable documents.
- Purchase Orders: raise and print POs, record goods received notes (stock items come into stock at
  the order price), turn received goods into a supplier bill without adding stock twice, and an
  Outstanding POs report.
- Recurring Entries: templates for sales invoices, supplier bills, bank payments, bank receipts and
  journals, repeating weekly, monthly, quarterly or yearly with a start date, optional end date and
  next due date (month-end safe). "Process recurring entries" lists every due posting, including
  missed periods, and posts the ticked ones on confirm (all or nothing, respecting locked periods).
- Opening Balances wizard (Company menu): nominal balances, customers by unpaid invoice, suppliers
  by unpaid bill and bank balances, all posted on the books start date against 9999 Suspense.
  Opening invoices keep their original dates for ageing, carry no VAT and can be paid and allocated
  like any other. A check step shows the suspense balance and that the trial balance balances.
- Credit Control: overdue customers worst first with days overdue per invoice, credit limit check,
  unallocated payments, and a suggested next letter. Printable 1st, 2nd and final reminder letters
  (print or save as PDF) recorded in a letters log and the Audit Trail, and printable customer
  statements with ageing.
- Departments / cost centres: managed in Nominal Ledger → Departments. Once one exists, an optional
  Department column appears on invoices, bills, credit notes, orders, bank payments and receipts and
  journals; tags carry through to the ledger (and through voids and reversals). The Profit and Loss
  report can be filtered by department or by lines with no department.
- VAT schemes: the nine-box return now covers Flat Rate with the limited cost trader rule (worked
  out each return from goods vs 2% of turnover and the pro-rata £1,000 minimum, or forced on/off in
  Company Details → VAT scheme options), the domestic reverse charge for construction (VAT code RC:
  no VAT on the supplier's invoice, the buyer self-accounts in boxes 1 and 4, outside cash
  accounting), and VAT bad debt relief on invoices more than six months overdue (VAT → Bad debt
  relief; claimed in box 4, debt written off to 6950). Cash accounting continues to count VAT on
  payment.
- Payroll (training): Scottish (S) tax codes with the six Scottish bands and SBR/SD0–SD3, Welsh (C)
  codes, student loans Plan 1, 2, 4 and 5 and postgraduate loans (rounded down to whole pounds and
  paid with PAYE), SSP (waiting days, four-day rule, lower earnings limit) and SMP (90% for six
  weeks then the standard rate, 92% recovered) entered as monthly adjustments, unpaid days,
  leaving dates, and printable training P45 and P60. 2025/26 rates, clearly labelled as training.
- Optional sample dataset for the training company (Settings → Practice data → Load sample data):
  four customers, four suppliers, four products with opening stock and up to six months of
  invoices, bills, receipts, payments and bank entries, some left unpaid. The reset and Dashboard
  wording now says plainly that a reset gives empty books.
- Dashboard recent activity refreshes when the books change; resetting the training company no
  longer shows a "Company not found" error.
- Backup & Import (Tools): download the company's books as a JSON backup and restore it
  (Administrator or Accountant; every transaction must balance and locked periods must not change),
  and import customers, suppliers and products from CSV with templates, a preview and
  all-or-nothing validation.
- Invoice Layout (Company): logo, accent colour, due date and tear-off remittance options, bank
  details for payment, payment note and footer, with a live preview. Printed invoices, credit notes
  and bills now use the layout and show the VAT invoice details HMRC requires.
- Multi-currency (Ledgers → Currencies): exchange rates, a currency on each customer and supplier,
  invoices, credit notes and bills entered in that currency and booked in sterling, receipts and
  payments at the rate on the day with the realised exchange gain or loss posted to account 6960,
  and a gains and losses report. Printed foreign invoices show currency amounts and sterling VAT.
- Unit tests for the ledger engine and stock (posting balance, allocation, locked periods, AVCO).
- Browser demo on GitHub Pages (https://katrine-daniel.github.io/ledgerdesk-uk/). It uses the same
  React screens with a browser-only backend that applies the same validation, role permissions,
  period-locking order and audit trail, and saves data in the visitor's browser (localStorage).
- `npm run dev:web` and `npm run build:web` scripts and a GitHub Actions workflow that deploys the demo.
- Working accounting modules (all money in integer pence, every transaction balanced, locked periods enforced):
  Nominal Ledger, Customers, Suppliers, Sales & Invoicing, Purchases, Bank (CSV import and reconciliation),
  VAT returns (standard, cash and flat rate), Reports, Fixed Assets, Accountant Tools (accruals, prepayments,
  budgets, year end), Payroll (training), Simulated Services and Practice Mode.
- Dashboard shows real balances: bank, debtors, overdue, creditors, VAT and profit for the year.
- `audit:record` IPC channel so ledger actions appear in the audit trail.
- Printing of invoices, statements, payslips and reports.

### Fixed
- The web demo requested a missing /favicon.ico on every page load (a 404 in the browser console);
  it now has a built-in icon. Section tabs and the report list are marked up as tabs for screen readers.
- README no longer says the installer can be downloaded from the Releases page; none is published yet.

## [0.1.1] — Windows installer — 2026-12-22

### Added
- Windows installer (`LedgerDesk-UK-Setup-0.1.1.exe`, NSIS, per-user install, choice of folder,
  desktop and Start menu shortcuts) built with electron-builder.
- Application icon.
- `npm run dist:win` script. Unused Prisma database engines are left out of the package.

## [0.1.0] — Desktop Foundation — 2026-12-22

### Added
- Electron desktop application (React 19, TypeScript, Tailwind CSS 4, electron-vite).
- Secure architecture: context isolation, sandboxed renderer, no Node integration, a single whitelisted
  IPC bridge, Zod validation of every request, sender-origin checks, navigation and new-window blocking,
  Content Security Policy, all permission requests denied.
- SQLite database via Prisma ORM (libSQL driver adapter), stored per user in the app data folder.
  Built-in migration runner applies versioned SQL migrations at start-up.
- Company management: create (5-step guided wizard), edit, open/switch, archive and restore companies.
  UK validation for postcodes, Companies House numbers and VAT numbers (HMRC check digits).
- VAT registration settings: scheme (standard, cash, flat rate), return frequency, flat-rate percentage.
- Financial years with 12 monthly accounting periods, adding the next year, and period locking/unlocking
  in date order with role checks.
- Audit trail of every change with user, time and before/after details.
- Demo users with roles (Administrator, Accountant, Bookkeeper, Read-only) enforced in the main process.
- Fictional training company **Daniel Office Supplies Ltd**, created on first start and resettable without
  affecting other companies.
- Desktop shell: fixed navigation, company selector, quick navigation (Ctrl+K), multiple working tabs,
  sortable/resizable tables with right-click menus, keyboard shortcuts, confirmation dialogs, status bar.
- Learning foundation: Beginner Mode (persisted), information icons explaining what/why/when/example/
  what happens next, tooltips, guidance panels and a searchable glossary.
- Shared money helpers using integer pence and basis-point rates with half-up rounding.
- 25 unit tests (Vitest) and 2 end-to-end tests (Playwright driving the real Electron app).
