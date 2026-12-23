import type { LucideIcon } from 'lucide-react'
import {
  BarChart3,
  BookOpen,
  Building2,
  CalendarRange,
  CircleHelp,
  Landmark,
  LayoutDashboard,
  Receipt,
  Scale,
  ScrollText,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  UserCog,
  Wallet,
  Briefcase,
  GraduationCap,
  PlugZap,
  Calculator,
  Package,
  FileText,
  ClipboardList,
  Repeat,
  DatabaseBackup,
  LayoutTemplate,
  Coins,
  BellRing
} from 'lucide-react'

export type PageId =
  | 'dashboard'
  | 'companies'
  | 'company-details'
  | 'periods'
  | 'audit'
  | 'settings'
  | 'help'
  | 'customers'
  | 'sales'
  | 'suppliers'
  | 'purchases'
  | 'bank'
  | 'nominal'
  | 'vat'
  | 'reports'
  | 'fixed-assets'
  | 'payroll'
  | 'accountant'
  | 'simulators'
  | 'practice'
  | 'products'
  | 'sales-orders'
  | 'purchase-orders'
  | 'recurring'
  | 'backup-import'
  | 'invoice-layout'
  | 'currencies'
  | 'opening-balances'
  | 'credit-control'
  | 'users'

export interface ModuleDef {
  id: PageId
  label: string
  icon: LucideIcon
  group: 'Company' | 'Ledgers' | 'Tools'
  /** Release that delivered the module. */
  release: string
  available: boolean
  purpose: string
  shortcut?: string
  /** Shown only to users whose role has this permission (e.g. Users is for Administrators). */
  requires?: 'admin'
}

export const MODULES: ModuleDef[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'Company', release: 'v0.1.0', available: true, shortcut: 'Alt+1', purpose: 'Overview of the open company: key balances, financial year and recent activity.' },
  { id: 'company-details', label: 'Company Details', icon: Building2, group: 'Company', release: 'v0.1.0', available: true, shortcut: 'Alt+2', purpose: 'The legal, address, VAT and financial year settings of the open company.' },
  { id: 'periods', label: 'Financial Years & Periods', icon: CalendarRange, group: 'Company', release: 'v0.1.0', available: true, shortcut: 'Alt+3', purpose: 'Financial years, monthly accounting periods and period locking.' },
  { id: 'companies', label: 'Manage Companies', icon: Briefcase, group: 'Company', release: 'v0.1.0', available: true, shortcut: 'Alt+4', purpose: 'Create, open, archive and restore companies.' },
  { id: 'invoice-layout', label: 'Invoice Layout', icon: LayoutTemplate, group: 'Company', release: 'v0.3.0', available: true, purpose: 'Logo, colour, bank details and footer for printed invoices.' },
  { id: 'opening-balances', label: 'Opening Balances', icon: Scale, group: 'Company', release: 'v0.3.0', available: true, purpose: 'Wizard for nominal, customer, supplier and bank opening balances, with a trial balance check.' },
  { id: 'users', label: 'Users & Access', icon: UserCog, group: 'Company', release: 'v0.3.0', available: true, requires: 'admin', purpose: 'Add, edit and deactivate users, set their role (Administrator, Accountant, Bookkeeper, Read-only) and an optional PIN.' },
  { id: 'audit', label: 'Audit Trail', icon: ScrollText, group: 'Company', release: 'v0.1.0', available: true, shortcut: 'Alt+5', purpose: 'Every change made to the company, by whom and when.' },
  { id: 'customers', label: 'Customers', icon: Users, group: 'Ledgers', release: 'v0.2.0', available: true, purpose: 'Customer records, credit limits, statements and aged debtors (the sales ledger).' },
  { id: 'sales', label: 'Sales & Invoicing', icon: Receipt, group: 'Ledgers', release: 'v0.2.0', available: true, purpose: 'Sales invoices, credit notes, receipts, refunds and allocation.' },
  { id: 'credit-control', label: 'Credit Control', icon: BellRing, group: 'Ledgers', release: 'v0.3.0', available: true, purpose: 'Overdue customers with days overdue, 1st/2nd/final reminder letters and customer statements.' },
  { id: 'sales-orders', label: 'Quotes & Sales Orders', icon: FileText, group: 'Ledgers', release: 'v0.3.0', available: true, purpose: 'Quotations and sales orders: convert a quote to an order, then invoice it in full or in part.' },
  { id: 'suppliers', label: 'Suppliers', icon: Truck, group: 'Ledgers', release: 'v0.2.0', available: true, purpose: 'Supplier records, statements and aged creditors (the purchase ledger).' },
  { id: 'purchases', label: 'Purchases', icon: ShoppingCart, group: 'Ledgers', release: 'v0.2.0', available: true, purpose: 'Purchase orders, supplier bills, credit notes and payments.' },
  { id: 'purchase-orders', label: 'Purchase Orders', icon: ClipboardList, group: 'Ledgers', release: 'v0.3.0', available: true, purpose: 'Purchase orders, goods received notes, turning orders into bills and outstanding orders.' },
  { id: 'products', label: 'Products', icon: Package, group: 'Ledgers', release: 'v0.3.0', available: true, purpose: 'Products and services, stock levels, stock adjustments, valuation (average cost) and low stock.' },
  { id: 'bank', label: 'Bank', icon: Landmark, group: 'Ledgers', release: 'v0.2.0', available: true, purpose: 'Bank and cash accounts, CSV imports, matching and bank reconciliation.' },
  { id: 'nominal', label: 'Nominal Ledger', icon: BookOpen, group: 'Ledgers', release: 'v0.2.0', available: true, purpose: 'Chart of accounts, journals, reversals and every posted transaction.' },
  { id: 'currencies', label: 'Currencies', icon: Coins, group: 'Ledgers', release: 'v0.3.0', available: true, purpose: 'Exchange rates, foreign currency invoices and bills, and exchange gains and losses.' },
  { id: 'recurring', label: 'Recurring Entries', icon: Repeat, group: 'Ledgers', release: 'v0.3.0', available: true, purpose: 'Recurring invoices, bills, bank payments, receipts and journals, and processing what is due.' },
  { id: 'vat', label: 'VAT', icon: Calculator, group: 'Ledgers', release: 'v0.2.0', available: true, purpose: 'VAT codes, effective-dated rates and the nine-box VAT return.' },
  { id: 'reports', label: 'Reports', icon: BarChart3, group: 'Ledgers', release: 'v0.2.0', available: true, purpose: 'Trial Balance, Profit & Loss, Balance Sheet, aged reports and exports.' },
  { id: 'fixed-assets', label: 'Fixed Assets', icon: Wallet, group: 'Tools', release: 'v0.2.0', available: true, purpose: 'Asset register, depreciation and disposals.' },
  { id: 'accountant', label: 'Accountant Tools', icon: Scale, group: 'Tools', release: 'v0.2.0', available: true, purpose: 'Accruals, prepayments, budgets and year-end adjustments.' },
  { id: 'payroll', label: 'Payroll (Training)', icon: Users, group: 'Tools', release: 'v0.2.0', available: true, purpose: 'Training payroll simulator: PAYE, NI, pensions and payslips. Not a certified payroll service.' },
  { id: 'backup-import', label: 'Backup & Import', icon: DatabaseBackup, group: 'Tools', release: 'v0.3.0', available: true, purpose: 'Back up and restore the books as a JSON file; import customers, suppliers and products from CSV.' },
  { id: 'simulators', label: 'Simulated Services', icon: PlugZap, group: 'Tools', release: 'v0.2.0', available: true, purpose: 'DEMO bank feeds, HMRC VAT and RTI submission simulators. Nothing is sent to real services.' },
  { id: 'practice', label: 'Practice Mode', icon: GraduationCap, group: 'Tools', release: 'v0.2.0', available: true, purpose: 'Assessed practice tasks with feedback checked against your real entries.' },
  { id: 'settings', label: 'Settings', icon: Settings, group: 'Tools', release: 'v0.1.0', available: true, purpose: 'Beginner Mode, departments, training data and application information.' },
  { id: 'help', label: 'Help & Glossary', icon: CircleHelp, group: 'Tools', release: 'v0.1.0', available: true, shortcut: 'F1', purpose: 'Accounting terms explained in plain English and keyboard shortcuts.' }
]

export const moduleById = (id: PageId) => MODULES.find((m) => m.id === id)!
