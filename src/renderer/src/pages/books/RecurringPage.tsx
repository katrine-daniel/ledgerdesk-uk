import { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { sumPence, type Pence } from '@shared/money'
import { DataTable } from '../../components/DataTable'
import { BeginnerNote, Badge, Confirm, Field, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { lineNet } from '../../books/engine'
import { dueOccurrences, FREQUENCY_LABEL, nextDue, processRecurring, RECURRING_LABEL, saveRecurring, setRecurringActive, type RecurringInput } from '../../books/recurring'
import type { BooksData, Frequency, RecurringEntry, RecurringKind } from '../../books/types'
import { AccountSelect, BankSelect, ContactSelect, DateInput, DepartmentSelect, MoneyInput, NoCompany, ReportTable, SubTabs, VatSelect, money, today, ukDate, useBooks } from '../../books/ui'
import { blankLine, fromStored, LineEditor, toStored, type EditLine } from './LineEditor'

type Tab = 'list' | 'form' | 'process'

export function RecurringPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('list')
  const [editing, setEditing] = useState<RecurringEntry | null>(null)
  if (!data || !ctx) return <NoCompany />
  const due = dueOccurrences(data, today()).length
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Recurring Entries" info="recurringEntry" subtitle="Invoices, bills, bank payments, receipts and journals that repeat on a schedule" actions={<button className="btn btn-primary" onClick={() => { setEditing(null); setTab('form') }}><Plus size={13} /> New recurring entry</button>} />
      <SubTabs<Tab>
        value={tab}
        onChange={(t) => { if (t !== 'form') setEditing(null); setTab(t) }}
        tabs={[
          { id: 'list', label: 'Recurring entries' },
          { id: 'process', label: `Process recurring entries${due ? ` (${due} due)` : ''}` },
          { id: 'form', label: editing ? `Edit "${editing.name}"` : 'New recurring entry' }
        ]}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'list' && <RecurringList data={data} onEdit={(e) => { setEditing(e); setTab('form') }} />}
        {tab === 'process' && <ProcessDue data={data} />}
        {tab === 'form' && <RecurringForm key={editing?.id ?? 'new'} data={data} entry={editing} onDone={() => { setEditing(null); setTab('list') }} />}
      </div>
    </div>
  )
}

function entryTotal(e: RecurringEntry): Pence {
  if (e.itemLines) return sumPence(e.itemLines.map((l) => lineNet(l.quantity, l.unitPrice)))
  if (e.bankLines) return sumPence(e.bankLines.map((l) => l.net))
  return sumPence((e.journalLines ?? []).map((l) => l.debit))
}

function RecurringList({ data, onEdit }: { data: BooksData; onEdit: (e: RecurringEntry) => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [selected, setSelected] = useState<RecurringEntry | null>(null)
  const current = selected ? data.recurring.find((r) => r.id === selected.id) ?? null : null
  const names = new Map(data.contacts.map((c) => [c.id, c.name]))
  return (
    <div className="flex h-full flex-col p-3">
      <BeginnerNote title="Recurring entries">
        Set up anything that repeats (rent, a monthly maintenance invoice, a software subscription, a loan repayment) once, with how often it happens. LedgerDesk never posts on its own: open <b>Process recurring entries</b> to see what is due and post it with one click. Each posting is an ordinary invoice, bill, bank entry or journal that you can see in the ledgers.
      </BeginnerNote>
      <div className="my-2 flex justify-end gap-2">
        <button className="btn" disabled={!current || !canWrite} onClick={() => current && onEdit(current)}>Edit</button>
        <button className="btn" disabled={!current || !canWrite || !ctx} onClick={() => current && ctx && run(() => setRecurringActive(ctx, current.id, !current.active), current.active ? 'Suspended' : 'Resumed')}>{current && !current.active ? 'Resume' : 'Suspend'}</button>
      </div>
      <div className="min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={data.recurring}
          rowKey={(e) => e.id}
          onSelect={setSelected}
          onOpen={(e) => canWrite && onEdit(e)}
          emptyText='No recurring entries yet. Click "New recurring entry" to set one up.'
          columns={[
            { key: 'name', header: 'Name', width: 200, value: (e) => e.name },
            { key: 'type', header: 'Type', width: 120, value: (e) => RECURRING_LABEL[e.kind] },
            { key: 'who', header: 'Customer / supplier / bank', width: 200, value: (e) => (e.contactId ? names.get(e.contactId) ?? '' : e.bankCode ? `${e.bankCode} – ${e.description}` : e.description) },
            { key: 'freq', header: 'Frequency', width: 90, value: (e) => FREQUENCY_LABEL[e.frequency] },
            { key: 'amt', header: 'Net amount', width: 100, align: 'right', value: (e) => entryTotal(e), render: (e) => money(entryTotal(e)) },
            { key: 'next', header: 'Next due', width: 95, value: (e) => nextDue(e) ?? '', render: (e) => ukDate(nextDue(e) ?? '') },
            { key: 'end', header: 'Ends', width: 95, value: (e) => e.endDate ?? '', render: (e) => (e.endDate ? ukDate(e.endDate) : 'No end') },
            { key: 'cnt', header: 'Posted', width: 70, align: 'right', value: (e) => e.postedCount },
            {
              key: 'st', header: 'Status', width: 100, value: (e) => (e.active ? 1 : 0),
              render: (e) => (!e.active ? <Badge tone="slate">Suspended</Badge> : !nextDue(e) ? <Badge tone="green">Finished</Badge> : nextDue(e)! <= today() ? <Badge tone="red">Due</Badge> : <Badge tone="purple">Scheduled</Badge>)
            }
          ]}
        />
      </div>
    </div>
  )
}

interface BankLine { accountCode: string; description: string; net: Pence | null; vatCode: string; departmentCode?: string }
interface JLine { accountCode: string; description: string; debit: Pence | null; credit: Pence | null; departmentCode?: string }

function RecurringForm({ data, entry, onDone }: { data: BooksData; entry: RecurringEntry | null; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canWrite = useCan('write')
  const vatOn = !!company?.vatRegistered
  const [kind, setKind] = useState<RecurringKind>(entry?.kind ?? 'SI')
  const [name, setName] = useState(entry?.name ?? '')
  const [frequency, setFrequency] = useState<Frequency>(entry?.frequency ?? 'MONTHLY')
  const [startDate, setStartDate] = useState(entry?.startDate ?? today())
  const [endDate, setEndDate] = useState(entry?.endDate ?? '')
  const [contactId, setContactId] = useState(entry?.contactId ?? '')
  const [bankCode, setBankCode] = useState(entry?.bankCode ?? data.accounts.find((a) => a.group === 'BANK')?.code ?? '')
  const [reference, setReference] = useState(entry?.reference ?? '')
  const [description, setDescription] = useState(entry?.description ?? '')
  const side = kind === 'SI' ? 'SALES' : 'PURCHASES'
  const [itemLines, setItemLines] = useState<EditLine[]>(entry?.itemLines?.map(fromStored) ?? [blankLine(side, vatOn)])
  const [bankLines, setBankLines] = useState<BankLine[]>(entry?.bankLines?.map((l) => ({ ...l, net: l.net })) ?? [{ accountCode: '', description: '', net: null, vatCode: vatOn ? 'S' : 'O' }])
  const [jLines, setJLines] = useState<JLine[]>(entry?.journalLines?.map((l) => ({ accountCode: l.accountCode, description: l.description ?? '', debit: l.debit || null, credit: l.credit || null, departmentCode: l.departmentCode })) ?? [{ accountCode: '', description: '', debit: null, credit: null }, { accountCode: '', description: '', debit: null, credit: null }])
  const contact = data.contacts.find((c) => c.id === contactId)
  const locked = !!entry && entry.postedCount > 0
  const depts = data.departments.some((x) => x.active)
  const jDr = sumPence(jLines.map((l) => l.debit ?? 0))
  const jCr = sumPence(jLines.map((l) => l.credit ?? 0))
  const controls = data.accounts.filter((a) => a.system === 'DEBTORS' || a.system === 'CREDITORS').map((a) => a.code)

  const save = async () => {
    if (!ctx) return
    const base: RecurringInput = { id: entry?.id, kind, name, frequency, startDate, endDate: endDate || undefined, reference, description }
    if (kind === 'SI' || kind === 'PI') Object.assign(base, { contactId, itemLines: toStored(itemLines) })
    else if (kind === 'JOURNAL') Object.assign(base, { journalLines: jLines.filter((l) => l.accountCode).map((l) => ({ accountCode: l.accountCode, description: l.description, debit: l.debit ?? 0, credit: l.credit ?? 0, ...(l.departmentCode ? { departmentCode: l.departmentCode } : {}) })) })
    else Object.assign(base, { bankCode, bankLines: bankLines.filter((l) => l.accountCode && l.net).map((l) => ({ accountCode: l.accountCode, description: l.description, net: l.net ?? 0, vatCode: vatOn ? l.vatCode : 'O', ...(l.departmentCode ? { departmentCode: l.departmentCode } : {}) })) })
    if (await run(() => saveRecurring(ctx, base), 'Recurring entry saved')) onDone()
  }

  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Set up a recurring entry">
        Choose what kind of entry it is, how often it repeats and when it starts. Leave the end date blank if it carries on until you suspend it. The first posting is due on the start date; after that every week, month, quarter or year from it (a start on the 31st falls on the last day of shorter months).
      </BeginnerNote>
      <div className="panel grid grid-cols-4 gap-3 p-3">
        <Field label="Type" required>
          <select className="input" value={kind} disabled={!!entry} onChange={(e) => setKind(e.target.value as RecurringKind)}>
            {Object.entries(RECURRING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Name" required className="col-span-3"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Office rent, Monthly maintenance contract" /></Field>
        <Field label="Frequency" required>
          <select className="input" value={frequency} disabled={locked} onChange={(e) => setFrequency(e.target.value as Frequency)}>
            {Object.entries(FREQUENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="First date (start)" required><input type="date" className="input" value={startDate} disabled={locked} onChange={(e) => setStartDate(e.target.value)} /></Field>
        <Field label="End date" hint="Optional"><DateInput value={endDate} onChange={setEndDate} /></Field>
        <Field label="Reference"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        {(kind === 'SI' || kind === 'PI') && (
          <>
            <Field label={kind === 'SI' ? 'Customer' : 'Supplier'} required className="col-span-2"><ContactSelect data={data} kind={kind === 'SI' ? 'CUSTOMER' : 'SUPPLIER'} value={contactId} onChange={(id) => { setContactId(id); const c = data.contacts.find((x) => x.id === id); setItemLines((ls) => ls.map((l) => (l.description || l.unitPrice ? l : blankLine(side, vatOn, c)))) }} /></Field>
            <Field label="Notes" className="col-span-2"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          </>
        )}
        {(kind === 'BANK_PAYMENT' || kind === 'BANK_RECEIPT') && (
          <>
            <Field label="Bank account" required><BankSelect data={data} value={bankCode} onChange={setBankCode} /></Field>
            <Field label={kind === 'BANK_PAYMENT' ? 'Paid to' : 'Received from'} required className="col-span-3"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
          </>
        )}
        {kind === 'JOURNAL' && <Field label="Description" required className="col-span-4"><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>}
      </div>

      {(kind === 'SI' || kind === 'PI') && <LineEditor data={data} side={side} lines={itemLines} onChange={setItemLines} date={startDate} vatOn={vatOn} contact={contact} />}

      {(kind === 'BANK_PAYMENT' || kind === 'BANK_RECEIPT') && (
        <div className="panel">
          <ReportTable
            head={['Account', 'Details', 'Net', ...(vatOn ? ['VAT code'] : []), ...(depts ? ['Department'] : []), '']}
            align={['l', 'l', 'r', ...(vatOn ? ['l' as const] : []), ...(depts ? ['l' as const] : []), 'l']}
            rows={bankLines.map((l, i) => [
              <AccountSelect key="a" data={data} value={l.accountCode} onChange={(v) => setBankLines((ls) => ls.map((x, j) => (j === i ? { ...x, accountCode: v } : x)))} filter={(a) => a.group !== 'BANK' && !controls.includes(a.code)} />,
              <input key="d" className="input" value={l.description} onChange={(e) => setBankLines((ls) => ls.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />,
              <MoneyInput key="n" value={l.net} onChange={(v) => setBankLines((ls) => ls.map((x, j) => (j === i ? { ...x, net: v } : x)))} />,
              ...(vatOn ? [<VatSelect key="v" data={data} value={l.vatCode} onChange={(v) => setBankLines((ls) => ls.map((x, j) => (j === i ? { ...x, vatCode: v } : x)))} />] : []),
              ...(depts ? [<DepartmentSelect key="dp" data={data} value={l.departmentCode ?? ''} onChange={(v) => setBankLines((ls) => ls.map((x, j) => (j === i ? { ...x, departmentCode: v || undefined } : x)))} />] : []),
              <button key="x" className="text-slate-400 hover:text-red-700 disabled:opacity-30" disabled={bankLines.length === 1} onClick={() => setBankLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button>
            ])}
          />
          <div className="border-t border-slate-200 p-2"><button className="btn" onClick={() => setBankLines((ls) => [...ls, { accountCode: '', description: '', net: null, vatCode: vatOn ? 'S' : 'O' }])}><Plus size={13} /> Add line</button></div>
        </div>
      )}

      {kind === 'JOURNAL' && (
        <div className="panel">
          <ReportTable
            head={['Account', 'Details', 'Debit', 'Credit', ...(depts ? ['Department'] : []), '']}
            align={['l', 'l', 'r', 'r', ...(depts ? ['l' as const] : []), 'l']}
            rows={jLines.map((l, i) => [
              <AccountSelect key="a" data={data} value={l.accountCode} onChange={(v) => setJLines((ls) => ls.map((x, j) => (j === i ? { ...x, accountCode: v } : x)))} filter={(a) => !controls.includes(a.code)} />,
              <input key="d" className="input" value={l.description} onChange={(e) => setJLines((ls) => ls.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} />,
              <MoneyInput key="dr" value={l.debit} onChange={(v) => setJLines((ls) => ls.map((x, j) => (j === i ? { ...x, debit: v, credit: v ? null : x.credit } : x)))} />,
              <MoneyInput key="cr" value={l.credit} onChange={(v) => setJLines((ls) => ls.map((x, j) => (j === i ? { ...x, credit: v, debit: v ? null : x.debit } : x)))} />,
              ...(depts ? [<DepartmentSelect key="dp" data={data} value={l.departmentCode ?? ''} onChange={(v) => setJLines((ls) => ls.map((x, j) => (j === i ? { ...x, departmentCode: v || undefined } : x)))} />] : []),
              <button key="x" className="text-slate-400 hover:text-red-700 disabled:opacity-30" disabled={jLines.length <= 2} onClick={() => setJLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button>
            ])}
            foot={['', jDr === jCr ? 'Balanced' : `Out by ${money(Math.abs(jDr - jCr))}`, money(jDr), money(jCr), ...(depts ? [''] : []), '']}
          />
          <div className="border-t border-slate-200 p-2"><button className="btn" onClick={() => setJLines((ls) => [...ls, { accountCode: '', description: '', debit: null, credit: null }])}><Plus size={13} /> Add line</button></div>
        </div>
      )}

      <div className="flex justify-end gap-2">
        <button className="btn" onClick={onDone}>Cancel</button>
        <button className="btn btn-primary" disabled={!canWrite || !name.trim()} onClick={save}>Save recurring entry</button>
      </div>
    </div>
  )
}

function ProcessDue({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [upTo, setUpTo] = useState(today())
  const due = useMemo(() => dueOccurrences(data, upTo), [data, upTo])
  const [ticked, setTicked] = useState<Set<string> | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [result, setResult] = useState<string[]>([])
  const keys = due.map((o) => `${o.entry.id}@${o.date}`)
  const sel = ticked ?? new Set(keys)
  const names = new Map(data.contacts.map((c) => [c.id, c.name]))
  const chosen = keys.filter((k) => sel.has(k))
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Process recurring entries">
        Everything due on or before the date below. Untick anything you do not want to post now (for example a bill that has not arrived yet), then click <b>Post selected</b>. If an entry was missed for several periods, each missed date is listed so nothing is skipped.
      </BeginnerNote>
      <div className="flex items-center gap-2 text-[12.5px]">
        Show entries due up to <DateInput value={upTo} onChange={(d) => { setUpTo(d); setTicked(null) }} className="w-40" />
        <span className="flex-1" />
        <button className="btn btn-primary" disabled={!canWrite || !chosen.length} onClick={() => setConfirm(true)}>Post selected ({chosen.length})</button>
      </div>
      <div className="panel">
        <ReportTable
          head={['', 'Due date', 'Name', 'Type', 'Customer / supplier / payee', 'Net amount']}
          align={['l', 'l', 'l', 'l', 'l', 'r']}
          rows={due.map((o, i) => [
            <input key="c" type="checkbox" checked={sel.has(keys[i])} onChange={(e) => { const next = new Set(sel); if (e.target.checked) next.add(keys[i]); else next.delete(keys[i]); setTicked(next) }} aria-label={`Post ${o.entry.name} on ${o.date}`} />,
            ukDate(o.date),
            o.entry.name,
            RECURRING_LABEL[o.entry.kind],
            o.entry.contactId ? names.get(o.entry.contactId) ?? '' : o.entry.description,
            money(entryTotal(o.entry))
          ])}
        />
      </div>
      {result.length > 0 && (
        <div className="border border-emerald-300 bg-emerald-50 px-3 py-2 text-[12.5px] text-emerald-900">
          <div className="font-semibold">Posted:</div>
          <ul className="list-disc pl-5">{result.map((r) => <li key={r}>{r}</li>)}</ul>
        </div>
      )}
      {confirm && (
        <Confirm
          title="Post recurring entries"
          confirmLabel="Post"
          message={`Post ${chosen.length} entr${chosen.length === 1 ? 'y' : 'ies'} to the ledgers? Each becomes an ordinary invoice, bill, bank entry or journal.`}
          onConfirm={async () => {
            setConfirm(false)
            if (!ctx) return
            const r = await run(() => processRecurring(ctx, chosen), 'Recurring entries posted')
            if (r) { setResult(r); setTicked(null) }
          }}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  )
}
