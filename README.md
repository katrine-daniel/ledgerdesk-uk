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

## Status — v0.1.0 Desktop Foundation

| Area | Status |
| --- | --- |
| Desktop shell, navigation, tabs, quick search, shortcuts | ✅ v0.1.0 |
| Company setup wizard, editing, switching, archive/restore | ✅ v0.1.0 |
| Financial years, accounting periods, period locking | ✅ v0.1.0 |
| Audit trail, demo users and roles | ✅ v0.1.0 |
| Beginner Mode, info icons, tooltips, glossary | ✅ v0.1.0 (foundation) |
| Chart of accounts, double-entry engine, journals, reversals | v0.2.0 |
| Customers, suppliers, sales and purchase invoices, payments | v0.3.0 |
| Bank accounts, CSV import, reconciliation, VAT return | v0.4.0 |
| Reports and exports | v0.5.0 |
| Fixed assets, accruals, prepayments, budgets, year end | v0.8.0 |
| Simulators, payroll training, practice mode, installer | v1.0.0 |

Modules for later releases appear in the navigation with a lock icon and open a page explaining what
they will do. There are no dummy buttons or invented figures.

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
        ├─ (v0.2.0) accounting engine — double-entry posting, reversals, period checks
        └─ db/                   Prisma client (libSQL adapter) + migration runner → SQLite file
```

- `src/shared` — code shared by both sides: IPC contract and Zod schemas, money (integer pence),
  dates (ISO strings, financial years), UK format validation.
- `src/main` — Electron main process, services and database. All accounting rules live here, never in
  React components.
- `src/preload` — exposes exactly one function, `window.ledgerdesk.invoke(channel, payload)`, for
  whitelisted channels.
- `src/renderer` — React interface.
- `prisma/schema.prisma` — database schema; `src/main/db/migrations` — SQL applied at start-up.

### Data integrity rules (already enforced)
- Money is stored as integer pence; rates as basis points; rounding is half-up in integer maths.
- Accounting dates are `YYYY-MM-DD` strings so GMT/BST never moves a transaction between days.
- Every change writes an audit entry in the same database transaction.
- Periods lock in date order; `assertDateOpen` will block postings into locked periods from v0.2.0.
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
