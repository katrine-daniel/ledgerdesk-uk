import { useState } from 'react'
import { Printer } from 'lucide-react'
import { sumPence } from '@shared/money'
import type { CompanyDetail } from '@shared/ipc-contract'
import { DataTable } from '../../components/DataTable'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { ITEM_INFO } from '../../books/engine'
import { overdueAccounts, overdueItems, recordReminder, REMINDER_GAP_DAYS, REMINDER_LABEL, reminderWording, type OverdueAccount } from '../../books/credit'
import { agedReport, contactStatement } from '../../books/reports'
import type { BooksData, Contact } from '../../books/types'
import { ContactSelect, DateInput, Figure, NoCompany, ReportTable, SubTabs, money, today, ukDate, useBooks } from '../../books/ui'
import { PrintArea } from './print'

type Tab = 'overdue' | 'letters' | 'statements'

export function CreditControlPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('overdue')
  const [statementFor, setStatementFor] = useState('')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Credit Control" info="creditControl" subtitle="Chase overdue customers: who owes what, how late it is, reminder letters and statements" />
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'overdue', label: 'Overdue accounts' }, { id: 'letters', label: 'Letters sent' }, { id: 'statements', label: 'Customer statements' }]} />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'overdue' && <Overdue data={data} onStatement={(id) => { setStatementFor(id); setTab('statements') }} />}
        {tab === 'letters' && <Letters data={data} />}
        {tab === 'statements' && <Statements key={statementFor} data={data} initial={statementFor} />}
      </div>
    </div>
  )
}

function Overdue({ data, onStatement }: { data: BooksData; onStatement: (contactId: string) => void }) {
  const [asAt, setAsAt] = useState(today())
  const [selected, setSelected] = useState<OverdueAccount | null>(null)
  const [letter, setLetter] = useState<{ account: OverdueAccount; level: 1 | 2 | 3 } | null>(null)
  const rows = overdueAccounts(data, asAt)
  const current = selected ? rows.find((r) => r.contact.id === selected.contact.id) ?? null : null
  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <BeginnerNote title="Credit control">
        Every customer with an invoice past its due date, worst first. Select a customer to see the overdue invoices and how many days late each one is. The usual routine is a polite <b>1st reminder</b>, then a firmer <b>2nd reminder</b> and finally a <b>final reminder</b> warning of further action, at least {REMINDER_GAP_DAYS} days apart. Letters can be printed or saved as PDF (choose "Save as PDF" in the print dialog). Sending a letter is recorded in the Audit Trail but posts nothing.
      </BeginnerNote>
      <div className="flex items-center gap-3 text-[12.5px]">
        Overdue as at <DateInput value={asAt} onChange={setAsAt} className="w-40" />
        <span className="flex-1" />
        <Figure label="Customers overdue" value={String(rows.length)} />
        <Figure label="Total overdue" value={money(sumPence(rows.map((r) => r.overdue)))} tone={rows.length ? 'red' : undefined} />
      </div>
      <div className="min-h-[180px] flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(r) => r.contact.id}
          onSelect={setSelected}
          emptyText="No customer has an overdue invoice on this date."
          columns={[
            { key: 'code', header: 'A/C', width: 90, value: (r) => r.contact.code },
            { key: 'name', header: 'Customer', width: 200, value: (r) => r.contact.name },
            { key: 'bal', header: 'Balance', width: 100, align: 'right', value: (r) => r.balance, render: (r) => money(r.balance) },
            { key: 'od', header: 'Overdue', width: 100, align: 'right', value: (r) => r.overdue, render: (r) => <span className="font-semibold text-red-700">{money(r.overdue)}</span> },
            { key: 'days', header: 'Oldest (days late)', width: 110, align: 'right', value: (r) => r.oldestDays },
            { key: 'lim', header: 'Credit limit', width: 100, align: 'right', value: (r) => r.contact.creditLimit, render: (r) => (r.contact.creditLimit ? <span className={r.overLimit ? 'font-semibold text-red-700' : ''}>{money(r.contact.creditLimit)}</span> : '—') },
            { key: 'last', header: 'Last letter', width: 150, value: (r) => r.lastReminder?.date ?? '', render: (r) => (r.lastReminder ? `${REMINDER_LABEL[r.lastReminder.level]} ${ukDate(r.lastReminder.date)}` : 'None') },
            { key: 'next', header: 'Suggested', width: 120, value: (r) => r.suggested ?? 9, render: (r) => (r.suggested ? <Badge tone={r.suggested === 3 ? 'red' : 'amber'}>{REMINDER_LABEL[r.suggested]}</Badge> : <span className="text-slate-500">Wait</span>) }
          ]}
        />
      </div>
      {current && (
        <div className="panel">
          <div className="panel-title flex items-center gap-2">
            Overdue invoices – {current.contact.name}
            {current.unallocated > 0 && <span className="font-normal text-amber-700">· {money(current.unallocated)} unallocated payment/credit: allocate it first in Sales & Invoicing</span>}
            <span className="flex-1" />
            {([1, 2, 3] as const).map((l) => (
              <button key={l} className={`btn ${current.suggested === l ? 'btn-primary' : ''}`} onClick={() => setLetter({ account: current, level: l })}>{REMINDER_LABEL[l]}…</button>
            ))}
            <button className="btn" onClick={() => onStatement(current.contact.id)}>Statement…</button>
          </div>
          <ReportTable
            head={['Invoice', 'Date', 'Due', 'Days overdue', 'Original', 'Outstanding']}
            align={['l', 'l', 'l', 'r', 'r', 'r']}
            rows={current.items.map((x) => [`${ITEM_INFO[x.item.kind].label} ${x.item.number}`, ukDate(x.item.date), ukDate(x.item.dueDate), <span key="d" className={x.daysOverdue > 60 ? 'font-semibold text-red-700' : ''}>{x.daysOverdue}</span>, money(x.item.gross), money(x.outstanding)])}
            foot={['', '', '', '', 'Total overdue', money(current.overdue)]}
          />
        </div>
      )}
      {letter && <LetterModal data={data} contact={letter.account.contact} level={letter.level} initialDate={asAt} onClose={() => setLetter(null)} />}
    </div>
  )
}

function LetterHead({ company }: { company: CompanyDetail | null }) {
  return (
    <div className="mb-4 text-right text-[12px]">
      <div className="text-[16px] font-semibold text-navy-900">{company?.tradingName || company?.name}</div>
      <div>{company?.addressLine1}</div>
      {company?.addressLine2 && <div>{company.addressLine2}</div>}
      <div>{company?.town} {company?.postcode}</div>
      {company?.phone && <div>Tel {company.phone}</div>}
      {company?.email && <div>{company.email}</div>}
    </div>
  )
}

function Address({ c }: { c: Contact }) {
  return (
    <div className="text-[12.5px]">
      {c.contactName && <div>{c.contactName}</div>}
      <div className="font-semibold">{c.name}</div>
      {c.addressLine1 && <div>{c.addressLine1}</div>}
      {c.addressLine2 && <div>{c.addressLine2}</div>}
      <div>{c.town} {c.postcode}</div>
    </div>
  )
}

function LetterModal({ data, contact, level, initialDate, onClose }: { data: BooksData; contact: Contact; level: 1 | 2 | 3; initialDate: string; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canWrite = useCan('write')
  const [date, setDate] = useState(initialDate)
  const items = overdueItems(data, contact.id, date)
  const total = sumPence(items.map((x) => x.outstanding))
  const w = reminderWording(level, company?.name ?? '')
  return (
    <Modal
      title={`${REMINDER_LABEL[level]} – ${contact.name}`}
      onClose={onClose}
      width={800}
      footer={
        <>
          <span className="mr-auto flex items-center gap-2 text-[12.5px]">Letter date <DateInput value={date} onChange={setDate} className="w-40" /></span>
          <button className="btn" onClick={() => window.print()}><Printer size={13} /> Print / save as PDF</button>
          <button className="btn btn-primary" disabled={!canWrite || !items.length} onClick={async () => { if (ctx && (await run(() => recordReminder(ctx, contact.id, level, date).then(() => true), `${REMINDER_LABEL[level]} recorded`))) onClose() }}>Record as sent</button>
        </>
      }
    >
      <PrintArea>
        <div className="p-2 text-[12.5px] leading-relaxed">
          <LetterHead company={company} />
          <Address c={contact} />
          <div className="my-3">{ukDate(date)}</div>
          <div className="mb-2">Account: <b>{contact.code}</b></div>
          <div className="mb-2">{contact.contactName ? `Dear ${contact.contactName}` : 'Dear Sir or Madam'},</div>
          <div className="mb-2 font-semibold">{w.subject}</div>
          <p className="mb-2">{w.body[0]}</p>
          <ReportTable
            head={['Invoice', 'Date', 'Due date', 'Days overdue', 'Amount due']}
            align={['l', 'l', 'l', 'r', 'r']}
            rows={items.map((x) => [x.item.number, ukDate(x.item.date), ukDate(x.item.dueDate), String(x.daysOverdue), money(x.outstanding)])}
            foot={['', '', '', 'Total overdue', money(total)]}
          />
          {w.body.slice(1).map((p) => <p key={p} className="mt-2">{p}</p>)}
          <p className="mt-4">{contact.contactName ? 'Yours sincerely' : 'Yours faithfully'},</p>
          <p className="mt-8">Credit Control<br />{company?.name}</p>
          <p className="mt-4 text-[10.5px] text-slate-500">Training document produced by LedgerDesk UK – not for statutory use.</p>
        </div>
      </PrintArea>
    </Modal>
  )
}

function Letters({ data }: { data: BooksData }) {
  const names = new Map(data.contacts.map((c) => [c.id, c.name]))
  const rows = [...data.reminders].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  return (
    <div className="flex h-full flex-col p-3">
      <BeginnerNote title="Letters sent">A record of every reminder letter, so you know where each customer is in the chasing cycle.</BeginnerNote>
      <div className="mt-2 min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          emptyText="No reminder letters have been recorded yet."
          columns={[
            { key: 'date', header: 'Date', width: 95, value: (r) => r.date, render: (r) => ukDate(r.date) },
            { key: 'c', header: 'Customer', width: 220, value: (r) => names.get(r.contactId) ?? '' },
            { key: 'l', header: 'Letter', width: 130, value: (r) => r.level, render: (r) => <Badge tone={r.level === 3 ? 'red' : 'amber'}>{REMINDER_LABEL[r.level]}</Badge> },
            { key: 'n', header: 'Invoices', width: 80, align: 'right', value: (r) => r.itemIds.length },
            { key: 'a', header: 'Overdue at the time', width: 130, align: 'right', value: (r) => r.amount, render: (r) => money(r.amount) },
            { key: 'u', header: 'Sent by', width: 140, value: (r) => r.createdBy }
          ]}
        />
      </div>
    </div>
  )
}

function Statements({ data, initial }: { data: BooksData; initial: string }) {
  const { company } = useApp()
  const [contactId, setContactId] = useState(initial)
  const [to, setTo] = useState(today())
  const [from, setFrom] = useState(() => { const d = new Date(); d.setMonth(d.getMonth() - 3); return d.toISOString().slice(0, 10) })
  const contact = data.contacts.find((c) => c.id === contactId)
  const st = contact ? contactStatement(data, contact.id, from, to) : null
  const aged = contact ? agedReport(data, 'CUSTOMER', to).find((r) => r.contactId === contact.id) : undefined
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Customer statement">
        A statement lists everything on the customer's account for a period (invoices, credit notes and payments) with a running balance, plus how much of the balance is overdue. Send one with a reminder, or monthly to every customer with a balance.
      </BeginnerNote>
      <div className="panel grid grid-cols-4 gap-3 p-3">
        <Field label="Customer" required className="col-span-2"><ContactSelect data={data} kind="CUSTOMER" value={contactId} onChange={setContactId} /></Field>
        <Field label="From"><DateInput value={from} onChange={setFrom} /></Field>
        <Field label="To (statement date)"><DateInput value={to} onChange={setTo} /></Field>
      </div>
      {contact && st && (
        <>
          <div className="flex justify-end"><button className="btn" onClick={() => window.print()}><Printer size={13} /> Print / save as PDF</button></div>
          <PrintArea>
            <div className="panel p-4 text-[12.5px]">
              <div className="flex justify-between">
                <Address c={contact} />
                <LetterHead company={company} />
              </div>
              <div className="my-2 text-[18px] font-semibold uppercase">Statement</div>
              <div className="mb-2">Account {contact.code} · {ukDate(from)} to {ukDate(to)}</div>
              <ReportTable
                head={['Date', 'Type', 'Number', 'Reference', 'Debit', 'Credit', 'Balance']}
                align={['l', 'l', 'l', 'l', 'r', 'r', 'r']}
                rows={[
                  ['', 'Balance brought forward', '', '', '', '', money(st.opening)],
                  ...st.rows.map((r) => [ukDate(r.item.date), ITEM_INFO[r.item.kind].label, r.item.number, r.item.reference, r.debit ? money(r.debit) : '', r.credit ? money(r.credit) : '', money(r.balance)])
                ]}
                foot={['', '', '', '', '', 'Amount due', money(st.closing)]}
              />
              <div className="mt-3">
                <ReportTable
                  head={['Current', '1–30 days overdue', '31–60 days', '61–90 days', 'Over 90 days', 'Total']}
                  align={['r', 'r', 'r', 'r', 'r', 'r']}
                  rows={[[money(aged?.current ?? 0), money(aged?.d30 ?? 0), money(aged?.d60 ?? 0), money(aged?.d90 ?? 0), money(aged?.older ?? 0), money(aged?.total ?? 0)]]}
                />
              </div>
              <div className="mt-3 text-[10.5px] text-slate-500">Training document produced by LedgerDesk UK – not for statutory use.</div>
            </div>
          </PrintArea>
        </>
      )}
    </div>
  )
}
