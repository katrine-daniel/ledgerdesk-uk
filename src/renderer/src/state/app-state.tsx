import { roleCan } from '@shared/roles'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AppSettingsView, CompanyDetail, CompanySummary } from '@shared/ipc-contract'
import { api, ApiError } from '../lib/api'
import type { PageId } from '../lib/modules'

export interface Tab {
  key: string
  page: PageId
  title: string
  params?: Record<string, string>
}

interface Toast {
  id: number
  kind: 'success' | 'error' | 'info'
  text: string
}

interface AppState {
  ready: boolean
  fatal: string | null
  settings: AppSettingsView | null
  companies: CompanySummary[]
  company: CompanyDetail | null
  refresh: () => Promise<void>
  tabs: Tab[]
  activeTab: string
  openTab: (page: PageId, title: string, params?: Record<string, string>) => void
  closeTab: (key: string) => void
  setActiveTab: (key: string) => void
  toasts: Toast[]
  notify: (kind: Toast['kind'], text: string) => void
  /** Run an action, showing its error as a toast. Returns undefined on failure. */
  run: <T>(fn: () => Promise<T>, success?: string) => Promise<T | undefined>
}

const Ctx = createContext<AppState | null>(null)

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  const [settings, setSettings] = useState<AppSettingsView | null>(null)
  const [companies, setCompanies] = useState<CompanySummary[]>([])
  const [company, setCompany] = useState<CompanyDetail | null>(null)
  const [tabs, setTabs] = useState<Tab[]>([{ key: 'dashboard', page: 'dashboard', title: 'Dashboard' }])
  const [activeTab, setActiveTab] = useState('dashboard')
  const [toasts, setToasts] = useState<Toast[]>([])

  const notify = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, kind, text }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 3500)
  }, [])

  const refresh = useCallback(async () => {
    try {
      const s = await api('settings:get')
      const list = await api('company:list', { includeArchived: false })
      setSettings(s)
      setCompanies(list)
      setCompany(s.activeCompanyId ? await api('company:get', { id: s.activeCompanyId }) : null)
      setReady(true)
    } catch (e) {
      setFatal(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const openTab = useCallback((page: PageId, title: string, params?: Record<string, string>) => {
    const key = params ? `${page}:${Object.values(params).join(':')}` : page
    setTabs((t) => (t.some((x) => x.key === key) ? t : [...t, { key, page, title, params }]))
    setActiveTab(key)
  }, [])

  const closeTab = useCallback(
    (key: string) => {
      setTabs((t) => {
        if (t.length === 1) return t
        const index = t.findIndex((x) => x.key === key)
        const next = t.filter((x) => x.key !== key)
        if (key === activeTab) setActiveTab(next[Math.max(0, index - 1)].key)
        return next
      })
    },
    [activeTab]
  )

  const run = useCallback(
    async <T,>(fn: () => Promise<T>, success?: string) => {
      try {
        const out = await fn()
        if (success) notify('success', success)
        return out
      } catch (e) {
        notify('error', e instanceof ApiError || e instanceof Error ? e.message : String(e))
        return undefined
      }
    },
    [notify]
  )

  const value = useMemo(
    () => ({ ready, fatal, settings, companies, company, refresh, tabs, activeTab, openTab, closeTab, setActiveTab, toasts, notify, run }),
    [ready, fatal, settings, companies, company, refresh, tabs, activeTab, openTab, closeTab, toasts, notify, run]
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useApp(): AppState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useApp outside provider')
  return v
}

export function useBeginner(): boolean {
  return useApp().settings?.beginnerMode ?? true
}

/** Whether the current user's role allows an action: write (ledgers and bank), manage (settings, locking, year end) or admin (users). */
export function useCan(permission: 'write' | 'manage' | 'admin'): boolean {
  return roleCan(useApp().settings?.currentUser.role, permission)
}
