import { useState } from 'react'
import { Download, Plus, Printer } from 'lucide-react'
import { DataTable } from '../../components/DataTable'
import { BeginnerNote, Badge, Confirm, Field, InfoTip, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { downloadCsv } from '../../books/reports'
import {
  adjustStock,
  averageCost,
  emptyProduct,
  lowStock,
  MOVE_LABEL,
  postStockValuation,
  PRODUCT_TYPE_LABEL,
  saveProduct,
  setProductActive,
  stockJournalNeeded,
  stockPosition,
  stockValuation
} from '../../books/stock'
import type { BooksData, Product } from '../../books/types'
import { AccountSelect, ContactSelect, DateInput, Figure, MoneyInput, NoCompany, ReportTable, SubTabs, VatSelect, money, today, ukDate, useBooks } from '../../books/ui'
import { PrintArea } from './print'

type Tab = 'list' | 'adjust' | 'movements' | 'valuation' | 'low'

/** Quantity in hundredths shown as a plain number (1.5, 12). */
export const qty = (h: number) => (h / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 })
/** Parse a typed quantity into hundredths; NaN when invalid. */
export const parseQty = (s: string) => {
  const n = Number(s.replace(/,/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) : NaN
}

export function ProductsPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('list')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Products" info="product" subtitle="Products and services you sell or buy, stock levels and stock valuation" />
      <SubTabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'list', label: 'Product list' },
          { id: 'adjust', label: 'Stock adjustment' },
          { id: 'movements', label: 'Stock movements' },
          { id: 'valuation', label: 'Stock valuation' },
          { id: 'low', label: 'Low stock' }
        ]}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'list' && <ProductList data={data} />}
        {tab === 'adjust' && <AdjustForm data={data} onDone={() => setTab('movements')} />}
        {tab === 'movements' && <Movements data={data} />}
        {tab === 'valuation' && <Valuation data={data} />}
        {tab === 'low' && <LowStock data={data} />}
      </div>
    </div>
  )
}

function ProductList({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [editing, setEditing] = useState<Product | null>(null)
  const [selected, setSelected] = useState<Product | null>(null)
  const [showInactive, setShowInactive] = useState(false)
  const rows = data.products
    .filter((p) => showInactive || p.active)
    .map((p) => ({ ...p, ...stockPosition(data, p.id) }))
    .sort((a, b) => a.code.localeCompare(b.code))
  const current = selected ? data.products.find((p) => p.id === selected.id) ?? null : null
  return (
    <div className="flex h-full flex-col p-3">
      <BeginnerNote title="Products and services">
        Set up each thing you sell or buy once, with its prices, VAT code and nominal accounts. When you pick a product on an invoice or bill, those details fill in for you. For <b>stock items</b> LedgerDesk also keeps count: a sales invoice takes stock out, a supplier bill (or goods received) puts it in. Non-stock items and services are not counted.
      </BeginnerNote>
      <div className="my-2 flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-[12px]"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive</label>
        <span className="flex-1" />
        <button className="btn" disabled={!current || !canWrite} onClick={() => current && setEditing(current)}>Edit</button>
        <button className="btn" disabled={!current || !canWrite || !ctx} onClick={() => current && ctx && run(() => setProductActive(ctx, current.id, !current.active), current.active ? 'Product made inactive' : 'Product re-activated')}>
          {current && !current.active ? 'Re-activate' : 'Make inactive'}
        </button>
        <button className="btn btn-primary" disabled={!canWrite} onClick={() => setEditing(emptyProduct())}><Plus size={13} /> New product</button>
      </div>
      <div className="min-h-0 flex-1 border border-slate-300 bg-white">
        <DataTable
          rows={rows}
          rowKey={(p) => p.id}
          onSelect={setSelected}
          onOpen={(p) => canWrite && setEditing(p)}
          emptyText='No products yet. Click "New product" to add one.'
          columns={[
            { key: 'code', header: 'Code', width: 110, value: (p) => p.code },
            { key: 'desc', header: 'Description', width: 240, value: (p) => p.description },
            { key: 'type', header: 'Type', width: 110, value: (p) => PRODUCT_TYPE_LABEL[p.type] },
            { key: 'sp', header: 'Sales price', width: 100, align: 'right', value: (p) => p.salesPrice, render: (p) => money(p.salesPrice) },
            { key: 'cp', header: 'Cost price', width: 100, align: 'right', value: (p) => p.costPrice, render: (p) => money(p.costPrice) },
            { key: 'vat', header: 'VAT', width: 50, value: (p) => p.vatCode },
            { key: 'qty', header: 'In stock', width: 90, align: 'right', value: (p) => p.quantity, render: (p) => (p.type === 'STOCK' ? `${qty(p.quantity)} ${p.unit}` : '') },
            { key: 'val', header: 'Stock value', width: 105, align: 'right', value: (p) => p.value, render: (p) => (p.type === 'STOCK' ? money(p.value) : '') },
            {
              key: 'st', header: 'Status', width: 120, value: (p) => (p.active ? 1 : 0),
              render: (p) => (
                <span className="flex gap-1">
                  {p.type === 'STOCK' && p.active && p.quantity <= p.reorderLevel && <Badge tone={p.quantity <= 0 ? 'red' : 'amber'}>{p.quantity <= 0 ? 'Out of stock' : 'Re-order'}</Badge>}
                  {!p.active && <Badge tone="slate">Inactive</Badge>}
                </span>
              )
            }
          ]}
        />
      </div>
      {editing && <ProductForm data={data} product={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function ProductForm({ data, product, onClose }: { data: BooksData; product: Product; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const [p, setP] = useState<Product>(product)
  const [reorder, setReorder] = useState(qty(product.reorderLevel))
  const [reorderQty, setReorderQty] = useState(qty(product.reorderQuantity))
  const set = (patch: Partial<Product>) => setP((x) => ({ ...x, ...patch }))
  const save = async () => {
    if (!ctx) return
    const r = parseQty(reorder || '0')
    const rq = parseQty(reorderQty || '0')
    const saved = await run(() => saveProduct(ctx, { ...p, reorderLevel: Number.isNaN(r) ? -1 : r, reorderQuantity: Number.isNaN(rq) ? -1 : rq }), 'Product saved')
    if (saved) onClose()
  }
  return (
    <Modal
      title={product.id ? `Edit product ${product.code}` : 'New product'}
      onClose={onClose}
      width={720}
      footer={
        <>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save}>Save</button>
        </>
      }
    >
      <div className="grid grid-cols-3 gap-3">
        <Field label="Product code" required hint="e.g. CHAIR-01"><input className="input" value={p.code} onChange={(e) => set({ code: e.target.value })} autoFocus /></Field>
        <Field label="Description" required className="col-span-2"><input className="input" value={p.description} onChange={(e) => set({ description: e.target.value })} /></Field>
        <Field label="Type" info="stockItem">
          <select className="input" value={p.type} onChange={(e) => set({ type: e.target.value as Product['type'] })}>
            <option value="STOCK">Stock item (count quantities)</option>
            <option value="NON_STOCK">Non-stock item</option>
            <option value="SERVICE">Service</option>
          </select>
        </Field>
        <Field label="Unit" hint="each, box, hour…"><input className="input" value={p.unit} onChange={(e) => set({ unit: e.target.value })} /></Field>
        <Field label="VAT code"><VatSelect data={data} value={p.vatCode} onChange={(v) => set({ vatCode: v })} /></Field>
        <Field label="Sales price (excluding VAT)"><MoneyInput value={p.salesPrice} onChange={(v) => set({ salesPrice: v ?? 0 })} /></Field>
        <Field label="Cost price (excluding VAT)" hint="Used to value stock before any is bought"><MoneyInput value={p.costPrice} onChange={(v) => set({ costPrice: v ?? 0 })} /></Field>
        <div />
        <Field label="Sales nominal account"><AccountSelect data={data} value={p.salesAccount} onChange={(v) => set({ salesAccount: v })} filter={(a) => a.type === 'INCOME'} /></Field>
        <Field label="Purchase nominal account"><AccountSelect data={data} value={p.purchaseAccount} onChange={(v) => set({ purchaseAccount: v })} filter={(a) => a.type === 'EXPENSE' || a.group === 'CURRENT_ASSET'} /></Field>
        <Field label="Preferred supplier"><ContactSelect data={data} kind="SUPPLIER" value={p.preferredSupplierId ?? ''} onChange={(v) => set({ preferredSupplierId: v || undefined })} /></Field>
        {p.type === 'STOCK' && (
          <>
            <Field label="Re-order level" info="reorderLevel" hint="Warn when stock falls to this"><input className="input num text-right" value={reorder} onChange={(e) => setReorder(e.target.value)} /></Field>
            <Field label="Re-order quantity" hint="How many to order"><input className="input num text-right" value={reorderQty} onChange={(e) => setReorderQty(e.target.value)} /></Field>
          </>
        )}
      </div>
      {!product.id && p.type === 'STOCK' && <p className="mt-3 text-[12px] text-slate-600">To record stock you already hold, save the product and use Stock adjustment → Opening stock.</p>}
    </Modal>
  )
}

function AdjustForm({ data, onDone }: { data: BooksData; onDone: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const stockItems = data.products.filter((p) => p.type === 'STOCK' && p.active).sort((a, b) => a.code.localeCompare(b.code))
  const [productId, setProductId] = useState('')
  const [type, setType] = useState<'OPENING' | 'ADJ_IN' | 'ADJ_OUT'>('ADJ_IN')
  const [date, setDate] = useState(today())
  const [quantity, setQuantity] = useState('')
  const [unitCost, setUnitCost] = useState<number | null>(null)
  const [reason, setReason] = useState('')
  const product = stockItems.find((p) => p.id === productId)
  const pos = product ? stockPosition(data, product.id) : null
  const save = async () => {
    if (!ctx || !product) return
    const ok = await run(() => adjustStock(ctx, { productId, date, type, quantity: parseQty(quantity), unitCost: type === 'ADJ_OUT' ? undefined : unitCost ?? undefined, reason }).then(() => true), 'Stock adjusted')
    if (ok) onDone()
  }
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Stock adjustments">
        Use an adjustment when the stock count changes for a reason other than a sale or purchase: opening stock when you start, a stock take that finds more or fewer items, or goods that are damaged, lost or used in the business. Adjustments change quantities and the stock valuation; they do not post to the nominal ledger until you use <b>Stock valuation → Post stock valuation</b>.
      </BeginnerNote>
      <div className="panel grid grid-cols-4 gap-3 p-3">
        <Field label="Product" required className="col-span-2">
          <select className="input" value={productId} onChange={(e) => { setProductId(e.target.value); setUnitCost(stockItems.find((p) => p.id === e.target.value)?.costPrice ?? null) }}>
            <option value="">Choose stock item…</option>
            {stockItems.map((p) => <option key={p.id} value={p.id}>{p.code} – {p.description}</option>)}
          </select>
        </Field>
        <Field label="Type">
          <select className="input" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="OPENING">Opening stock (in)</option>
            <option value="ADJ_IN">Adjustment in</option>
            <option value="ADJ_OUT">Adjustment out</option>
          </select>
        </Field>
        <Field label="Date" required><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Quantity" required hint={product ? `In stock now: ${qty(pos!.quantity)} ${product.unit}` : undefined}><input className="input num text-right" value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
        {type !== 'ADJ_OUT' ? (
          <Field label="Cost per unit" info="averageCost" hint="Excluding VAT"><MoneyInput value={unitCost} onChange={setUnitCost} /></Field>
        ) : (
          <Field label="Cost per unit" hint="Taken at the average cost"><input className="input num text-right" disabled value={product ? money(averageCost(data, product)) : ''} /></Field>
        )}
        <Field label="Reason" required className="col-span-2"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Stock take 31/03/2027, damaged in transit" /></Field>
      </div>
      <div className="flex justify-end gap-2">
        <button className="btn btn-primary" disabled={!canWrite || !product || !quantity || !reason.trim()} onClick={save}>Save adjustment</button>
      </div>
    </div>
  )
}

function Movements({ data }: { data: BooksData }) {
  const [productId, setProductId] = useState('')
  const products = data.products.filter((p) => p.type === 'STOCK').sort((a, b) => a.code.localeCompare(b.code))
  const moves = data.stockMoves.filter((m) => !productId || m.productId === productId).sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)
  const byId = new Map(data.products.map((p) => [p.id, p]))
  let runQty = 0
  let runVal = 0
  const rows = moves.map((m) => {
    runQty += m.quantity
    runVal += m.cost
    const p = byId.get(m.productId)
    return [ukDate(m.date), p?.code ?? '', MOVE_LABEL[m.type], m.reference, m.reason, m.quantity > 0 ? qty(m.quantity) : '', m.quantity < 0 ? qty(-m.quantity) : '', money(m.cost), productId ? qty(runQty) : '', productId ? money(runVal) : '']
  })
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Stock movements">Every change to stock, oldest first: what came in, what went out, and why. Choose one product to see its running quantity and value.</BeginnerNote>
      <div className="flex items-center gap-2 text-[12.5px]">
        Product
        <select className="input w-80" value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">All stock items</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.code} – {p.description}</option>)}
        </select>
      </div>
      <div className="panel">
        <ReportTable head={['Date', 'Product', 'Type', 'Reference', 'Details', 'In', 'Out', 'Value change', 'Qty after', 'Value after']} align={['l', 'l', 'l', 'l', 'l', 'r', 'r', 'r', 'r', 'r']} rows={rows} />
      </div>
    </div>
  )
}

function Valuation({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canWrite = useCan('write')
  const [asAt, setAsAt] = useState(today())
  const [confirm, setConfirm] = useState(false)
  const v = stockValuation(data, asAt)
  const j = stockJournalNeeded(data, asAt)
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Stock valuation (average cost)">
        Stock is valued at <b>weighted average cost</b>: each time stock comes in, the average cost per unit is recalculated, and items going out are costed at that average. In the accounts, purchases are charged to cost of sales when bought; at the end of a period you <b>post the stock valuation</b> so that the 1000 Stock account shows what is left on the shelves, and cost of sales only includes what was actually sold.
      </BeginnerNote>
      <div className="flex items-center gap-2 text-[12.5px]">
        As at <DateInput value={asAt} onChange={setAsAt} className="w-40" />
        <span className="flex-1" />
        <button className="btn" onClick={() => downloadCsv(`stock-valuation-${asAt}.csv`, ['Code', 'Description', 'Quantity', 'Average cost', 'Value'], v.rows.map((r) => [r.product.code, r.product.description, r.quantity / 100, (r.averageCost / 100).toFixed(2), (r.value / 100).toFixed(2)]))}><Download size={13} /> Export CSV</button>
        <button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Figure label="Stock valuation" value={money(j.valuation)} />
        <Figure label="1000 Stock account balance" value={money(j.ledger)} />
        <Figure label="Adjustment needed" value={money(j.difference)} tone={j.difference ? 'red' : 'green'} />
      </div>
      <div className="flex items-center justify-end gap-2">
        <span className="text-[12px] text-slate-600">Posts the difference between Stock (1000) and Opening and closing stock movement (5200), dated {ukDate(asAt)}.</span>
        <button className="btn btn-primary" disabled={!canWrite || !j.difference} onClick={() => setConfirm(true)}>Post stock valuation</button>
      </div>
      <PrintArea>
        <div className="panel">
          <div className="panel-title">{company?.name} — Stock valuation (average cost) as at {ukDate(asAt)}</div>
          <ReportTable
            head={['Code', 'Description', 'Quantity', 'Average cost', 'Value']}
            align={['l', 'l', 'r', 'r', 'r']}
            rows={v.rows.map((r) => [r.product.code, r.product.description, `${qty(r.quantity)} ${r.product.unit}`, money(r.averageCost), money(r.value)])}
            foot={['Total', '', '', '', money(v.total)]}
          />
        </div>
      </PrintArea>
      {confirm && (
        <Confirm
          title="Post stock valuation"
          confirmLabel="Post"
          message={`Post a stock journal of ${money(Math.abs(j.difference))} on ${ukDate(asAt)}? Stock (1000) will be ${j.difference > 0 ? 'increased' : 'reduced'} to ${money(j.valuation)}.`}
          onConfirm={async () => { setConfirm(false); if (ctx) await run(() => postStockValuation(ctx, asAt).then(() => true), 'Stock valuation posted') }}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  )
}

function LowStock({ data }: { data: BooksData }) {
  const { company } = useApp()
  const rows = lowStock(data)
  const suppliers = new Map(data.contacts.map((c) => [c.id, c.name]))
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Low stock">Stock items at or below their re-order level <InfoTip topic="reorderLevel" />. Use it to decide what to order from suppliers (Purchase Orders).</BeginnerNote>
      <div className="flex justify-end"><button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button></div>
      <PrintArea>
        <div className="panel">
          <div className="panel-title">{company?.name} — Low stock report, {ukDate(today())}</div>
          <ReportTable
            head={['Code', 'Description', 'In stock', 'Re-order level', 'Short by', 'Re-order qty', 'Preferred supplier']}
            align={['l', 'l', 'r', 'r', 'r', 'r', 'l']}
            rows={rows.map((r) => [r.product.code, r.product.description, qty(r.quantity), qty(r.product.reorderLevel), qty(r.shortBy), qty(r.product.reorderQuantity), suppliers.get(r.product.preferredSupplierId ?? '') ?? ''])}
          />
        </div>
      </PrintArea>
    </div>
  )
}
