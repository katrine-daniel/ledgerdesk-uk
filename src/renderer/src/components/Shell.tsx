import { useEffect, useMemo, useRef, useState } from 'react'
import { Building2, ChevronDown, GraduationCap, KeyRound, Lock, Plus, Search, UserCircle2, UserCog, X, CheckCircle2, AlertTriangle, Info as InfoIcon } from 'lucide-react'
import { api } from '../lib/api'
import { MODULES, moduleById, type PageId } from '../lib/modules'
import { useApp } from '../state/app-state'
import { Logo } from './Logo'
import { Modal, Tip } from './ui'
import { roleCan, ROLE_LABEL } from '@shared/roles'

export function TopBar({ onNewCompany }: { onNewCompany: () => void }) {
  const { settings, companies, company, refresh, run, openTab } = useApp()
  const [open, setOpen] = useState(false)
  const [userOpen, setUserOpen] = useState(false)
  const [users, setUsers] = useState<Awaited<ReturnType<typeof api<'users:list'>>>>([])

  const [pinFor, setPinFor] = useState<{ id: string; name: string } | null>(null)
  const [pin, setPin] = useState('')
  const loadUsers = () => void api('users:list').then(setUsers).catch(() => undefined)
  useEffect(loadUsers, [settings?.currentUser.id])

  const switchCompany = async (id: string) => {
    setOpen(false)
    if (await run(() => api('company:switch', { id }))) await refresh()
  }
  const toggleBeginner = async () => {
    if (!settings) return
    if (await run(() => api('settings:setBeginnerMode', { enabled: !settings.beginnerMode }))) await refresh()
  }
  const switchUser = async (userId: string, withPin?: string) => {
    setUserOpen(false)
    const target = users.find((u) => u.id === userId)
    if (target?.hasPin && withPin === undefined && userId !== settings?.currentUser.id) {
      setPin('')
      setPinFor({ id: userId, name: target.displayName })
      return
    }
    const r = await run(() => api('users:switch', { userId, pin: withPin }), target ? `You are now ${target.displayName}` : undefined)
    if (r) {
      setPinFor(null)
      await refresh()
    }
  }

  return (
    <header className="flex h-11 shrink-0 items-center gap-3 bg-navy-900 px-3 text-slate-200">
      <div className="flex items-center gap-2 pr-2">
        <Logo />
        <div className="leading-tight">
          <div className="text-[13.5px] font-semibold text-white">LedgerDesk UK</div>
          <div className="text-[10px] tracking-wide text-slate-400 uppercase">Accounts &amp; Bookkeeping</div>
        </div>
      </div>

      <div className="relative">
        <Tip text="The company whose accounts you are working in. Each company's data is kept completely separate.">
          <button
            className="flex h-7 min-w-64 items-center gap-2 rounded-sm border border-navy-600 bg-navy-800 px-2 text-left text-[12.5px] text-white hover:bg-navy-700"
            onClick={() => setOpen((o) => !o)}
            aria-label="Switch company"
          >
            <Building2 size={14} className="text-accent-100" />
            <span className="flex-1 truncate">{company?.name ?? 'No company open'}</span>
            {company?.isTraining && <span className="rounded-sm bg-accent-500 px-1 text-[10px] font-bold">TRAINING</span>}
            <ChevronDown size={13} />
          </button>
        </Tip>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
            <div className="absolute top-8 left-0 z-50 w-80 border border-slate-300 bg-white py-1 text-slate-800 shadow-xl">
              {companies.map((c) => (
                <button key={c.id} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent-50" onClick={() => switchCompany(c.id)}>
                  <span className="flex-1 truncate">{c.name}</span>
                  {c.isTraining && <span className="text-[10px] font-bold text-accent-600">TRAINING</span>}
                  {c.id === company?.id && <CheckCircle2 size={13} className="text-emerald-600" />}
                </button>
              ))}
              <div className="my-1 border-t border-slate-200" />
              <button className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent-50 disabled:text-slate-400 disabled:hover:bg-white" disabled={!roleCan(settings?.currentUser.role, 'manage')} title={roleCan(settings?.currentUser.role, 'manage') ? undefined : 'Only an Administrator or Accountant can create companies'} onClick={() => { setOpen(false); onNewCompany() }}>
                <Plus size={13} /> New company…
              </button>
              <button className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent-50" onClick={() => { setOpen(false); openTab('companies', 'Manage Companies') }}>
                <Building2 size={13} /> Manage companies…
              </button>
            </div>
          </>
        )}
      </div>

      <QuickSearch />

      <div className="ml-auto flex items-center gap-3">
        <Tip text="Beginner Mode shows plain-English explanations, examples and guidance. Turn it off for a compact, faster layout.">
          <button
            onClick={toggleBeginner}
            className={`flex h-7 items-center gap-1.5 rounded-sm border px-2 text-[12px] ${settings?.beginnerMode ? 'border-accent-500 bg-accent-600 text-white' : 'border-navy-600 bg-navy-800 text-slate-300'}`}
            aria-pressed={settings?.beginnerMode}
          >
            <GraduationCap size={14} /> Beginner Mode: {settings?.beginnerMode ? 'ON' : 'OFF'}
          </button>
        </Tip>
        <div className="relative">
          <Tip text="The user you are acting as. Their role controls what you may change, and every posting is recorded against them in the Audit Trail. Users can have a simple PIN; this training app has no passwords.">
            <button className="flex h-7 items-center gap-1.5 text-[12px] hover:text-white" onClick={() => { if (!userOpen) loadUsers(); setUserOpen((o) => !o) }}>
              <UserCircle2 size={16} />
              {settings?.currentUser.displayName}
              <ChevronDown size={12} />
            </button>
          </Tip>
          {userOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setUserOpen(false)} />
              <div className="absolute top-8 right-0 z-50 w-72 border border-slate-300 bg-white py-1 text-slate-800 shadow-xl">
                <div className="px-3 py-1 text-[11px] font-semibold text-slate-500 uppercase">Switch user</div>
                {users.map((u) => (
                  <button key={u.id} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent-50" onClick={() => switchUser(u.id)}>
                    <span className="flex-1">
                      {u.displayName}
                      <span className="block text-[11px] text-slate-500">{ROLE_LABEL[u.role]}{u.hasPin ? ' · PIN' : ''}</span>
                    </span>
                    {u.hasPin && u.id !== settings?.currentUser.id && <KeyRound size={12} className="text-slate-400" />}
                    {u.id === settings?.currentUser.id && <CheckCircle2 size={13} className="text-emerald-600" />}
                  </button>
                ))}
                {roleCan(settings?.currentUser.role, 'admin') && (
                  <>
                    <div className="my-1 border-t border-slate-200" />
                    <button className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-accent-50" onClick={() => { setUserOpen(false); openTab('users', 'Users & Access') }}>
                      <UserCog size={13} /> Manage users…
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {pinFor && (
        <Modal
          title={`Switch to ${pinFor.name}`}
          width={340}
          onClose={() => setPinFor(null)}
          footer={
            <>
              <button className="btn" onClick={() => setPinFor(null)}>Cancel</button>
              <button className="btn btn-primary" disabled={!/^\d{4,6}$/.test(pin)} onClick={() => switchUser(pinFor.id, pin)}>Switch user</button>
            </>
          }
        >
          <form className="space-y-2 p-3 text-[12.5px] text-slate-800" onSubmit={(e) => { e.preventDefault(); if (/^\d{4,6}$/.test(pin)) void switchUser(pinFor.id, pin) }}>
            <p>{pinFor.name} has a PIN. Enter it to switch user.</p>
            <input className="input w-32 tracking-widest" type="password" inputMode="numeric" autoComplete="off" maxLength={6} autoFocus value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} aria-label="PIN" />
          </form>
        </Modal>
      )}
    </header>
  )
}

function QuickSearch() {
  const { openTab, settings } = useApp()
  const role = settings?.currentUser.role
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(true)
        setTimeout(() => inputRef.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    return MODULES.filter((m) => (!m.requires || roleCan(role, m.requires)) && (!s || m.label.toLowerCase().includes(s) || m.purpose.toLowerCase().includes(s))).slice(0, 8)
  }, [q, role])

  const go = (id: PageId) => {
    openTab(id, moduleById(id).label)
    setOpen(false)
    setQ('')
  }

  return (
    <div className="relative">
      <Tip text="Jump to any screen by typing its name (Ctrl+K).">
        <div className="flex h-7 w-72 items-center gap-1.5 rounded-sm border border-navy-600 bg-navy-950 px-2 text-slate-400">
          <Search size={13} />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => { setQ(e.target.value); setIndex(0); setOpen(true) }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setIndex((i) => Math.min(results.length - 1, i + 1))
              else if (e.key === 'ArrowUp') setIndex((i) => Math.max(0, i - 1))
              else if (e.key === 'Enter' && results[index]) go(results[index].id)
              else if (e.key === 'Escape') { setOpen(false); inputRef.current?.blur() }
            }}
            placeholder="Search screens…"
            className="w-full bg-transparent text-[12.5px] text-white outline-none placeholder:text-slate-500"
            aria-label="Quick navigation"
          />
          <kbd className="text-[10px] text-slate-500">Ctrl+K</kbd>
        </div>
      </Tip>
      {open && results.length > 0 && (
        <div className="absolute top-8 left-0 z-50 w-96 border border-slate-300 bg-white py-1 text-slate-800 shadow-xl">
          {results.map((m, i) => (
            <button
              key={m.id}
              onMouseDown={(e) => { e.preventDefault(); go(m.id) }}
              className={`flex w-full items-start gap-2 px-3 py-1.5 text-left ${i === index ? 'bg-accent-50' : ''}`}
            >
              <m.icon size={14} className="mt-0.5 text-navy-600" />
              <span>
                <span className="block text-[12.5px] font-medium">{m.label} {!m.available && <span className="text-[10.5px] text-slate-400">({m.release})</span>}</span>
                <span className="block text-[11.5px] text-slate-500">{m.purpose}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Sidebar() {
  const { tabs, activeTab, openTab, settings } = useApp()
  const role = settings?.currentUser.role
  const current = tabs.find((t) => t.key === activeTab)?.page
  const groups: ('Company' | 'Ledgers' | 'Tools')[] = ['Company', 'Ledgers', 'Tools']
  return (
    <nav className="flex w-52 shrink-0 flex-col overflow-x-hidden overflow-y-auto border-r border-slate-300 bg-navy-800 py-1 text-slate-300" aria-label="Modules">
      {groups.map((g) => (
        <div key={g} className="mb-1">
          <div className="px-3 pt-2 pb-1 text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">{g}</div>
          {MODULES.filter((m) => m.group === g && (!m.requires || roleCan(role, m.requires))).map((m) => (
            <Tip key={m.id} side="right" text={m.available ? `${m.purpose}${m.shortcut ? ` (${m.shortcut})` : ''}` : `${m.purpose} Arrives in ${m.release}.`}>
              <button
                onClick={() => openTab(m.id, m.label)}
                className={`flex h-7 w-52 items-center gap-2 px-3 text-left text-[12.5px] ${current === m.id ? 'border-l-2 border-accent-500 bg-navy-700 text-white' : 'border-l-2 border-transparent hover:bg-navy-700 hover:text-white'} ${m.available ? '' : 'text-slate-500'}`}
              >
                <m.icon size={14} />
                <span className="flex-1 truncate">{m.label}</span>
                {!m.available && <Lock size={11} className="text-slate-600" />}
              </button>
            </Tip>
          ))}
        </div>
      ))}
    </nav>
  )
}

export function TabBar() {
  const { tabs, activeTab, setActiveTab, closeTab } = useApp()
  return (
    <div className="flex h-8 shrink-0 items-end gap-px overflow-x-auto border-b border-slate-300 bg-slate-200 px-1" role="tablist">
      {tabs.map((t) => (
        <div
          key={t.key}
          role="tab"
          aria-selected={t.key === activeTab}
          onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(t.key) } }}
          onClick={() => setActiveTab(t.key)}
          className={`group flex h-7 max-w-52 cursor-default items-center gap-1.5 border border-b-0 px-2.5 text-[12.5px] ${t.key === activeTab ? 'border-slate-300 bg-white font-medium text-navy-900' : 'border-transparent bg-slate-200 text-slate-600 hover:bg-slate-100'}`}
        >
          <span className="truncate">{t.title}</span>
          {tabs.length > 1 && (
            <button aria-label={`Close ${t.title}`} onClick={(e) => { e.stopPropagation(); closeTab(t.key) }} className="text-slate-400 opacity-60 group-hover:opacity-100 hover:text-slate-800">
              <X size={12} />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

export function StatusBar() {
  const { company, settings } = useApp()
  return (
    <footer className="flex h-6 shrink-0 items-center gap-4 border-t border-slate-300 bg-slate-200 px-3 text-[11.5px] text-slate-600">
      <span>{company ? company.name : 'No company'}</span>
      {company && <span>Currency: {company.baseCurrency}</span>}
      {company && <span>VAT: {company.vatRegistered ? company.vatScheme.replace('_', ' ').toLowerCase() : 'not registered'}</span>}
      <span>User: {settings?.currentUser.displayName}</span>
      <span className="ml-auto">Training application · Not for statutory filing</span>
    </footer>
  )
}

export function Toasts() {
  const { toasts } = useApp()
  return (
    <div className="fixed right-4 bottom-8 z-[120] flex w-96 flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 border px-3 py-2 text-[12.5px] shadow-lg ${t.kind === 'error' ? 'border-red-300 bg-red-50 text-red-900' : t.kind === 'success' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-300 bg-white'}`}
        >
          {t.kind === 'error' ? <AlertTriangle size={15} /> : t.kind === 'success' ? <CheckCircle2 size={15} /> : <InfoIcon size={15} />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  )
}
