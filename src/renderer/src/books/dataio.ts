/**
 * Backup and restore of a company's books as a JSON file, and CSV import of customers, suppliers
 * and products. A restore replaces the whole set of books in one step, but only when every
 * transaction in the file balances and nothing dated in a locked period would change. CSV imports
 * are all-or-nothing: if any row has a problem nothing is imported and every problem is listed.
 */
import { parsePounds } from '@shared/money'
import { api } from '../lib/api'
import { normaliseBooks } from './defaults'
import { audit, can, emptyContact, type BooksCtx } from './engine'
import { emptyProduct } from './stock'
import { BooksError, changeBooks, newId, readBooks } from './store'
import type { BooksData, Contact, ContactKind, Department, Product, ProductType } from './types'
import { DEPT_CODE } from './departments'

export const BACKUP_FORMAT = 'ledgerdesk-uk-books'

export interface BackupFile {
  format: typeof BACKUP_FORMAT
  version: 1
  exportedAt: string
  company: { id: string; name: string }
  books: BooksData
}

// ---------------------------------------------------------------- backup / restore

export function makeBackup(ctx: BooksCtx, now = new Date()): BackupFile {
  return { format: BACKUP_FORMAT, version: 1, exportedAt: now.toISOString(), company: { id: ctx.company.id, name: ctx.company.name }, books: readBooks(ctx.company.id) }
}

export function backupFileName(companyName: string, today: string): string {
  return `${companyName.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'company'}-backup-${today}.json`
}

const ARRAYS: (keyof BooksData)[] = ['accounts', 'vatCodes', 'txns', 'vatEntries', 'contacts', 'items', 'allocations']

/** Read and check a backup file. Throws a BooksError explaining what is wrong. */
export function parseBackup(text: string): BackupFile {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new BooksError('This file is not valid JSON. Choose a backup made by LedgerDesk UK (Backup & Import → Back up).')
  }
  const f = raw as Partial<BackupFile>
  if (!f || f.format !== BACKUP_FORMAT || f.version !== 1 || !f.books || typeof f.books !== 'object') throw new BooksError('This is not a LedgerDesk UK books backup.')
  for (const k of ARRAYS) if (!Array.isArray((f.books as unknown as Record<string, unknown>)[k])) throw new BooksError(`The backup is damaged: "${k}" is missing.`)
  const books = normaliseBooks(f.books)
  for (const t of books.txns) {
    const dr = t.lines.reduce((s, l) => s + l.debit, 0)
    const cr = t.lines.reduce((s, l) => s + l.credit, 0)
    if (!t.lines.every((l) => Number.isSafeInteger(l.debit) && Number.isSafeInteger(l.credit)) || dr !== cr) throw new BooksError(`The backup is damaged: transaction ${t.number} does not balance.`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date)) throw new BooksError(`The backup is damaged: transaction ${t.number} has an invalid date.`)
  }
  return { format: BACKUP_FORMAT, version: 1, exportedAt: String(f.exportedAt ?? ''), company: { id: String(f.company?.id ?? ''), name: String(f.company?.name ?? 'Unknown company') }, books }
}

/** A short fingerprint of everything posted in a date range, to detect changes to locked periods. */
function lockedFingerprint(d: BooksData, ranges: { startDate: string; endDate: string }[]): string {
  const inLocked = (date: string) => ranges.some((r) => r.startDate <= date && r.endDate >= date)
  return d.txns
    .filter((t) => inLocked(t.date))
    .map((t) => `${t.id}|${t.date}|${t.reversedById ?? ''}|${t.lines.map((l) => `${l.accountCode}:${l.debit}:${l.credit}`).join(',')}`)
    .sort()
    .join('\n')
}

export interface RestoreSummary {
  transactions: number
  contacts: number
  products: number
  items: number
}

export function summarise(d: BooksData): RestoreSummary {
  return { transactions: d.txns.length, contacts: d.contacts.length, products: d.products.length, items: d.items.length }
}

/** Replace the open company's books with those in the backup. Administrators only. */
export async function restoreBackup(ctx: BooksCtx, file: BackupFile): Promise<RestoreSummary> {
  can(ctx, 'manage')
  const years = await api('company:financialYears', { companyId: ctx.company.id })
  const locked = years.flatMap((y) => y.periods).filter((p) => p.status === 'LOCKED')
  if (locked.length && lockedFingerprint(readBooks(ctx.company.id), locked) !== lockedFingerprint(file.books, locked)) {
    throw new BooksError(`Restoring this backup would change entries in locked periods (${locked.map((p) => p.name).join(', ')}). Unlock those periods first, or choose a backup that matches them.`)
  }
  changeBooks(ctx.company.id, (d) => {
    for (const k of Object.keys(d) as (keyof BooksData)[]) delete d[k]
    Object.assign(d, structuredClone(file.books))
  })
  const s = summarise(file.books)
  await audit(ctx, 'RESTORE', 'Company', `Restored books from a backup of ${file.company.name} made ${file.exportedAt.slice(0, 10)} (${s.transactions} transactions, ${s.contacts} customers/suppliers)`)
  return s
}

// ---------------------------------------------------------------- CSV

/** Split CSV text into rows, handling quoted fields with commas, quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cur = ''
  let q = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (q) {
      if (ch === '"' && src[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') q = false
      else cur += ch
    } else if (ch === '"') q = true
    else if (ch === ',') {
      row.push(cur)
      cur = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
    } else cur += ch
  }
  if (cur !== '' || row.length) {
    row.push(cur)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

export type ImportKind = 'CUSTOMER' | 'SUPPLIER' | 'PRODUCT' | 'DEPARTMENT'

interface Column {
  key: string
  label: string
  names: string[]
  required?: boolean
}

const CONTACT_COLUMNS: Column[] = [
  { key: 'code', label: 'Account reference', names: ['account reference', 'reference', 'ref', 'account', 'code'], required: true },
  { key: 'name', label: 'Name', names: ['name', 'company', 'company name'], required: true },
  { key: 'contactName', label: 'Contact name', names: ['contact name', 'contact'] },
  { key: 'addressLine1', label: 'Address line 1', names: ['address line 1', 'address 1', 'address', 'street'] },
  { key: 'addressLine2', label: 'Address line 2', names: ['address line 2', 'address 2'] },
  { key: 'town', label: 'Town', names: ['town', 'city'] },
  { key: 'postcode', label: 'Postcode', names: ['postcode', 'post code', 'postal code'] },
  { key: 'email', label: 'Email', names: ['email', 'e-mail', 'email address'] },
  { key: 'phone', label: 'Phone', names: ['phone', 'telephone', 'tel'] },
  { key: 'vatNumber', label: 'VAT number', names: ['vat number', 'vat no', 'vat reg'] },
  { key: 'creditLimit', label: 'Credit limit', names: ['credit limit'] },
  { key: 'paymentTermsDays', label: 'Payment terms (days)', names: ['payment terms (days)', 'payment terms', 'terms'] },
  { key: 'defaultAccount', label: 'Default nominal code', names: ['default nominal code', 'nominal code', 'default account'] }
]

const PRODUCT_COLUMNS: Column[] = [
  { key: 'code', label: 'Product code', names: ['product code', 'code', 'sku', 'stock code'], required: true },
  { key: 'description', label: 'Description', names: ['description', 'name'], required: true },
  { key: 'type', label: 'Type', names: ['type', 'item type'] },
  { key: 'unit', label: 'Unit', names: ['unit', 'unit of sale'] },
  { key: 'salesPrice', label: 'Sales price', names: ['sales price', 'selling price', 'price'] },
  { key: 'costPrice', label: 'Cost price', names: ['cost price', 'cost'] },
  { key: 'vatCode', label: 'VAT code', names: ['vat code', 'tax code', 'vat'] },
  { key: 'salesAccount', label: 'Sales nominal code', names: ['sales nominal code', 'sales account'] },
  { key: 'purchaseAccount', label: 'Purchase nominal code', names: ['purchase nominal code', 'purchase account'] },
  { key: 'reorderLevel', label: 'Re-order level', names: ['re-order level', 'reorder level'] },
  { key: 'reorderQuantity', label: 'Re-order quantity', names: ['re-order quantity', 'reorder quantity'] }
]

const DEPARTMENT_COLUMNS: Column[] = [
  { key: 'code', label: 'Department code', names: ['department code', 'code', 'department', 'cost centre'], required: true },
  { key: 'name', label: 'Name', names: ['name', 'department name', 'description'], required: true }
]

export const importColumns = (kind: ImportKind): Column[] => (kind === 'PRODUCT' ? PRODUCT_COLUMNS : kind === 'DEPARTMENT' ? DEPARTMENT_COLUMNS : CONTACT_COLUMNS)

/** A CSV template with the headings and one example row. */
export function csvTemplate(kind: ImportKind): string {
  const head = importColumns(kind).map((c) => c.label)
  const example =
    kind === 'DEPARTMENT'
      ? ['ONLINE', 'Online shop']
      : kind === 'PRODUCT'
      ? ['LAMP-01', 'LED desk lamp', 'Stock item', 'each', '34.99', '18.00', 'S', '4000', '5000', '5', '10']
      : kind === 'CUSTOMER'
        ? ['GREEN01', 'Greenway Cafe Ltd', 'Sam Green', '1 High Street', '', 'Leicester', 'LE1 1AA', 'accounts@greenway.example', '0116 000 0000', '', '2500.00', '30', '4000']
        : ['INKS01', 'Inkwell Supplies Ltd', 'Orders desk', '5 Park Road', '', 'Derby', 'DE1 2BB', 'orders@inkwell.example', '01332 000000', 'GB123456789', '0', '30', '5000']
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
  return [head, example].map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n'
}

export interface ImportPreview<T> {
  records: T[]
  skipped: string[]
  errors: string[]
}

function mapHeader(head: string[], cols: Column[]): { index: Record<string, number>; missing: string[] } {
  const norm = head.map((h) => h.trim().toLowerCase().replace(/\s+/g, ' '))
  const index: Record<string, number> = {}
  for (const c of cols) {
    const i = norm.findIndex((h) => c.names.includes(h))
    if (i >= 0) index[c.key] = i
  }
  return { index, missing: cols.filter((c) => c.required && index[c.key] === undefined).map((c) => c.label) }
}

const money = (v: string, label: string, errors: string[], row: number): number => {
  if (!v.trim()) return 0
  try {
    const p = parsePounds(v)
    if (p < 0) throw new Error()
    return p
  } catch {
    errors.push(`Row ${row}: ${label} "${v}" is not a valid amount`)
    return 0
  }
}

const whole = (v: string, label: string, errors: string[], row: number, max = 1e9): number => {
  if (!v.trim()) return 0
  const n = Number(v.trim())
  if (!Number.isInteger(n) || n < 0 || n > max) {
    errors.push(`Row ${row}: ${label} "${v}" must be a whole number from 0 to ${max}`)
    return 0
  }
  return n
}

const quantity = (v: string, label: string, errors: string[], row: number): number => {
  if (!v.trim()) return 0
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(v.trim())
  if (!m) {
    errors.push(`Row ${row}: ${label} "${v}" is not a valid quantity`)
    return 0
  }
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}

/** Check a contacts CSV against the books without changing anything. */
export function previewContacts(d: BooksData, kind: ContactKind, text: string): ImportPreview<Contact> {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new BooksError('The file needs a heading row and at least one data row.')
  const { index, missing } = mapHeader(rows[0], CONTACT_COLUMNS)
  if (missing.length) throw new BooksError(`Missing column(s): ${missing.join(', ')}. Download the template to see the headings.`)
  const get = (r: string[], k: string) => (index[k] === undefined ? '' : (r[index[k]] ?? '').trim())
  const errors: string[] = []
  const skipped: string[] = []
  const records: Contact[] = []
  const seen = new Set<string>()
  rows.slice(1).forEach((r, i) => {
    const row = i + 2
    const before = errors.length
    const code = get(r, 'code').toUpperCase()
    const name = get(r, 'name')
    if (!/^[A-Z0-9]{2,10}$/.test(code)) errors.push(`Row ${row}: account reference "${code}" must be 2 to 10 letters or digits`)
    if (!name) errors.push(`Row ${row}: name is missing`)
    const email = get(r, 'email')
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push(`Row ${row}: email "${email}" is not valid`)
    const c: Contact = {
      ...emptyContact(kind),
      code,
      name,
      contactName: get(r, 'contactName'),
      addressLine1: get(r, 'addressLine1'),
      addressLine2: get(r, 'addressLine2'),
      town: get(r, 'town'),
      postcode: get(r, 'postcode').toUpperCase(),
      email,
      phone: get(r, 'phone'),
      vatNumber: get(r, 'vatNumber').toUpperCase(),
      creditLimit: money(get(r, 'creditLimit'), 'credit limit', errors, row),
      paymentTermsDays: get(r, 'paymentTermsDays') ? whole(get(r, 'paymentTermsDays'), 'payment terms', errors, row, 365) : 30
    }
    const acc = get(r, 'defaultAccount')
    if (acc) {
      if (!d.accounts.some((a) => a.code === acc && a.active)) errors.push(`Row ${row}: nominal code ${acc} does not exist`)
      else c.defaultAccount = acc
    }
    if (errors.length > before) return
    if (seen.has(code)) {
      errors.push(`Row ${row}: account reference ${code} appears twice in the file`)
      return
    }
    seen.add(code)
    if (d.contacts.some((x) => x.kind === kind && x.code === code)) {
      skipped.push(`${code} ${name} (already exists)`)
      return
    }
    records.push(c)
  })
  return { records, skipped, errors }
}

const TYPE_NAMES: Record<string, ProductType> = { 'stock item': 'STOCK', stock: 'STOCK', 'non-stock item': 'NON_STOCK', 'non-stock': 'NON_STOCK', 'non stock': 'NON_STOCK', service: 'SERVICE' }

/** Check a products CSV against the books without changing anything. */
export function previewProducts(d: BooksData, text: string): ImportPreview<Product> {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new BooksError('The file needs a heading row and at least one data row.')
  const { index, missing } = mapHeader(rows[0], PRODUCT_COLUMNS)
  if (missing.length) throw new BooksError(`Missing column(s): ${missing.join(', ')}. Download the template to see the headings.`)
  const get = (r: string[], k: string) => (index[k] === undefined ? '' : (r[index[k]] ?? '').trim())
  const errors: string[] = []
  const skipped: string[] = []
  const records: Product[] = []
  const seen = new Set<string>()
  rows.slice(1).forEach((r, i) => {
    const row = i + 2
    const before = errors.length
    const code = get(r, 'code').toUpperCase()
    const description = get(r, 'description')
    if (!/^[A-Z0-9][A-Z0-9-]{0,19}$/.test(code)) errors.push(`Row ${row}: product code "${code}" must be up to 20 letters, digits or dashes`)
    if (!description) errors.push(`Row ${row}: description is missing`)
    const typeText = get(r, 'type').toLowerCase()
    const type = typeText ? TYPE_NAMES[typeText] : 'STOCK'
    if (!type) errors.push(`Row ${row}: type "${get(r, 'type')}" must be Stock item, Non-stock item or Service`)
    const p: Product = {
      ...emptyProduct(),
      code,
      description,
      type: type ?? 'STOCK',
      unit: get(r, 'unit') || 'each',
      salesPrice: money(get(r, 'salesPrice'), 'sales price', errors, row),
      costPrice: money(get(r, 'costPrice'), 'cost price', errors, row),
      reorderLevel: quantity(get(r, 'reorderLevel'), 're-order level', errors, row),
      reorderQuantity: quantity(get(r, 'reorderQuantity'), 're-order quantity', errors, row)
    }
    const vat = get(r, 'vatCode').toUpperCase()
    if (vat) {
      if (!d.vatCodes.some((v) => v.code === vat)) errors.push(`Row ${row}: VAT code ${vat} does not exist`)
      else p.vatCode = vat
    }
    for (const [k, label] of [['salesAccount', 'sales nominal code'], ['purchaseAccount', 'purchase nominal code']] as const) {
      const acc = get(r, k)
      if (!acc) continue
      if (!d.accounts.some((a) => a.code === acc && a.active)) errors.push(`Row ${row}: ${label} ${acc} does not exist`)
      else p[k] = acc
    }
    if (errors.length > before) return
    if (seen.has(code)) {
      errors.push(`Row ${row}: product code ${code} appears twice in the file`)
      return
    }
    seen.add(code)
    if (d.products.some((x) => x.code === code)) {
      skipped.push(`${code} ${description} (already exists)`)
      return
    }
    records.push(p)
  })
  return { records, skipped, errors }
}

/** Check a departments CSV against the books without changing anything. */
export function previewDepartments(d: BooksData, text: string): ImportPreview<Department> {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new BooksError('The file needs a heading row and at least one data row.')
  const { index, missing } = mapHeader(rows[0], DEPARTMENT_COLUMNS)
  if (missing.length) throw new BooksError(`Missing column(s): ${missing.join(', ')}. Download the template to see the headings.`)
  const get = (r: string[], k: string) => (index[k] === undefined ? '' : (r[index[k]] ?? '').trim())
  const errors: string[] = []
  const skipped: string[] = []
  const records: Department[] = []
  const seen = new Set<string>()
  rows.slice(1).forEach((r, i) => {
    const row = i + 2
    const code = get(r, 'code').toUpperCase()
    const name = get(r, 'name')
    if (!DEPT_CODE.test(code)) return void errors.push(`Row ${row}: department code "${code}" must be 1 to 10 letters, digits or dashes`)
    if (!name) return void errors.push(`Row ${row}: name is missing`)
    if (seen.has(code)) return void errors.push(`Row ${row}: department code ${code} appears twice in the file`)
    seen.add(code)
    if (d.departments.some((x) => x.code === code)) return void skipped.push(`${code} ${name} (already exists)`)
    records.push({ code, name, active: true })
  })
  return { records, skipped, errors }
}

export function previewImport(d: BooksData, kind: ImportKind, text: string): ImportPreview<Contact | Product | Department> {
  if (kind === 'PRODUCT') return previewProducts(d, text)
  if (kind === 'DEPARTMENT') return previewDepartments(d, text)
  return previewContacts(d, kind, text)
}

/** Import every new row of a CSV, or nothing if any row has a problem. Returns the number added. */
export async function importCsv(ctx: BooksCtx, kind: ImportKind, text: string): Promise<{ added: number; skipped: string[] }> {
  can(ctx, kind === 'DEPARTMENT' ? 'manage' : 'write')
  const now = new Date().toISOString()
  const result = changeBooks(ctx.company.id, (d) => {
    const preview = previewImport(d, kind, text)
    if (preview.errors.length) throw new BooksError(`Nothing was imported. Fix these rows and try again: ${preview.errors.slice(0, 5).join('; ')}${preview.errors.length > 5 ? `; and ${preview.errors.length - 5} more` : ''}`)
    if (!preview.records.length) throw new BooksError('Nothing to import: every row in the file already exists.')
    if (kind === 'PRODUCT') d.products.push(...(preview.records as Product[]).map((p) => ({ ...p, id: newId(), createdAt: now })))
    else if (kind === 'DEPARTMENT') {
      d.departments.push(...(preview.records as Department[]))
      d.departments.sort((a, b) => a.code.localeCompare(b.code))
    } else d.contacts.push(...(preview.records as Contact[]).map((c) => ({ ...c, id: newId(), createdAt: now })))
    return { added: preview.records.length, skipped: preview.skipped }
  })
  const what = { PRODUCT: 'product(s)', CUSTOMER: 'customer(s)', SUPPLIER: 'supplier(s)', DEPARTMENT: 'department(s)' }[kind]
  await audit(ctx, 'IMPORT', { PRODUCT: 'Product', CUSTOMER: 'Customer', SUPPLIER: 'Supplier', DEPARTMENT: 'Department' }[kind], `Imported ${result.added} ${what} from a CSV file${result.skipped.length ? `, skipped ${result.skipped.length} that already existed` : ''}`)
  return result
}
