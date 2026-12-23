import { useEffect, useState } from 'react'
import type { Pence } from '@shared/money'
import { BeginnerNote, Confirm, Field, InfoTip } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { addDays } from '../../books/engine'
import { closingStockPreview, postClosingStock, stockJournals } from '../../books/stock'
import type { BooksData } from '../../books/types'
import { DateInput, Figure, MoneyInput, ReportTable, money, ukDate, useBooks } from '../../books/ui'

/** Why periodic stock needs a journal: shown wherever the closing stock journal can be posted. */
export function StockJournalNote() {
  return (
    <BeginnerNote title="Closing stock journal (periodic stock)">
      Sage-style systems do <b>not</b> post stock to the nominal ledger every time you buy or sell: purchases go straight to 5000 Purchases and sales to 4000 Sales. That keeps day-to-day entry simple, but it means cost of sales includes everything bought, even goods still on the shelves. So at each month end or year end the accountant counts or values the stock and posts a <b>closing stock journal</b>: Dr 1000 Stock / Cr 5201 Closing stock. The next day it is carried forward automatically as <b>opening stock</b> (Dr 5200 Opening stock / Cr 1000 Stock), just like an accrual being reversed. Cost of sales then shows <b>opening stock + purchases − closing stock</b>, which is the cost of what was actually sold. <InfoTip topic="periodicStock" />
    </BeginnerNote>
  )
}

/** Post (or replace) the closing stock journal for a period end. */
export function StockJournalPanel({ data, defaultDate, showHistory = true }: { data: BooksData; defaultDate: string; showHistory?: boolean }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [date, setDate] = useState(defaultDate)
  const [value, setValue] = useState<Pence | null>(null)
  const [note, setNote] = useState('')
  const [replace, setReplace] = useState(false)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => setDate(defaultDate), [defaultDate])
  const preview = closingStockPreview(data, date)
  const amount = value ?? preview.valuation
  const overridden = value !== null && value !== preview.valuation
  useEffect(() => {
    setValue(null)
    setReplace(false)
  }, [date])
  const journals = stockJournals(data).slice(0, 12)
  return (
    <div className="space-y-3">
      <div className="panel grid max-w-4xl grid-cols-3 gap-3 p-3">
        <Field label="Period end date" hint="Usually the last day of a month or the year end">
          <DateInput value={date} onChange={setDate} />
        </Field>
        <Field label="Closing stock value" hint={overridden ? `Valuation from Products is ${money(preview.valuation)}` : 'Taken from Products → Stock valuation; change it if a stock take found a different value'}>
          <MoneyInput value={amount} onChange={setValue} />
        </Field>
        <Field label={overridden ? 'Note (required when the value is changed)' : 'Note (optional)'}>
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Stock take found 2 damaged chairs" />
        </Field>
      </div>
      <div className="grid max-w-4xl grid-cols-3 gap-3">
        <Figure label="Stock valuation (Products)" value={money(preview.valuation)} />
        <Figure label="1000 Stock before this journal" value={money(preview.ledger)} />
        <Figure label="Opening stock entry on" value={ukDate(addDays(date, 1))} />
      </div>
      {preview.existing && (
        <div className="max-w-4xl border border-amber-300 bg-amber-50 p-2 text-[12.5px] text-amber-900">
          A closing stock journal of <b>{money(preview.existing.value)}</b> was already posted on {ukDate(date)} (transaction {preview.existing.closing.number}).
          <label className="ml-2 inline-flex items-center gap-1">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace it (the old journal and its opening stock entry are cancelled with reversing entries)
          </label>
        </div>
      )}
      <div className="flex max-w-4xl items-center justify-end gap-2">
        <span className="text-[12px] text-slate-600">
          Posts Dr 1000 Stock / Cr 5201 Closing stock on {ukDate(date)}{preview.ledger ? `, first releasing ${money(preview.ledger)} already on 1000 to 5200 Opening stock` : ''}, then Dr 5200 / Cr 1000 on {ukDate(addDays(date, 1))}.
        </span>
        <button className="btn btn-primary" disabled={!canWrite || (!!preview.existing && !replace) || (overridden && !note.trim())} onClick={() => setConfirm(true)}>
          Post closing stock
        </button>
      </div>
      {showHistory && (
        <div className="panel">
          <div className="panel-title">Closing stock journals</div>
          <ReportTable
            head={['Period end', 'No.', 'Closing stock', 'Description', 'Opening stock entry', 'Posted by']}
            align={['l', 'r', 'r', 'l', 'l', 'l']}
            rows={journals.map((j) => [ukDate(j.closing.date), j.closing.number, money(j.value), j.closing.description, j.opening ? `${j.opening.number} on ${ukDate(j.opening.date)}` : '', j.closing.createdBy])}
          />
        </div>
      )}
      {confirm && ctx && (
        <Confirm
          title="Post closing stock"
          confirmLabel="Post"
          message={`Post closing stock of ${money(amount)} on ${ukDate(date)}, carried forward as opening stock on ${ukDate(addDays(date, 1))}?${preview.existing ? ' The journal already posted for this date will be cancelled.' : ''}`}
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            setConfirm(false)
            if (await run(() => postClosingStock(ctx, { date, value: amount, note, replace }).then(() => true), 'Closing stock posted with its opening stock entry')) {
              setNote('')
              setValue(null)
              setReplace(false)
            }
          }}
        />
      )}
    </div>
  )
}
