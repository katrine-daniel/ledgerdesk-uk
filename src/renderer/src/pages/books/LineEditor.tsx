/** Editable document lines (product, description, quantity, price, account, VAT) used by orders and recurring entries. */
import { Plus, Trash2 } from 'lucide-react'
import { applyBasisPoints, sumPence, type Pence } from '@shared/money'
import { lineNet, vatRate } from '../../books/engine'
import type { BooksData, Contact } from '../../books/types'
import { AccountSelect, MoneyInput, VatSelect, money } from '../../books/ui'
import { parseQty } from './ProductsPage'

export interface EditLine {
  productId: string
  description: string
  quantity: string
  unitPrice: Pence | null
  accountCode: string
  vatCode: string
  departmentCode: string
}

export type LineSide = 'SALES' | 'PURCHASES'

export function blankLine(side: LineSide, vatOn: boolean, contact?: Contact): EditLine {
  return { productId: '', description: '', quantity: '1', unitPrice: null, accountCode: contact?.defaultAccount ?? (side === 'SALES' ? '4000' : '5000'), vatCode: vatOn ? contact?.defaultVatCode ?? 'S' : 'O', departmentCode: '' }
}

export function fromStored(l: { productId?: string; description: string; quantity: number; unitPrice: Pence; accountCode: string; vatCode: string; departmentCode?: string }): EditLine {
  return { productId: l.productId ?? '', description: l.description, quantity: String(l.quantity / 100), unitPrice: l.unitPrice, accountCode: l.accountCode, vatCode: l.vatCode, departmentCode: l.departmentCode ?? '' }
}

/** Convert edited lines for the engine (quantities in hundredths). Blank lines are dropped. */
export function toStored(lines: EditLine[]) {
  return lines
    .filter((l) => l.description.trim() || l.unitPrice || l.productId)
    .map((l) => ({ productId: l.productId || undefined, description: l.description, quantity: parseQty(l.quantity), unitPrice: l.unitPrice ?? 0, accountCode: l.accountCode, vatCode: l.vatCode, departmentCode: l.departmentCode || undefined }))
}

export function lineCalcs(data: BooksData, lines: EditLine[], date: string, vatOn: boolean) {
  const calc = lines.map((l) => {
    const q = parseQty(l.quantity)
    const ok = Number.isFinite(q) && q > 0 && l.unitPrice !== null
    const net = ok ? lineNet(q, l.unitPrice!) : 0
    let vat = 0
    try {
      vat = vatOn && ok ? applyBasisPoints(net, vatRate(data, l.vatCode, date)) : 0
    } catch {
      vat = 0
    }
    return { q, net, vat }
  })
  return { calc, net: sumPence(calc.map((c) => c.net)), vat: sumPence(calc.map((c) => c.vat)) }
}

export function LineEditor({ data, side, lines, onChange, date, vatOn, contact }: { data: BooksData; side: LineSide; lines: EditLine[]; onChange: (lines: EditLine[]) => void; date: string; vatOn: boolean; contact?: Contact }) {
  const sales = side === 'SALES'
  const products = data.products.filter((p) => p.active).sort((a, b) => a.code.localeCompare(b.code))
  const departments = data.departments.filter((d) => d.active)
  const { calc, net, vat } = lineCalcs(data, lines, date, vatOn)
  const set = (i: number, p: Partial<EditLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const pick = (i: number, id: string) => {
    const p = products.find((x) => x.id === id)
    if (!p) return set(i, { productId: '' })
    set(i, { productId: id, description: p.description, unitPrice: sales ? p.salesPrice : p.costPrice, accountCode: sales ? p.salesAccount : p.purchaseAccount, vatCode: vatOn ? p.vatCode : 'O' })
  }
  return (
    <div className="panel">
      <table className="w-full text-[12.5px]">
        <thead className="bg-slate-100 text-slate-600">
          <tr>
            {products.length > 0 && <th className="w-36 px-2 py-1 text-left">Product</th>}
            <th className="px-2 py-1 text-left">Description</th>
            <th className="w-20 px-2 py-1 text-right">Qty</th>
            <th className="w-28 px-2 py-1 text-right">Unit price</th>
            <th className="w-52 px-2 py-1 text-left">Account</th>
            {departments.length > 0 && <th className="w-32 px-2 py-1 text-left">Department</th>}
            {vatOn && <th className="w-32 px-2 py-1 text-left">VAT code</th>}
            <th className="w-24 px-2 py-1 text-right">Net</th>
            {vatOn && <th className="w-20 px-2 py-1 text-right">VAT</th>}
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              {products.length > 0 && (
                <td className="px-1 py-0.5">
                  <select className="input" value={l.productId} onChange={(e) => pick(i, e.target.value)} aria-label="Product">
                    <option value="">—</option>
                    {products.map((p) => <option key={p.id} value={p.id}>{p.code}</option>)}
                  </select>
                </td>
              )}
              <td className="px-1 py-0.5"><input className="input" value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="Description" aria-label="Description" /></td>
              <td className="px-1 py-0.5"><input className="input num text-right" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} aria-label="Quantity" /></td>
              <td className="px-1 py-0.5"><MoneyInput value={l.unitPrice} onChange={(v) => set(i, { unitPrice: v })} /></td>
              <td className="px-1 py-0.5"><AccountSelect data={data} value={l.accountCode} onChange={(v) => set(i, { accountCode: v })} filter={(a) => (sales ? a.type === 'INCOME' : a.type === 'EXPENSE' || a.group === 'FIXED_ASSET' || a.group === 'CURRENT_ASSET')} /></td>
              {departments.length > 0 && (
                <td className="px-1 py-0.5">
                  <select className="input" value={l.departmentCode} onChange={(e) => set(i, { departmentCode: e.target.value })} aria-label="Department">
                    <option value="">—</option>
                    {departments.map((d) => <option key={d.code} value={d.code}>{d.code} {d.name}</option>)}
                  </select>
                </td>
              )}
              {vatOn && <td className="px-1 py-0.5"><VatSelect data={data} value={l.vatCode} onChange={(v) => set(i, { vatCode: v })} /></td>}
              <td className="num px-2 text-right">{money(calc[i].net)}</td>
              {vatOn && <td className="num px-2 text-right">{money(calc[i].vat)}</td>}
              <td className="text-center"><button className="text-slate-400 hover:text-red-700 disabled:opacity-30" disabled={lines.length === 1} onClick={() => onChange(lines.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-start justify-between border-t border-slate-200 p-2">
        <button className="btn" onClick={() => onChange([...lines, blankLine(side, vatOn, contact)])}><Plus size={13} /> Add line</button>
        <table className="text-[13px]">
          <tbody>
            <tr><td className="pr-6 text-slate-600">Net</td><td className="num text-right">{money(net)}</td></tr>
            {vatOn && <tr><td className="pr-6 text-slate-600">VAT</td><td className="num text-right">{money(vat)}</td></tr>}
            <tr className="font-semibold"><td className="pr-6">Total</td><td className="num text-right">{money(net + vat)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
