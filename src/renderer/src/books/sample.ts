/**
 * Optional sample data for the training company: a realistic, fictional set of customers,
 * suppliers, departments, products, invoices, bills, receipts, payments and bank entries spread over up to six
 * months, so reports and screens have something to show. Every entry is posted through the normal
 * engine (double entry, VAT, stock, period locks and the Audit Trail), exactly as if typed in.
 */
import { addDays, bankEntry, createItem, emptyContact, saveContact, type BooksCtx } from './engine'
import { adjustStock, emptyProduct, postClosingStock, saveProduct, stockValuation } from './stock'
import { BooksError, readBooks } from './store'
import { saveDepartment } from './departments'
import type { Contact, Product } from './types'

export function canLoadSample(ctx: BooksCtx): string | null {
  if (!ctx.company.isTraining) return 'Sample data can only be loaded into the training company.'
  const d = readBooks(ctx.company.id)
  if (d.txns.length || d.contacts.length || d.products.length) return 'Sample data can only be loaded into empty books. Reset the training company first (Settings → Practice data).'
  return null
}

function monthStarts(from: string, to: string, max: number): string[] {
  const out: string[] = []
  let [y, m] = from.split('-').map(Number)
  const [ty, tm] = to.split('-').map(Number)
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${String(m).padStart(2, '0')}-01`)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out.slice(-max)
}

export async function loadSampleData(ctx: BooksCtx, today: string): Promise<number> {
  const blocked = canLoadSample(ctx)
  if (blocked) throw new BooksError(blocked)
  const vat = ctx.company.vatRegistered ? 'S' : 'O'
  const months = monthStarts(ctx.company.booksStartDate, today, 6)
  if (!months.length) throw new BooksError('The books start date is in the future, so there is nowhere to put sample data yet.')
  const first = months[0] < ctx.company.booksStartDate ? ctx.company.booksStartDate : months[0]
  let posted = 0
  const on = (month: string, day: number) => {
    const d = `${month.slice(0, 8)}${String(day).padStart(2, '0')}`
    return d < first ? first : d
  }
  const due = (date: string) => date <= today

  const contact = (kind: Contact['kind'], code: string, name: string, extra: Partial<Contact>) => saveContact(ctx, { ...emptyContact(kind), code, name, ...extra })
  const brightside = await contact('CUSTOMER', 'BRIGHT01', 'Brightside Dental Practice', { contactName: 'Priya Shah', addressLine1: '14 Granby Street', town: 'Leicester', postcode: 'LE1 6EJ', email: 'accounts@brightside.example', paymentTermsDays: 30, creditLimit: 500000 })
  const harbour = await contact('CUSTOMER', 'HARB01', 'Harbour View Estate Agents', { contactName: 'Tom Hughes', addressLine1: '2 Quay Street', town: 'Nottingham', postcode: 'NG1 1AB', paymentTermsDays: 14, creditLimit: 300000 })
  const city = await contact('CUSTOMER', 'CITY01', 'City College Leicester', { contactName: 'Finance Office', addressLine1: 'Freemen’s Park', town: 'Leicester', postcode: 'LE2 7LW', paymentTermsDays: 30, creditLimit: 1500000 })
  const oakley = await contact('CUSTOMER', 'OAK01', 'Oakley & Sons Solicitors', { contactName: 'Helen Oakley', addressLine1: '9 New Walk', town: 'Leicester', postcode: 'LE1 7EA', paymentTermsDays: 30 })
  const furn = await contact('SUPPLIER', 'FURN01', 'Midlands Furniture Wholesale Ltd', { addressLine1: 'Unit 7, Trent Park', town: 'Derby', postcode: 'DE21 4BB', paymentTermsDays: 30, defaultAccount: '5000' })
  const paper = await contact('SUPPLIER', 'PAPER01', 'Paperline Stationery Supplies', { addressLine1: '45 Mill Lane', town: 'Coventry', postcode: 'CV1 2LN', paymentTermsDays: 30, defaultAccount: '5000' })
  const van = await contact('SUPPLIER', 'VAN01', 'Swift Van Hire', { addressLine1: '3 Ring Road', town: 'Leicester', postcode: 'LE4 9HA', paymentTermsDays: 14, defaultAccount: '6300' })
  const power = await contact('SUPPLIER', 'POWER01', 'Eastgate Energy', { addressLine1: 'PO Box 220', town: 'Birmingham', postcode: 'B1 1AA', paymentTermsDays: 14, defaultAccount: '6110' })

  await saveDepartment(ctx, { code: 'FURN', name: 'Office furniture', active: true }, true)
  await saveDepartment(ctx, { code: 'STAT', name: 'Stationery supplies', active: true }, true)
  await saveDepartment(ctx, { code: 'INSTALL', name: 'Delivery and installation', active: true }, true)
  const deptFor = (p: Product) => (p.code.startsWith('A4') ? 'STAT' : p.type === 'SERVICE' ? 'INSTALL' : 'FURN')

  const product = (p: Partial<Product>) => saveProduct(ctx, { ...emptyProduct(), vatCode: vat, ...p })
  const chair = await product({ code: 'CHAIR-ERG', description: 'Ergonomic office chair', salesPrice: 18500, costPrice: 9500, reorderLevel: 500, reorderQuantity: 1000 })
  const desk = await product({ code: 'DESK-140', description: 'Desk 140cm, oak effect', salesPrice: 29900, costPrice: 16000, reorderLevel: 300, reorderQuantity: 500 })
  const paperBox = await product({ code: 'A4-BOX', description: 'A4 copier paper, box of 5 reams', salesPrice: 2450, costPrice: 1300, reorderLevel: 2000, reorderQuantity: 4000 })
  const install = await product({ code: 'INSTALL', description: 'Delivery and installation (per hour)', type: 'SERVICE', salesPrice: 4500, costPrice: 0, salesAccount: '4010' })

  await adjustStock(ctx, { productId: chair.id, date: first, type: 'OPENING', quantity: 1200, unitCost: 9500, reason: 'Opening stock count' })
  await adjustStock(ctx, { productId: desk.id, date: first, type: 'OPENING', quantity: 600, unitCost: 16000, reason: 'Opening stock count' })
  await adjustStock(ctx, { productId: paperBox.id, date: first, type: 'OPENING', quantity: 5000, unitCost: 1300, reason: 'Opening stock count' })
  posted += 3

  const line = (p: Product, qty: number, side: 'S' | 'P' = 'S') => ({ productId: p.id, description: p.description, quantity: qty * 100, unitPrice: side === 'S' ? p.salesPrice : p.costPrice, accountCode: side === 'S' ? p.salesAccount : p.purchaseAccount, vatCode: vat, departmentCode: deptFor(p) })
  const sale = async (c: Contact, date: string, lines: ReturnType<typeof line>[], ref = '') => {
    if (!due(date)) return null
    posted++
    return createItem(ctx, { kind: 'SI', contactId: c.id, date, reference: ref, description: '', lines })
  }
  const bill = async (s: Contact, date: string, ref: string, lines: { productId?: string; description: string; quantity: number; unitPrice: number; accountCode: string; vatCode: string; departmentCode?: string }[]) => {
    if (!due(date)) return null
    posted++
    return createItem(ctx, { kind: 'PI', contactId: s.id, date, reference: ref, description: '', lines })
  }
  const receive = async (c: Contact, date: string, inv: { id: string; gross: number } | null, share = 1) => {
    if (!inv || !due(date)) return
    posted++
    const amount = Math.round(inv.gross * share)
    await createItem(ctx, { kind: 'SR', contactId: c.id, date, reference: 'BACS', description: '', amount, bankCode: '1200', allocate: [{ itemId: inv.id, amount }] })
  }
  const pay = async (s: Contact, date: string, b: { id: string; gross: number } | null) => {
    if (!b || !due(date)) return
    posted++
    await createItem(ctx, { kind: 'PP', contactId: s.id, date, reference: 'BACS', description: '', amount: b.gross, bankCode: '1200', allocate: [{ itemId: b.id, amount: b.gross }] })
  }
  const bank = async (kind: 'PAYMENT' | 'RECEIPT', date: string, description: string, accountCode: string, net: number, code: string) => {
    if (!due(date)) return
    posted++
    await bankEntry(ctx, { kind, bankCode: '1200', date, reference: '', description, lines: [{ accountCode, description, net, vatCode: ctx.company.vatRegistered ? code : 'O' }] })
  }

  // Owner's capital to get started.
  await bank('RECEIPT', first, 'Capital introduced by directors', '3000', 2000000, 'O')

  for (const [i, m] of months.entries()) {
    const last = i === months.length - 1
    // Stock purchases early in the month, paid the following month.
    const b1 = await bill(furn, on(m, 3), `MFW-${4100 + i}`, [line(chair, 10, 'P'), line(desk, 6, 'P')])
    const b2 = await bill(paper, on(m, 4), `PL-${880 + i}`, [line(paperBox, 35, 'P')])
    const b3 = await bill(power, on(m, 8), `EE-${21500 + i}`, [{ description: 'Electricity', quantity: 100, unitPrice: 18400, accountCode: '6110', vatCode: ctx.company.vatRegistered ? 'R' : 'O' }])
    // Sales through the month.
    const s1 = await sale(brightside, on(m, 6), [line(chair, 4), line(install, 3)], `PO ${710 + i}`)
    const s2 = await sale(city, on(m, 12), [line(desk, 4), line(chair, 6), line(paperBox, 20)], `CC-${3300 + i}`)
    const s3 = await sale(harbour, on(m, 19), [line(paperBox, 12)])
    const s4 = i % 2 === 0 ? await sale(oakley, on(m, 24), [line(desk, 2), line(install, 2)]) : null
    // Regular bank items.
    await bank('PAYMENT', on(m, 1), 'Rent – Meridian Trade Park', '6100', 65000, 'E')
    await bank('PAYMENT', on(m, 28), 'Bank charges', '6800', 1850, 'E')
    const b4 = i % 2 === 1 ? await bill(van, on(m, 15), `SVH-${560 + i}`, [{ description: 'Van hire for deliveries', quantity: 100, unitPrice: 9500, accountCode: '6300', vatCode: vat, departmentCode: 'INSTALL' }]) : null
    // Money in and out: older months are settled, the last month is left open so aged reports have data.
    if (!last) {
      await receive(brightside, on(months[i + 1], 5), s1)
      await receive(city, on(months[i + 1], 14), s2, i === months.length - 2 ? 0.5 : 1)
      await receive(harbour, on(m, 28), s3)
      if (i < months.length - 3) await receive(oakley, on(months[i + 1], 20), s4)
      await pay(furn, on(months[i + 1], 2), b1)
      await pay(paper, on(months[i + 1], 3), b2)
      await pay(power, on(m, 22), b3)
      await pay(van, on(m, 27), b4)
    }
  }
  // An example closing stock journal at the last complete month end (carried forward the next day).
  const lastEnd = addDays(months[months.length - 1], -1)
  if (lastEnd >= first) {
    await postClosingStock(ctx, { date: lastEnd, value: stockValuation(readBooks(ctx.company.id), lastEnd).total, note: '' })
    posted++
  }
  return posted
}

