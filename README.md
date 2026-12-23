# LedgerDesk UK

A Windows desktop accounting and bookkeeping **practice** application for learning UK bookkeeping:
companies, ledgers, VAT, banking, reports and accountant tools, with a built-in learning system.

> Training software. It is not certified for statutory, HMRC (MTD) or payroll RTI filing. All simulated
> services are clearly marked DEMO and never contact real banks or HMRC.

**Try it in your browser:** https://katrine-daniel.github.io/ledgerdesk-uk/

The web demo runs the same screens as the desktop app. Its data is saved only in your own browser
(localStorage), and **Reset demo** at the top starts again with the training company. The desktop app
keeps its data in a SQLite file instead.

![Dashboard](docs/screenshots/dashboard.png)

## Status

| Area | Status |
| --- | --- |
| Desktop shell, navigation, tabs, quick search, shortcuts | ✅ |
| Company setup wizard, editing, switching, archive/restore | ✅ |
| Financial years, accounting periods, period locking | ✅ |
| Audit trail; Users & Access (Administrator, Accountant, Bookkeeper, Read-only) with optional PINs and switch user | ✅ |
| Beginner Mode, info icons, tooltips, glossary | ✅ |
| Chart of accounts, double-entry journals, reversals, account activity | ✅ |
| Customers and suppliers, invoices, credit notes, payments, refunds, allocation, statements | ✅ |
| Bank payments, receipts, transfers, CSV statement import, matching, reconciliation | ✅ |
| Products and stock control, quotations, sales orders, purchase orders and goods received | ✅ |
| Recurring entries, opening balances wizard, credit control letters, departments / cost centres | ✅ |
| VAT return (nine boxes) for standard, cash and flat rate schemes (with the limited cost trader rule), domestic reverse charge, bad debt relief; VAT codes and rates | ✅ |
| Trial balance, profit and loss, balance sheet, aged debtors and creditors, day books, budget vs actual (CSV and print) | ✅ |
| Fixed assets and depreciation, accruals, prepayments, closing stock journal (periodic stock), budgets, year end | ✅ |
| Training payroll (PAYE incl. Scottish and Welsh codes, NI, student loans, SSP, SMP, pension, payslips, P45/P60) | ✅ training only |
| Simulated bank feed, HMRC VAT and RTI submissions | ✅ demo only, nothing is sent |
| Backup and restore (JSON), CSV import of customers, suppliers, products and departments | ✅ |
| Invoice layout (logo, colour, bank details, footer) and printable invoices | ✅ |
| Multi-currency invoices, bills, receipts and payments with exchange gains and losses | ✅ |
| Practice Mode tasks checked against your own entries | ✅ |

Every figure comes from transactions posted in the company. The training company starts with empty
books; Settings → Practice data → Load sample data fills it with a fictional, realistic dataset
(customers, suppliers, departments, products, invoices, bills, bank entries and a closing stock journal over several months), posted
through the same rules as your own entries. There are no dummy buttons or invented figures.

The ledgers are kept per company in the app's local storage, in the web demo and in the desktop app
alike; moving them into the desktop SQLite database is planned. Payroll and the simulators are for
practice only and must not be used for real employees or HMRC filing.

## Requirements

- Windows 10/11
- Node.js 22.12 or later (tested with Node 26) and npm
- Git

## Install (Windows)

No installer has been published on the **Releases** page yet. To make one, build it from source
(see below) with `npm run dist:win`; it is written to `release/LedgerDesk-UK-Setup-<version>.exe`.
The installer is not code-signed yet, so Windows SmartScreen may show "Windows protected your PC":
choose **More info → Run anyway**. Uninstall from *Settings → Apps*. Your data in
`%APPDATA%\LedgerDesk UK` is kept when you uninstall.

## Getting started (from source)

```powershell
git clone https://github.com/katrine-daniel/ledgerdesk-uk.git
cd ledgerdesk-uk
npm install
npm run dev
```

`npm install` downloads Electron and generates the Prisma client. If npm reports that install scripts
were skipped, run `npm install-scripts approve @prisma/engines prisma` and then `npm install` again.

`npm run dev` starts the Vite dev server on `http://localhost:5173` and opens the LedgerDesk desktop
window, which loads its interface from that local server with hot reload. The interface needs the
desktop window to reach its database, so opening the localhost address in an ordinary web browser
shows a message saying so.

On first start LedgerDesk creates its database and the training company
**Daniel Office Supplies Ltd**. The data file lives in `%APPDATA%\LedgerDesk UK\ledgerdesk.db`
(shown under **Settings → About**).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run the desktop app with hot reload |
| `npm run build` | Type-check and build production bundles into `out/` |
| `npm start` | Run the production build |
| `npm test` | Unit and integration tests (Vitest, real SQLite files) |
| `npm run test:e2e` | Build, then drive the real Electron app with Playwright |
| `npm run test:smoke` | Open every module and tab of the web demo (dev server and built site, as Administrator and Read-only) and fail on any console error or warning, uncaught error or failed request. Uses Microsoft Edge on Windows; elsewhere run `npx playwright install chromium` first |
| `npm run dist:win` | Build the Windows installer into `release/` |
| `npm run dev:web` | Run the browser demo with hot reload (open `/web.html`) |
| `npm run build:web` | Build the browser demo into `dist-web/` (deployed to GitHub Pages on every push to `main`) |
| `npm run typecheck` | TypeScript checks for main/preload and renderer |
| `npm run db:migration -- <name>` | Generate the next SQL migration after editing `prisma/schema.prisma` |

## Architecture

```
Electron main process ── secure IPC (whitelist + Zod) ── React renderer (sandboxed)
        │
        ├─ ipc/router.ts         validation, role permissions, error mapping
        ├─ services/*            application services (company, settings, audit)
        └─ db/                   Prisma client (libSQL adapter) + migration runner → SQLite file
```

- `src/shared` — code shared by both sides: IPC contract and Zod schemas, money (integer pence),
  dates (ISO strings, financial years), UK format validation.
- `src/main` — Electron main process, services and database (companies, periods, settings, audit).
- `src/renderer/src/books` — the ledger engine: double-entry posting, period checks, VAT, allocation,
  payroll and reports. Pages call it; they never write balances themselves.
- `src/preload` — exposes exactly one function, `window.ledgerdesk.invoke(channel, payload)`, for
  whitelisted channels.
- `src/renderer` — React interface.
- `prisma/schema.prisma` — database schema; `src/main/db/migrations` — SQL applied at start-up.

### Data integrity rules (already enforced)
- Money is stored as integer pence; rates as basis points; rounding is half-up in integer maths.
- Accounting dates are `YYYY-MM-DD` strings so GMT/BST never moves a transaction between days.
- Every change writes an audit entry in the same database transaction.
- Periods lock in date order, and nothing can be posted, reversed or allocated into a locked period.
- The financial-year structure cannot be changed once a company exists.

### Security
Context isolation on, Node integration off, renderer sandboxed, CSP, navigation and pop-ups blocked,
permission requests denied, IPC sender origin checked, every payload validated, roles enforced in the
main process.

## Keyboard shortcuts

`Ctrl+K` quick navigation · `Alt+1…5` main company screens · `F1` help · `Ctrl+W` close tab ·
`Ctrl+Tab` next tab · arrows + `Enter` in tables · right-click rows for actions.

## Licence

Personal training project. Not affiliated with any commercial accounting software vendor.
