import { useEffect, useState } from 'react'
import { AppStateProvider, useApp } from './state/app-state'
import { Sidebar, StatusBar, TabBar, Toasts, TopBar } from './components/Shell'
import { MODULES, moduleById, type PageId } from './lib/modules'
import { DashboardPage } from './pages/DashboardPage'
import { CompanyDetailsPage } from './pages/CompanyDetailsPage'
import { PeriodsPage } from './pages/PeriodsPage'
import { CompaniesPage } from './pages/CompaniesPage'
import { AuditPage } from './pages/AuditPage'
import { SettingsPage } from './pages/SettingsPage'
import { HelpPage } from './pages/HelpPage'
import { RoadmapPage } from './pages/RoadmapPage'
import { NominalPage } from './pages/books/NominalPage'
import { ContactsPage } from './pages/books/ContactsPage'
import { DocumentsPage } from './pages/books/DocumentsPage'
import { BankPage } from './pages/books/BankPage'
import { VatPage } from './pages/books/VatPage'
import { ReportsPage } from './pages/books/ReportsPage'
import { AssetsPage } from './pages/books/AssetsPage'
import { AccountantPage } from './pages/books/AccountantPage'
import { PayrollPage } from './pages/books/PayrollPage'
import { SimulatorsPage } from './pages/books/SimulatorsPage'
import { PracticePage } from './pages/books/PracticePage'
import { ProductsPage } from './pages/books/ProductsPage'
import { OrdersPage } from './pages/books/OrdersPage'
import { RecurringPage } from './pages/books/RecurringPage'
import { DataToolsPage } from './pages/books/DataToolsPage'
import { UsersPage } from './pages/UsersPage'
import { InvoiceLayoutPage } from './pages/books/InvoiceLayoutPage'
import { CurrenciesPage } from './pages/books/CurrenciesPage'
import { OpeningBalancesPage } from './pages/books/OpeningBalancesPage'
import { CreditControlPage } from './pages/books/CreditControlPage'
import { CompanyForm } from './pages/CompanyForm'
import { api } from './lib/api'

export function App() {
  return (
    <AppStateProvider>
      <Workspace />
    </AppStateProvider>
  )
}

function Workspace() {
  const { ready, fatal, tabs, activeTab, openTab, closeTab, setActiveTab, refresh, run } = useApp()
  const [newCompany, setNewCompany] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault()
        openTab('help', 'Help & Glossary')
      } else if (e.altKey && /^[1-5]$/.test(e.key)) {
        const m = MODULES.find((x) => x.shortcut === `Alt+${e.key}`)
        if (m) {
          e.preventDefault()
          openTab(m.id, m.label)
        }
      } else if (e.ctrlKey && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        closeTab(activeTab)
      } else if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault()
        const i = tabs.findIndex((t) => t.key === activeTab)
        const next = tabs[(i + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length]
        setActiveTab(next.key)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tabs, activeTab, openTab, closeTab, setActiveTab])

  if (fatal) return <div className="p-6 text-[13px] text-red-800">LedgerDesk could not start: {fatal}</div>
  if (!ready) return <div className="p-6 text-[13px] text-slate-500">Opening LedgerDesk…</div>

  const render = (page: PageId) => {
    switch (page) {
      case 'dashboard': return <DashboardPage />
      case 'company-details': return <CompanyDetailsPage />
      case 'periods': return <PeriodsPage />
      case 'companies': return <CompaniesPage onNewCompany={() => setNewCompany(true)} />
      case 'audit': return <AuditPage />
      case 'settings': return <SettingsPage />
      case 'users': return <UsersPage />
      case 'help': return <HelpPage />
      case 'nominal': return <NominalPage />
      case 'customers': return <ContactsPage kind="CUSTOMER" />
      case 'suppliers': return <ContactsPage kind="SUPPLIER" />
      case 'sales': return <DocumentsPage side="SALES" />
      case 'purchases': return <DocumentsPage side="PURCHASES" />
      case 'bank': return <BankPage />
      case 'vat': return <VatPage />
      case 'reports': return <ReportsPage />
      case 'fixed-assets': return <AssetsPage />
      case 'accountant': return <AccountantPage />
      case 'payroll': return <PayrollPage />
      case 'simulators': return <SimulatorsPage />
      case 'practice': return <PracticePage />
      case 'products': return <ProductsPage />
      case 'sales-orders': return <OrdersPage mode="SALES" />
      case 'purchase-orders': return <OrdersPage mode="PURCHASE" />
      case 'recurring': return <RecurringPage />
      case 'backup-import': return <DataToolsPage />
      case 'invoice-layout': return <InvoiceLayoutPage />
      case 'currencies': return <CurrenciesPage />
      case 'opening-balances': return <OpeningBalancesPage />
      case 'credit-control': return <CreditControlPage />
      default: return moduleById(page).available ? null : <RoadmapPage page={page} />
    }
  }

  return (
    <div className="flex h-full flex-col">
      <TopBar onNewCompany={() => setNewCompany(true)} />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="flex min-w-0 flex-1 flex-col">
          <TabBar />
          <div className="relative min-h-0 flex-1">
            {tabs.map((t) => (
              <div key={t.key} className={`absolute inset-0 ${t.key === activeTab ? '' : 'hidden'}`}>
                {render(t.page)}
              </div>
            ))}
          </div>
        </main>
      </div>
      <StatusBar />
      <Toasts />
      {newCompany && (
        <CompanyForm
          onClose={() => setNewCompany(false)}
          onSaved={async (c) => {
            setNewCompany(false)
            await run(() => api('company:switch', { id: c.id }))
            await refresh()
            openTab('company-details', 'Company Details')
          }}
        />
      )}
    </div>
  )
}
