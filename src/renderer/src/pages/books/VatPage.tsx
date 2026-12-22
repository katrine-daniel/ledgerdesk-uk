import { useState } from 'react'
import { BeginnerNote, Badge, Confirm, Field, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { addDays, addVatRate, finaliseVatReturn } from '../../books/engine'
import { computeVatReturn, downloadCsv, VAT_BOX_LABELS, vatScheme } from '../../books/reports'
import type { BooksData } from '../../books/types'
import { DateInput, NoCompany, ReportTable, SubTabs, money, today, ukDate, useBooks } from '../../books/ui'
import { TXN_LABELS } from './NominalPage'
import { badDebtCandidates, claimBadDebtRelief } from '../../books/vatschemes'

type Tab = 'return' | 'history' | 'codes' | 'baddebt'

function addMonths(date: string, months: number): string {
  const [y, m] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1 + months, 1))
  return t.toISOString().slice(0, 10)
}

export function VatPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('return')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="VAT" subtitle="VAT returns (the nine boxes), VAT codes and effective-dated rates" />
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'return', label: 'VAT return' }, { id: 'history', label: 'Finalised returns' }, { id: 'baddebt', label: 'Bad debt relief' }, { id: 'codes', label: 'VAT codes and rates' }]} />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'return' && (ctx.company.vatRegistered ? <ReturnTab data={data} /> : <div className="p-4 text-[13px] text-slate-600">{ctx.company.name} is not VAT registered, so there are no VAT returns. Change this in Company Details if the business registers for VAT.</div>)}
        {tab === 'history' && <History data={data} />}
        {tab === 'codes' && <Codes data={data} />}
        {tab === 'baddebt' && <BadDebt data={data} />}
      </div>
    </div>
  )
}

function ReturnTab({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canManage = useCan('manage')
  const last = [...data.vatReturns].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))[0]
  const months = company?.vatReturnFrequency === 'MONTHLY' ? 1 : company?.vatReturnFrequency === 'ANNUAL' ? 12 : 3
  const defStart = last ? addDays(last.periodEnd, 1) : company?.booksStartDate ?? today()
  const [start, setStart] = useState(defStart)
  const [end, setEnd] = useState(addDays(addMonths(defStart, months), -1))
  const [confirm, setConfirm] = useState(false)
  if (!company) return null
  const calc = computeVatReturn(data, company, end, start)
  const scheme = vatScheme(company)
  const early = calc.entries.filter((e) => e.date < start)
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Preparing a VAT return">
        LedgerDesk adds up the VAT on every sale and purchase up to the period end that is not already in a finalised return (so anything entered late is picked up next time). Check the figures and the transaction list, then <b>Finalise</b>: this posts the VAT to 2120 VAT due to HMRC and stops these transactions being counted again. Pay HMRC later with a Bank payment to account 2120. Scheme: <b>{scheme === 'CASH' ? 'Cash accounting (VAT counted when money is received or paid)' : scheme === 'FLAT_RATE' ? `Flat rate ${calc.lct?.rate ?? company.flatRatePercent}%` : 'Standard (invoice basis)'}</b>. Domestic reverse charge (code RC) and bad debt relief always count on their own date, whatever the scheme.
      </BeginnerNote>
      <div className="flex items-end gap-3">
        <Field label="Period start"><DateInput value={start} onChange={setStart} /></Field>
        <Field label="Period end"><DateInput value={end} onChange={setEnd} /></Field>
        <button className="btn" onClick={() => downloadCsv(`vat-return-${end}.csv`, ['Box', 'Description', 'Amount'], calc.boxes.map((b, i) => [i + 1, VAT_BOX_LABELS[i], (b / 100).toFixed(2)]))}>Export CSV</button>
        <button className="btn btn-primary ml-auto" disabled={!canManage} onClick={() => setConfirm(true)}>Finalise return</button>
      </div>
      {early.length > 0 && <div className="border border-amber-300 bg-amber-50 px-3 py-1.5 text-[12.5px] text-amber-900">{early.length} transaction(s) dated before {ukDate(start)} have not been in any return yet. They are included here, as HMRC expects.</div>}
      <div className="grid grid-cols-[1fr_1.4fr] gap-3">
        <div className="panel">
          <div className="panel-title">VAT return {ukDate(start)} – {ukDate(end)}</div>
          <table className="w-full text-[12.5px]">
            <tbody>
              {calc.boxes.map((b, i) => (
                <tr key={i} className={i === 4 ? 'bg-accent-50 font-semibold' : i % 2 ? 'bg-slate-50' : ''}>
                  <td className="w-14 px-2 py-1.5 font-semibold">Box {i + 1}</td>
                  <td className="px-2">{VAT_BOX_LABELS[i]}{i === 4 && (b < 0 ? ' – repayment due from HMRC' : ' – to pay')}</td>
                  <td className="num w-28 px-2 text-right">{money(i === 4 ? Math.abs(b) : b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {scheme === 'FLAT_RATE' && calc.lct && (
            <div className="space-y-1 p-2 text-[11.5px] text-slate-600">
              <div>Flat rate: box 1 is <b>{calc.lct.rate}%</b> of VAT-inclusive turnover (box 6). Input VAT is not reclaimed; on finalising it is moved to 6990 as a cost.</div>
              <div className={`border px-2 py-1 ${calc.lct.applies ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-slate-50'}`}>
                <b>Limited cost trader test</b> ({calc.lct.mode === 'AUTO' ? 'worked out for this return' : calc.lct.mode === 'YES' ? 'set to always apply' : 'set to never apply'}): relevant goods {money(calc.lct.goods)} against 2% of turnover {money(calc.lct.twoPercent)} and the pro-rata £1,000 a year minimum {money(calc.lct.minimum)}.{' '}
                {calc.lct.applies ? <>The business is a <b>limited cost trader</b>, so 16.5% applies instead of {company.flatRatePercent}%.</> : <>Not a limited cost trader: the business's own {company.flatRatePercent}% applies.</>}
                {' '}Relevant goods here are purchases posted to cost of sales accounts. Change the rule in Company Details.
              </div>
            </div>
          )}
        </div>
        <div className="panel">
          <div className="panel-title">Transactions in this return ({calc.entries.length})</div>
          <div className="max-h-[420px] overflow-auto">
            <ReportTable
              head={['Date', 'Txn', 'Type', 'Side', 'Code', 'Net', 'VAT']}
              align={['l', 'r', 'l', 'l', 'l', 'r', 'r']}
              rows={[...calc.entries].sort((a, b) => a.date.localeCompare(b.date)).map((e) => {
                const t = data.txns.find((x) => x.id === e.txnId)
                return [ukDate(e.date), t?.number ?? '', t ? TXN_LABELS[t.type] : '', e.side === 'OUTPUT' ? 'Sales' : 'Purchases', e.code, money(e.net), money(e.vat)]
              })}
            />
          </div>
        </div>
      </div>
      {confirm && ctx && (
        <Confirm
          title="Finalise VAT return"
          confirmLabel="Finalise"
          message={<>Finalise the return for {ukDate(start)} to {ukDate(end)}? Box 5 is <b>{money(Math.abs(calc.boxes[4]))}</b> {calc.boxes[4] < 0 ? 'to reclaim' : 'to pay'}. A settlement journal will be posted on {ukDate(end)} and these transactions will be marked as returned. You can then send it to the DEMO HMRC simulator in Simulated Services.</>}
          onCancel={() => setConfirm(false)}
          onConfirm={async () => {
            setConfirm(false)
            await run(() => finaliseVatReturn(ctx, start, end), 'VAT return finalised')
          }}
        />
      )}
    </div>
  )
}

function History({ data }: { data: BooksData }) {
  const returns = [...data.vatReturns].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))
  return (
    <div className="p-3">
      <div className="panel">
        <ReportTable
          head={['Period', 'Scheme', 'Box 1', 'Box 4', 'Box 5', 'Box 6', 'Box 7', 'Finalised', 'HMRC (DEMO)']}
          align={['l', 'l', 'r', 'r', 'r', 'r', 'r', 'l', 'l']}
          rows={returns.map((r) => [
            `${ukDate(r.periodStart)} – ${ukDate(r.periodEnd)}`,
            r.scheme,
            money(r.boxes[0]),
            money(r.boxes[3]),
            money(r.boxes[4]),
            money(r.boxes[5]),
            money(r.boxes[6]),
            `${r.finalisedBy}, ${new Date(r.finalisedAt).toLocaleDateString('en-GB')}`,
            r.submission ? <Badge key="s" tone="purple">{r.submission.receipt}</Badge> : <Badge key="s" tone="amber">Not submitted</Badge>
          ])}
        />
      </div>
    </div>
  )
}

function Codes({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canManage = useCan('manage')
  const [code, setCode] = useState('S')
  const [from, setFrom] = useState(today())
  const [rate, setRate] = useState('')
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote>
        Each VAT code has rates with a start date, so if the government changes a rate you add the new rate from its start date and older transactions keep the old rate. S = standard 20%, R = reduced 5%, Z = zero-rated (reported in box 6/7), E = exempt (reported but no VAT), O = outside the scope (not reported at all, e.g. wages).
      </BeginnerNote>
      <div className="panel">
        <ReportTable
          head={['Code', 'Name', 'Rates (from date)', 'In VAT return']}
          rows={data.vatCodes.map((v) => [v.code, v.name, v.rates.map((r) => `${r.basisPoints / 100}% from ${ukDate(r.from)}`).join('; '), v.outsideScope ? 'No' : 'Yes'])}
        />
      </div>
      <div className="panel flex items-end gap-3 p-3">
        <Field label="VAT code">
          <select className="input w-48" value={code} onChange={(e) => setCode(e.target.value)}>
            {data.vatCodes.map((v) => <option key={v.code} value={v.code}>{v.code} – {v.name}</option>)}
          </select>
        </Field>
        <Field label="New rate from"><DateInput value={from} onChange={setFrom} /></Field>
        <Field label="Rate %"><input className="input w-24" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="20" /></Field>
        <button className="btn btn-primary" disabled={!canManage || rate === ''} onClick={async () => { if (ctx && (await run(() => addVatRate(ctx, code, from, Number(rate)).then(() => true), 'Rate added'))) setRate('') }}>Add rate</button>
      </div>
    </div>
  )
}

function BadDebt({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const canWrite = useCan('write')
  const [asAt, setAsAt] = useState(today())
  const [claim, setClaim] = useState<string | null>(null)
  const names = new Map(data.contacts.map((c) => [c.id, c.name]))
  const rows = badDebtCandidates(data, asAt)
  const blocked = !company?.vatRegistered ? 'This company is not VAT registered.' : company.vatScheme === 'CASH' ? 'Under cash accounting no VAT has been paid on unpaid invoices, so there is no relief to claim.' : company.vatScheme === 'FLAT_RATE' ? 'Bad debt relief under the Flat Rate Scheme is not covered by this training app.' : ''
  const target = rows.find((r) => r.item.id === claim)
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="VAT bad debt relief">
        On the standard (invoice) scheme you pay HMRC the VAT on a sale when you invoice it, even if the customer never pays. Once an invoice is <b>more than six months past its due date</b> and you have written it off in your accounts, you can claim that VAT back. Claiming writes off the unpaid amount (net to 6950 Bad debts written off), puts the VAT into box 4 of the next return and clears the invoice. If the customer pays later, the VAT must be paid back to HMRC.
      </BeginnerNote>
      {blocked && <div className="border border-amber-300 bg-amber-50 px-3 py-1.5 text-[12.5px] text-amber-900">{blocked}</div>}
      <div className="flex items-center gap-2 text-[12.5px]">As at <DateInput value={asAt} onChange={setAsAt} className="w-40" /></div>
      <div className="panel">
        <ReportTable
          head={['Invoice', 'Customer', 'Date', 'Due', 'Unpaid', 'VAT to reclaim', 'Claim from', '']}
          align={['l', 'l', 'l', 'l', 'r', 'r', 'l', 'l']}
          rows={rows.map((r) => [
            r.item.number,
            names.get(r.item.contactId) ?? '',
            ukDate(r.item.date),
            ukDate(r.item.dueDate),
            money(r.outstanding),
            money(r.vat),
            r.eligible ? <Badge key="b" tone="green">Eligible</Badge> : ukDate(r.eligibleFrom),
            <button key="c" className="btn" disabled={!canWrite || !r.eligible || !!blocked} onClick={() => setClaim(r.item.id)}>Claim relief…</button>
          ])}
        />
      </div>
      {target && ctx && (
        <Confirm
          title="Claim VAT bad debt relief"
          confirmLabel="Write off and claim"
          message={<>Write off {target.item.number} ({money(target.outstanding)} unpaid) on {ukDate(asAt)} and claim back <b>{money(target.vat)}</b> VAT in the next return? This posts Dr 6950 {money(target.outstanding - target.vat)}, Dr 2110 VAT {money(target.vat)}, Cr 1050 Debtors {money(target.outstanding)}.</>}
          onCancel={() => setClaim(null)}
          onConfirm={async () => { setClaim(null); await run(() => claimBadDebtRelief(ctx, target.item.id, asAt).then((c) => c.number), 'Bad debt relief claimed') }}
        />
      )}
    </div>
  )
}
