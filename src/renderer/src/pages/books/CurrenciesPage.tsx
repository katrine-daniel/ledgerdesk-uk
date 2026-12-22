import { useState } from 'react'
import { Plus } from 'lucide-react'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { fmtForeign, foreignOutstanding, formatRate, openForeignItems, parseRate, previewSettlement, realisedGainLoss, saveCurrency, settleForeign, type SettlePreview } from '../../books/currency'
import { ITEM_INFO, itemOutstanding } from '../../books/engine'
import type { BooksData, Currency, Item } from '../../books/types'
import { BankSelect, DateInput, NoCompany, ReportTable, SubTabs, money, today, ukDate, useBooks } from '../../books/ui'

type Tab = 'rates' | 'open' | 'gains'

export function CurrenciesPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('rates')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Currencies" info="foreignCurrency" subtitle="Exchange rates, foreign currency invoices and bills, and exchange gains and losses" />
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'rates', label: 'Exchange rates' }, { id: 'open', label: 'Foreign invoices and bills' }, { id: 'gains', label: 'Exchange gains and losses' }]} />
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {tab === 'rates' && <Rates data={data} />}
        {tab === 'open' && <OpenItems data={data} />}
        {tab === 'gains' && <Gains data={data} />}
      </div>
    </div>
  )
}

function Rates({ data }: { data: BooksData }) {
  const canManage = useCan('manage')
  const [editing, setEditing] = useState<Currency | null>(null)
  return (
    <div className="max-w-4xl space-y-3">
      <BeginnerNote title="Foreign currencies">
        Your books are kept in pounds sterling (the <b>base currency</b>). To trade with a customer or supplier in euros or dollars, set their currency on their record and keep the exchange rates here up to date. A rate is how many units of the currency you get for £1, for example 1.1500 euros. Rates here are training values: check a real rate before using them.
      </BeginnerNote>
      <button className="btn btn-primary" disabled={!canManage} onClick={() => setEditing({ code: '', name: '', rate: 10000, updated: '', active: true })}><Plus size={13} /> Add currency</button>
      <div className="panel">
        <ReportTable
          head={['Code', 'Currency', 'Units per £1', '£1 buys', 'Last updated', 'Accounts using it', 'Status', '']}
          align={['l', 'l', 'r', 'r', 'l', 'r', 'l', 'l']}
          rows={[
            ['GBP', 'Pound sterling (base currency)', '1.0000', '—', '—', String(data.contacts.filter((c) => !c.currency || c.currency === 'GBP').length), <Badge key="b" tone="green">Base</Badge>, ''],
            ...data.currencies.map((c) => [
              c.code,
              c.name,
              formatRate(c.rate),
              `${formatRate(c.rate)} ${c.code}`,
              c.updated ? ukDate(c.updated) : 'Not yet',
              String(data.contacts.filter((x) => x.currency === c.code).length),
              c.active ? <Badge key="s" tone="green">Active</Badge> : <Badge key="s" tone="slate">Inactive</Badge>,
              <button key="e" className="btn" disabled={!canManage} onClick={() => setEditing(c)}>Edit</button>
            ])
          ]}
        />
      </div>
      {!canManage && <div className="text-[12px] text-slate-500">Only an Administrator or Accountant can change exchange rates.</div>}
      {editing && <CurrencyForm initial={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function CurrencyForm({ initial, onClose }: { initial: Currency; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const [code, setCode] = useState(initial.code)
  const [name, setName] = useState(initial.name)
  const [rate, setRate] = useState(formatRate(initial.rate))
  const [active, setActive] = useState(initial.active)
  return (
    <Modal title={initial.code ? `Edit ${initial.code}` : 'Add currency'} onClose={onClose} width={440} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={async () => { if (ctx && (await run(() => saveCurrency(ctx, { code, name, rate: parseRate(rate), active }, today()).then(() => true), 'Currency saved'))) onClose() }}>Save</button></>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Code" required hint="Three letters, e.g. EUR"><input className="input uppercase" value={code} disabled={!!initial.code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoFocus /></Field>
        <Field label="Name" required><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Exchange rate" required hint="Units of this currency per £1"><input className="input num text-right" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        <label className="flex items-center gap-1.5 self-end pb-2 text-[12.5px]"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Active</label>
      </div>
    </Modal>
  )
}

function OpenItems({ data }: { data: BooksData }) {
  const canWrite = useCan('write')
  const [settling, setSettling] = useState<Item | null>(null)
  const items = openForeignItems(data)
  return (
    <div className="space-y-3">
      <BeginnerNote title="Receiving and paying in a foreign currency">
        When a foreign customer pays, or you pay a foreign supplier, record it here with the amount in their currency and the rate on the day. The invoice was booked at the rate on the invoice date. If the rate has moved, the pounds received or paid are different, and that difference is an <b>exchange gain or loss</b>: LedgerDesk posts it to account 6960 in the same transaction, so the customer or supplier account clears exactly.
      </BeginnerNote>
      <div className="panel">
        <ReportTable
          head={['Date', 'Document', 'Account', 'Currency total', 'Outstanding', 'Booked rate', 'Booked £ outstanding', '']}
          align={['l', 'l', 'l', 'r', 'r', 'r', 'r', 'l']}
          rows={items.map((i) => {
            const c = data.contacts.find((x) => x.id === i.contactId)
            return [
              ukDate(i.date),
              `${ITEM_INFO[i.kind].label} ${i.number}`,
              c?.name ?? '',
              fmtForeign(i.fx!.currency, i.fx!.gross),
              fmtForeign(i.fx!.currency, foreignOutstanding(data, i)),
              formatRate(i.fx!.rate),
              money(itemOutstanding(data, i)),
              <button key="s" className="btn" disabled={!canWrite} onClick={() => setSettling(i)}>{i.kind === 'SI' ? 'Record receipt…' : 'Record payment…'}</button>
            ]
          })}
        />
        {!items.length && <div className="p-3 text-[12.5px] text-slate-500">No foreign currency invoices or bills are outstanding. Set a customer's or supplier's currency on their record, then raise an invoice or enter a bill for them.</div>}
      </div>
      {settling && <SettleForm data={data} item={settling} onClose={() => setSettling(null)} />}
    </div>
  )
}

function SettleForm({ data, item, onClose }: { data: BooksData; item: Item; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const fx = item.fx!
  const left = foreignOutstanding(data, item)
  const saved = data.currencies.find((c) => c.code === fx.currency)?.rate ?? fx.rate
  const [date, setDate] = useState(today())
  const [amountText, setAmountText] = useState((left / 100).toFixed(2))
  const [rateText, setRateText] = useState(formatRate(saved))
  const [bankCode, setBankCode] = useState('1200')
  const sale = item.kind === 'SI'
  let preview: SettlePreview | null = null
  let problem = ''
  let amount = 0
  let rate = 0
  try {
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amountText.trim().replace(/,/g, ''))
    if (!m) throw new Error(`Enter the amount in ${fx.currency}`)
    amount = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
    rate = parseRate(rateText)
    preview = previewSettlement(data, item, amount, rate)
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e)
  }
  return (
    <Modal
      title={`${sale ? 'Receipt for' : 'Payment of'} ${item.number}`}
      onClose={onClose}
      width={520}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!preview} onClick={async () => { if (ctx && (await run(() => settleForeign(ctx, { itemId: item.id, date, foreignAmount: amount, rate, bankCode }).then(() => true), sale ? 'Receipt posted' : 'Payment posted'))) onClose() }}>Post {sale ? 'receipt' : 'payment'}</button></>}
    >
      <div className="grid grid-cols-2 gap-3 text-[12.5px]">
        <Field label="Date"><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Bank account (sterling)"><BankSelect data={data} value={bankCode} onChange={setBankCode} /></Field>
        <Field label={`Amount in ${fx.currency}`} hint={`Outstanding ${fmtForeign(fx.currency, left)}`}><input className="input num text-right" value={amountText} onChange={(e) => setAmountText(e.target.value)} /></Field>
        <Field label={`Rate on the day (${fx.currency} per £1)`} hint={`Invoice booked at ${formatRate(fx.rate)}`}><input className="input num text-right" value={rateText} onChange={(e) => setRateText(e.target.value)} /></Field>
      </div>
      {problem && <div className="mt-2 text-[12.5px] text-red-700">{problem}</div>}
      {preview && (
        <table className="mt-3 w-full text-[12.5px]">
          <tbody>
            <tr><td className="text-slate-600">{sale ? 'Customer' : 'Supplier'} account cleared (at the invoice rate)</td><td className="num text-right">{money(preview.bookValue)}</td></tr>
            <tr><td className="text-slate-600">Sterling {sale ? 'received into' : 'paid from'} the bank</td><td className="num text-right">{money(preview.sterling)}</td></tr>
            <tr className="font-semibold"><td>{preview.gainLoss >= 0 ? 'Exchange gain' : 'Exchange loss'} (account 6960)</td><td className={`num text-right ${preview.gainLoss < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{money(Math.abs(preview.gainLoss))}</td></tr>
          </tbody>
        </table>
      )}
    </Modal>
  )
}

function Gains({ data }: { data: BooksData }) {
  const [from, setFrom] = useState(`${today().slice(0, 4)}-01-01`)
  const [to, setTo] = useState(today())
  const rows = realisedGainLoss(data, from, to)
  const total = rows.reduce((s, r) => s + r.gainLoss, 0)
  return (
    <div className="max-w-4xl space-y-3">
      <BeginnerNote title="Exchange gains and losses">
        A <b>realised</b> exchange gain or loss arises when a foreign invoice or bill is settled at a different rate from the one it was booked at. Gains reduce, and losses increase, account 6960 in the profit and loss account. Balances still unpaid at the year end can also be revalued (an unrealised difference): ask your accountant, as that is done with a journal.
      </BeginnerNote>
      <div className="flex items-end gap-3">
        <Field label="From"><DateInput value={from} onChange={setFrom} /></Field>
        <Field label="To"><DateInput value={to} onChange={setTo} /></Field>
      </div>
      <div className="panel">
        <ReportTable
          head={['Date', 'Receipt / payment', 'Account', 'Currency amount', 'Rate', 'Gain (loss)']}
          align={['l', 'l', 'l', 'r', 'r', 'r']}
          rows={rows.map(({ item, gainLoss }) => [ukDate(item.date), `${ITEM_INFO[item.kind].label} ${item.number}`, data.contacts.find((c) => c.id === item.contactId)?.name ?? '', fmtForeign(item.fx!.currency, item.fx!.gross), formatRate(item.fx!.rate), gainLoss < 0 ? `(${money(-gainLoss)})` : money(gainLoss)])}
          foot={['Net', '', '', '', '', total < 0 ? `(${money(-total)})` : money(total)]}
        />
      </div>
    </div>
  )
}
