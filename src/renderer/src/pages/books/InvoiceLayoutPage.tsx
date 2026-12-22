import { useState } from 'react'
import { ImagePlus, Trash2 } from 'lucide-react'
import { BeginnerNote, Field, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { MAX_LOGO_BYTES, saveInvoiceLayout } from '../../books/layout'
import type { BooksData, InvoiceLayout, Item } from '../../books/types'
import { NoCompany, today, useBooks } from '../../books/ui'
import { InvoiceDocument } from './InvoiceDocument'

/** A made-up invoice used only for the preview; nothing is posted. */
function previewItem(data: BooksData): Item {
  const real = [...data.items].filter((i) => i.kind === 'SI' && !i.voided).sort((a, b) => b.date.localeCompare(a.date))[0]
  if (real) return real
  return {
    id: 'preview', kind: 'SI', contactId: '', number: 'INV-PREVIEW', date: today(), dueDate: today(), reference: 'PO 1234', description: '',
    lines: [
      { description: 'Ergonomic office chair', quantity: 200, unitPrice: 18500, net: 37000, vatCode: 'S', vat: 7400, accountCode: '4000' },
      { description: 'Delivery and installation (per hour)', quantity: 150, unitPrice: 4500, net: 6750, vatCode: 'S', vat: 1350, accountCode: '4010' }
    ],
    net: 43750, vat: 8750, gross: 52500, txnId: ''
  } as Item
}

export function InvoiceLayoutPage() {
  const { data, ctx } = useBooks()
  const { company, run, notify } = useApp()
  const canManage = useCan('manage')
  const [form, setForm] = useState<InvoiceLayout | null>(null)
  if (!data || !ctx || !company) return <NoCompany />
  const l = form ?? data.invoiceLayout
  const set = <K extends keyof InvoiceLayout>(k: K, v: InvoiceLayout[K]) => setForm({ ...l, [k]: v })
  const item = previewItem(data)
  const contact = data.contacts.find((c) => c.id === item.contactId) ?? { id: '', kind: 'CUSTOMER', code: 'SAMPLE01', name: 'Sample Customer Ltd', contactName: 'Accounts', addressLine1: '1 Example Street', addressLine2: '', town: 'Leicester', postcode: 'LE1 1AA', email: '', phone: '', vatNumber: '', creditLimit: 0, paymentTermsDays: 30, defaultAccount: '4000', defaultVatCode: 'S', active: true, createdAt: '' }
  const onLogo = (f: File) => {
    if (f.size > MAX_LOGO_BYTES) return notify('error', 'The logo is too large: use an image under 150 KB')
    if (!/^image\/(png|jpeg|svg\+xml)$/.test(f.type)) return notify('error', 'The logo must be a PNG, JPEG or SVG image')
    const r = new FileReader()
    r.onload = () => set('logoDataUrl', String(r.result))
    r.readAsDataURL(f)
  }
  const dirty = form !== null
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Invoice Layout" info="invoiceLayout" subtitle="Logo, colour, payment details and footer for printed invoices, credit notes and bills" />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,420px)_1fr] gap-3 overflow-auto p-3">
        <div className="space-y-3">
          <BeginnerNote title="Your invoice layout">
            Set up how your invoices look once and every printed invoice uses it. Add your logo, choose a colour, and give your bank details so customers know how to pay. A UK VAT invoice must show your name and address, VAT number, invoice number, date (tax point), the customer's name and address, a description of each item, the VAT rate and the VAT total: LedgerDesk prints all of these for you.
          </BeginnerNote>
          <div className="panel space-y-3 p-3">
            <Field label="Logo" hint="PNG, JPEG or SVG under 150 KB. Shown top left.">
              <div className="flex items-center gap-2">
                {l.logoDataUrl && <img src={l.logoDataUrl} alt="Current logo" className="h-10 max-w-28 border border-slate-200 object-contain" />}
                <label className={`btn ${canManage ? '' : 'pointer-events-none opacity-50'}`}>
                  <ImagePlus size={13} /> {l.logoDataUrl ? 'Change' : 'Upload'} logo
                  <input type="file" accept="image/png,image/jpeg,image/svg+xml" className="hidden" disabled={!canManage} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onLogo(f) }} />
                </label>
                {l.logoDataUrl && <button className="btn" disabled={!canManage} onClick={() => set('logoDataUrl', '')}><Trash2 size={13} /> Remove</button>}
              </div>
            </Field>
            <Field label="Colour">
              <div className="flex items-center gap-2">
                <input type="color" aria-label="Accent colour" value={l.accentColour} disabled={!canManage} onChange={(e) => set('accentColour', e.target.value)} className="h-8 w-12 cursor-pointer border border-slate-300" />
                <input className="input w-28 num" value={l.accentColour} disabled={!canManage} onChange={(e) => set('accentColour', e.target.value)} />
              </div>
            </Field>
            <div className="flex gap-4 text-[12.5px]">
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={l.showDueDate} disabled={!canManage} onChange={(e) => set('showDueDate', e.target.checked)} /> Show due date</label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={l.showRemittance} disabled={!canManage} onChange={(e) => set('showRemittance', e.target.checked)} /> Tear-off remittance slip</label>
            </div>
          </div>
          <div className="panel space-y-3 p-3">
            <div className="text-[12px] font-semibold uppercase text-slate-600">How customers pay you</div>
            <Field label="Bank name"><input className="input" value={l.bankName} disabled={!canManage} onChange={(e) => set('bankName', e.target.value)} /></Field>
            <Field label="Account name"><input className="input" value={l.accountName} disabled={!canManage} onChange={(e) => set('accountName', e.target.value)} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Sort code" hint="e.g. 12-34-56"><input className="input num" value={l.sortCode} disabled={!canManage} onChange={(e) => set('sortCode', e.target.value)} /></Field>
              <Field label="Account number" hint="8 digits"><input className="input num" value={l.accountNumber} disabled={!canManage} onChange={(e) => set('accountNumber', e.target.value)} /></Field>
            </div>
            <Field label="Payment note"><input className="input" value={l.paymentNote} disabled={!canManage} onChange={(e) => set('paymentNote', e.target.value)} /></Field>
            <div className="text-[11.5px] text-slate-500">In the training company use made-up details only.</div>
          </div>
          <div className="panel space-y-3 p-3">
            <Field label="Footer text" hint="For example terms of trade or a thank-you message. The company number and VAT number are added automatically.">
              <textarea className="input h-20" value={l.footerText} disabled={!canManage} onChange={(e) => set('footerText', e.target.value)} />
            </Field>
          </div>
          <div className="flex gap-2">
            <button className="btn btn-primary" disabled={!canManage || !dirty} onClick={async () => { if (await run(() => saveInvoiceLayout(ctx, l), 'Invoice layout saved')) setForm(null) }}>Save layout</button>
            <button className="btn" disabled={!dirty} onClick={() => setForm(null)}>Discard changes</button>
            {!canManage && <span className="self-center text-[12px] text-slate-500">Only an Administrator or Accountant can change the layout.</span>}
          </div>
        </div>
        <div className="min-w-0">
          <div className="mb-1 text-[12px] font-semibold uppercase text-slate-600">Preview {item.id === 'preview' ? '(example invoice, nothing is posted)' : `(your latest invoice ${item.number})`}</div>
          <div className="panel bg-white p-5 shadow-sm">
            <InvoiceDocument company={company} item={item} contact={contact as never} layout={l} />
          </div>
        </div>
      </div>
    </div>
  )
}
