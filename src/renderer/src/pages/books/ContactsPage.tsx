import { useState } from 'react'
import { Plus, Printer } from 'lucide-react'
import { DataTable } from '../../components/DataTable'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { contactBalance, emptyContact, ITEM_INFO, itemOutstanding, saveContact, setContactActive } from '../../books/engine'
import { contactStatement } from '../../books/reports'
import type { BooksData, Contact, ContactKind } from '../../books/types'
import { AccountSelect, DateInput, MoneyInput, NoCompany, ReportTable, VatSelect, money, moneyOrBlank, today, ukDate, useBooks, yearRange } from '../../books/ui'
import { PrintArea } from './print'

export function ContactsPage({ kind }: { kind: ContactKind }) {
  const { data, ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [editing, setEditing] = useState<Contact | null>(null)
  const [selected, setSelected] = useState<Contact | null>(null)
  const [statementFor, setStatementFor] = useState<Contact | null>(null)
  const [showInactive, setShowInactive] = useState(false)
  if (!data || !ctx) return <NoCompany />
  const customer = kind === 'CUSTOMER'
  const label = customer ? 'Customer' : 'Supplier'
  const rows = data.contacts
    .filter((c) => c.kind === kind && (showInactive || c.active))
    .map((c) => {
      const balance = contactBalance(data, c.id)
      const overdue = data.items
        .filter((i) => i.contactId === c.id && ITEM_INFO[i.kind].charge && i.dueDate < today())
        .reduce((s, i) => s + itemOutstanding(data, i), 0)
      return { ...c, balance, overdue }
    })
  const current = selected ? rows.find((r) => r.id === selected.id) ?? null : null

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={customer ? 'Customers' : 'Suppliers'}
        subtitle={customer ? 'The sales ledger: who owes the business money' : 'The purchase ledger: who the business owes money to'}
        actions={
          <>
            <label className="mr-2 flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive</label>
            <button className="btn" disabled={!current} onClick={() => current && setStatementFor(current)}><Printer size={13} /> Statement</button>
            <button className="btn" disabled={!current || !canWrite} onClick={() => current && setEditing(current)}>Edit</button>
            <button className="btn" disabled={!current || !canWrite} onClick={() => current && run(() => setContactActive(ctx, current.id, !current.active), current.active ? `${label} made inactive` : `${label} re-activated`)}>
              {current && !current.active ? 'Re-activate' : 'Make inactive'}
            </button>
            <button className="btn btn-primary" disabled={!canWrite} onClick={() => setEditing(emptyContact(kind))}><Plus size={13} /> New {label.toLowerCase()}</button>
          </>
        }
      />
      <div className="p-3 pb-0">
        <BeginnerNote>
          {customer
            ? 'Add each customer once. Their balance goes up when you raise a sales invoice and down when they pay or you give a credit note. Double-click a customer to edit them; select one and click Statement to see everything on their account.'
            : 'Add each supplier once. Their balance goes up when you enter their bill and down when you pay them or receive a credit note.'}
        </BeginnerNote>
      </div>
      <div className="m-3 min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(c) => c.id}
          onSelect={setSelected}
          onOpen={(c) => canWrite && setEditing(c)}
          emptyText={`No ${customer ? 'customers' : 'suppliers'} yet. Click "New ${label.toLowerCase()}" to add one.`}
          columns={[
            { key: 'code', header: 'A/C ref', width: 90, value: (c) => c.code },
            { key: 'name', header: 'Name', width: 260, value: (c) => c.name },
            { key: 'contact', header: 'Contact', width: 150, value: (c) => c.contactName },
            { key: 'phone', header: 'Phone', width: 120, value: (c) => c.phone },
            { key: 'terms', header: 'Terms', width: 70, align: 'right', value: (c) => c.paymentTermsDays, render: (c) => `${c.paymentTermsDays} days` },
            { key: 'limit', header: 'Credit limit', width: 105, align: 'right', value: (c) => c.creditLimit, render: (c) => moneyOrBlank(c.creditLimit) },
            { key: 'bal', header: 'Balance', width: 110, align: 'right', value: (c) => c.balance, render: (c) => money(c.balance) },
            {
              key: 'st', header: 'Status', width: 170, value: (c) => c.overdue,
              render: (c) => (
                <span className="flex gap-1">
                  {c.overdue > 0 && <Badge tone="red">Overdue {money(c.overdue)}</Badge>}
                  {customer && c.creditLimit > 0 && c.balance > c.creditLimit && <Badge tone="amber">Over limit</Badge>}
                  {!c.active && <Badge tone="slate">Inactive</Badge>}
                </span>
              )
            }
          ]}
        />
      </div>
      {editing && (
        <ContactForm
          data={data}
          initial={editing}
          onClose={() => setEditing(null)}
          onSave={async (c) => {
            if (await run(() => saveContact(ctx, c), `${label} saved`)) setEditing(null)
          }}
        />
      )}
      {statementFor && <StatementModal data={data} contact={statementFor} onClose={() => setStatementFor(null)} />}
    </div>
  )
}

function ContactForm({ data, initial, onClose, onSave }: { data: BooksData; initial: Contact; onClose: () => void; onSave: (c: Contact) => void }) {
  const [c, setC] = useState(initial)
  const set = <K extends keyof Contact>(k: K, v: Contact[K]) => setC((x) => ({ ...x, [k]: v }))
  const customer = c.kind === 'CUSTOMER'
  return (
    <Modal
      title={`${initial.id ? 'Edit' : 'New'} ${customer ? 'customer' : 'supplier'}`}
      onClose={onClose}
      width={640}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={() => onSave(c)}>Save</button></>}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Account reference" required hint="Short unique code, e.g. ACME01">
          <input className="input uppercase" value={c.code} maxLength={10} onChange={(e) => set('code', e.target.value.toUpperCase())} autoFocus />
        </Field>
        <Field label="Name" required><input className="input" value={c.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Contact person"><input className="input" value={c.contactName} onChange={(e) => set('contactName', e.target.value)} /></Field>
        <Field label="Email"><input className="input" value={c.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field label="Phone"><input className="input" value={c.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="VAT number"><input className="input" value={c.vatNumber} onChange={(e) => set('vatNumber', e.target.value)} /></Field>
        <Field label="Address line 1"><input className="input" value={c.addressLine1} onChange={(e) => set('addressLine1', e.target.value)} /></Field>
        <Field label="Address line 2"><input className="input" value={c.addressLine2} onChange={(e) => set('addressLine2', e.target.value)} /></Field>
        <Field label="Town/City"><input className="input" value={c.town} onChange={(e) => set('town', e.target.value)} /></Field>
        <Field label="Postcode"><input className="input uppercase" value={c.postcode} onChange={(e) => set('postcode', e.target.value.toUpperCase())} /></Field>
        <Field label="Payment terms (days)" hint="Used to work out the due date of invoices">
          <input className="input" type="number" min={0} max={365} value={c.paymentTermsDays} onChange={(e) => set('paymentTermsDays', Number(e.target.value))} />
        </Field>
        <Field label="Credit limit (£)" hint={customer ? 'Warns you when the balance goes over this' : 'Optional'}>
          <MoneyInput value={c.creditLimit || null} onChange={(v) => set('creditLimit', v ?? 0)} />
        </Field>
        <Field label={customer ? 'Default sales account' : 'Default purchase account'}>
          <AccountSelect data={data} value={c.defaultAccount} onChange={(v) => set('defaultAccount', v)} filter={(a) => (customer ? a.type === 'INCOME' : a.type === 'EXPENSE' || a.group === 'FIXED_ASSET' || a.group === 'CURRENT_ASSET')} />
        </Field>
        <Field label="Default VAT code"><VatSelect data={data} value={c.defaultVatCode} onChange={(v) => set('defaultVatCode', v)} /></Field>
        <Field label="Currency" info="foreignCurrency" hint={initial.id && (initial.currency ?? 'GBP') !== (c.currency ?? 'GBP') ? 'Changing the currency affects new documents only' : 'Invoices and payments for this account are entered in this currency'}>
          <select className="input" value={c.currency ?? 'GBP'} onChange={(e) => set('currency', e.target.value === 'GBP' ? undefined : e.target.value)}>
            <option value="GBP">GBP – Pound sterling</option>
            {data.currencies.filter((x) => x.active || x.code === c.currency).map((x) => <option key={x.code} value={x.code}>{x.code} – {x.name}</option>)}
          </select>
        </Field>
      </div>
    </Modal>
  )
}

function StatementModal({ data, contact, onClose }: { data: BooksData; contact: Contact; onClose: () => void }) {
  const { company } = useApp()
  const def = yearRange(company?.financialYearStartMonth ?? 4)
  const [from, setFrom] = useState(def.from)
  const [to, setTo] = useState(def.to)
  const st = contactStatement(data, contact.id, from, to)
  const customer = contact.kind === 'CUSTOMER'
  return (
    <Modal title={`Statement – ${contact.name}`} onClose={onClose} width={820} footer={<><button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button><button className="btn" onClick={onClose}>Close</button></>}>
      <div className="mb-2 flex gap-3">
        <Field label="From"><DateInput value={from} onChange={setFrom} /></Field>
        <Field label="To"><DateInput value={to} onChange={setTo} /></Field>
      </div>
      <PrintArea>
        <div className="mb-3 flex justify-between text-[12.5px]">
          <div>
            <div className="text-[15px] font-semibold">{company?.name}</div>
            <div>{company?.addressLine1}, {company?.town} {company?.postcode}</div>
          </div>
          <div className="text-right">
            <div className="text-[15px] font-semibold">Statement of account</div>
            <div>{contact.code} – {contact.name}</div>
            <div>{ukDate(from)} to {ukDate(to)}</div>
          </div>
        </div>
        <ReportTable
          head={['Date', 'Type', 'Number', 'Reference', customer ? 'Charges' : 'Bills', customer ? 'Payments/credits' : 'Payments/credits', 'Balance', 'Outstanding']}
          align={['l', 'l', 'l', 'l', 'r', 'r', 'r', 'r']}
          rows={[
            [ukDate(from), '', '', 'Brought forward', '', '', money(st.opening), ''],
            ...st.rows.map((r) => [ukDate(r.item.date), ITEM_INFO[r.item.kind].label, r.item.number, r.item.reference, moneyOrBlank(r.debit), moneyOrBlank(r.credit), money(r.balance), moneyOrBlank(itemOutstanding(data, r.item))])
          ]}
          foot={['', '', '', customer ? 'Amount owed to us' : 'Amount we owe', '', '', money(st.closing), '']}
        />
      </PrintArea>
    </Modal>
  )
}
