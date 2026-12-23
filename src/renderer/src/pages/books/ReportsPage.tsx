import { useState, type ReactNode } from 'react'
import { Download, Printer } from 'lucide-react'
import { sumPence } from '@shared/money'
import { BeginnerNote, Field, PageHeader } from '../../components/ui'
import { useApp } from '../../state/app-state'
import { ITEM_INFO } from '../../books/engine'
import { agedReport, balanceSheet, budgetVsActual, downloadCsv, profitAndLoss, trialBalance, type StatementSection } from '../../books/reports'
import type { BooksData, ItemKind } from '../../books/types'
import { DateInput, NoCompany, ReportTable, money, ukDate, useBooks, yearRange } from '../../books/ui'
import { PrintArea } from './print'
import { NO_DEPARTMENT } from '../../books/departments'

type ReportId = 'tb' | 'pl' | 'bs' | 'aged-debtors' | 'aged-creditors' | 'sales-day' | 'purchase-day' | 'budget'

const REPORTS: { id: ReportId; label: string; help: string; range: boolean }[] = [
  { id: 'tb', label: 'Trial Balance', help: 'Every account with a balance, debits in one column and credits in the other. The two totals must always be equal; if they are, the double entry is complete.', range: false },
  { id: 'pl', label: 'Profit and Loss', help: 'Income less costs for a period: sales, cost of sales, gross profit, overheads and the net profit or loss.', range: true },
  { id: 'bs', label: 'Balance Sheet', help: 'What the business owns and owes on a date. Net assets always equal capital and reserves.', range: false },
  { id: 'aged-debtors', label: 'Aged Debtors', help: 'What each customer owes, split by how many days past the due date. Use it to chase late payers.', range: false },
  { id: 'aged-creditors', label: 'Aged Creditors', help: 'What the business owes each supplier, split by how overdue it is.', range: false },
  { id: 'sales-day', label: 'Sales Day Book', help: 'Every sales invoice and credit note in the period, with net, VAT and gross totals.', range: true },
  { id: 'purchase-day', label: 'Purchases Day Book', help: 'Every supplier bill and credit note in the period.', range: true },
  { id: 'budget', label: 'Budget vs Actual', help: 'Income and expenses compared with the budgets set in Accountant Tools.', range: true }
]

export function ReportsPage() {
  const { data, ctx } = useBooks()
  const { company } = useApp()
  const def = yearRange(company?.financialYearStartMonth ?? 4)
  const [report, setReport] = useState<ReportId>('tb')
  const [from, setFrom] = useState(def.from)
  const [to, setTo] = useState(def.to)
  const [dept, setDept] = useState('')
  if (!data || !ctx || !company) return <NoCompany />
  const meta = REPORTS.find((r) => r.id === report)!
  const built = build(data, report, from, to, dept || undefined)
  const deptName = dept === NO_DEPARTMENT ? 'No department' : data.departments.find((x) => x.code === dept)?.name
  return (
    <div className="flex h-full">
      <div className="w-52 shrink-0 border-r border-slate-300 bg-white py-2" role="tablist" aria-label="Reports" aria-orientation="vertical">
        {REPORTS.map((r) => (
          <button key={r.id} role="tab" aria-selected={r.id === report} onClick={() => setReport(r.id)} className={`block w-full px-3 py-1.5 text-left text-[12.5px] ${r.id === report ? 'bg-accent-100 font-semibold text-navy-900' : 'hover:bg-slate-100'}`}>{r.label}</button>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHeader
          title={meta.label}
          actions={
            <>
              <button className="btn" onClick={() => downloadCsv(`${report}-${to}.csv`, built.csv[0].map(String), built.csv.slice(1))}><Download size={13} /> Export CSV</button>
              <button className="btn" onClick={() => window.print()}><Printer size={13} /> Print</button>
            </>
          }
        />
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
          <BeginnerNote>{meta.help}</BeginnerNote>
          <div className="flex gap-3">
            {meta.range && <Field label="From"><DateInput value={from} onChange={setFrom} /></Field>}
            <Field label={meta.range ? 'To' : 'As at'}><DateInput value={to} onChange={setTo} /></Field>
            {(report === 'pl' || report === 'budget') && data.departments.length > 0 && (
              <Field label="Department" info="department">
                <select className="input w-56" value={dept} onChange={(e) => setDept(e.target.value)}>
                  <option value="">All departments (whole business)</option>
                  {data.departments.map((x) => <option key={x.code} value={x.code}>{x.code} – {x.name}</option>)}
                  <option value={NO_DEPARTMENT}>Lines with no department</option>
                </select>
              </Field>
            )}
            {report === 'budget' && dept && <p className="self-end pb-1 text-[12px] text-slate-500">Actuals are for this department only; budgets are set for the whole business.</p>}
          </div>
          <PrintArea>
            <div className="mb-2">
              <div className="text-[15px] font-semibold text-navy-900">{company.name}</div>
              <div className="text-[12.5px] text-slate-600">{meta.label} {meta.range ? `${ukDate(from)} to ${ukDate(to)}` : `as at ${ukDate(to)}`}{(report === 'pl' || report === 'budget') && deptName ? ` · Department: ${dept === NO_DEPARTMENT ? '' : `${dept} `}${deptName}` : ''}</div>
            </div>
            <div className="panel">{built.view}</div>
          </PrintArea>
        </div>
      </div>
    </div>
  )
}

type Csv = (string | number)[][]
const p2 = (p: number) => (p / 100).toFixed(2)

function sectionRows(s: StatementSection, csv: Csv): ReactNode[][] {
  csv.push([s.title, '', ''])
  const rows: ReactNode[][] = [[<b key="t">{s.title}</b>, '', '']]
  for (const r of s.rows) {
    rows.push([`${r.code} ${r.name}`, money(r.amount), ''])
    csv.push([`${r.code} ${r.name}`, p2(r.amount), ''])
  }
  rows.push([<i key="t">Total {s.title.toLowerCase()}</i>, '', money(s.total)])
  csv.push([`Total ${s.title.toLowerCase()}`, '', p2(s.total)])
  return rows
}

function build(data: BooksData, id: ReportId, from: string, to: string, dept?: string): { view: ReactNode; csv: Csv } {
  switch (id) {
    case 'tb': {
      const tb = trialBalance(data, to)
      return {
        view: <ReportTable head={['Code', 'Account', 'Debit', 'Credit']} align={['l', 'l', 'r', 'r']} rows={tb.rows.map((r) => [r.account.code, r.account.name, r.debit ? money(r.debit) : '', r.credit ? money(r.credit) : ''])} foot={['', tb.debit === tb.credit ? 'Totals (balanced)' : 'Totals – NOT BALANCED', money(tb.debit), money(tb.credit)]} />,
        csv: [['Code', 'Account', 'Debit', 'Credit'], ...tb.rows.map((r) => [r.account.code, r.account.name, p2(r.debit), p2(r.credit)]), ['', 'Totals', p2(tb.debit), p2(tb.credit)]]
      }
    }
    case 'pl': {
      const pl = profitAndLoss(data, from, to, dept)
      const csv: Csv = [['Line', 'Amount', 'Total']]
      const rows = [
        ...sectionRows(pl.sales, csv),
        ...sectionRows(pl.costOfSales, csv),
        [<b key="g">Gross profit</b>, '', <b key="v">{money(pl.grossProfit)}</b>],
        ...sectionRows(pl.otherIncome, csv),
        ...sectionRows(pl.overheads, csv)
      ]
      csv.push(['Gross profit', '', p2(pl.grossProfit)], [pl.netProfit >= 0 ? 'Net profit' : 'Net loss', '', p2(pl.netProfit)])
      return { view: <ReportTable head={['', '£', '£']} align={['l', 'r', 'r']} rows={rows} foot={[pl.netProfit >= 0 ? 'Net profit' : 'Net loss', '', money(pl.netProfit)]} />, csv }
    }
    case 'bs': {
      const bs = balanceSheet(data, to)
      const csv: Csv = [['Line', 'Amount', 'Total']]
      const rows = [
        ...sectionRows(bs.fixed, csv),
        ...sectionRows(bs.current, csv),
        ...sectionRows(bs.currentLiabilities, csv),
        [<b key="n">Net current assets</b>, '', money(bs.netCurrent)],
        ...sectionRows(bs.longTerm, csv),
        [<b key="a">Net assets</b>, '', <b key="v">{money(bs.netAssets)}</b>],
        ...sectionRows(bs.equity, csv)
      ]
      csv.push(['Net assets', '', p2(bs.netAssets)])
      return { view: <ReportTable head={['', '£', '£']} align={['l', 'r', 'r']} rows={rows} foot={[bs.netAssets === bs.equity.total ? 'Capital and reserves (equals net assets)' : 'Capital and reserves – DOES NOT AGREE', '', money(bs.equity.total)]} />, csv }
    }
    case 'aged-debtors':
    case 'aged-creditors': {
      const rows = agedReport(data, id === 'aged-debtors' ? 'CUSTOMER' : 'SUPPLIER', to)
      const head = ['A/C', 'Name', 'Current', '1–30 days', '31–60 days', '61–90 days', 'Over 90', 'Total']
      const t = (k: 'current' | 'd30' | 'd60' | 'd90' | 'older' | 'total') => sumPence(rows.map((r) => r[k]))
      return {
        view: <ReportTable head={head} align={['l', 'l', 'r', 'r', 'r', 'r', 'r', 'r']} rows={rows.map((r) => [r.code, r.name, money(r.current), money(r.d30), money(r.d60), money(r.d90), money(r.older), money(r.total)])} foot={['', 'Totals', money(t('current')), money(t('d30')), money(t('d60')), money(t('d90')), money(t('older')), money(t('total'))]} />,
        csv: [head, ...rows.map((r) => [r.code, r.name, p2(r.current), p2(r.d30), p2(r.d60), p2(r.d90), p2(r.older), p2(r.total)])]
      }
    }
    case 'sales-day':
    case 'purchase-day': {
      const kinds: ItemKind[] = id === 'sales-day' ? ['SI', 'SC'] : ['PI', 'PC']
      const items = data.items.filter((i) => kinds.includes(i.kind) && i.date >= from && i.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))
      const sign = (k: ItemKind) => (k === 'SC' || k === 'PC' ? -1 : 1)
      const name = (cid: string) => data.contacts.find((c) => c.id === cid)?.name ?? ''
      const head = ['Date', 'Number', 'Type', 'Account', 'Reference', 'Net', 'VAT', 'Gross']
      const live = items.filter((i) => !i.voided)
      return {
        view: <ReportTable head={head} align={['l', 'l', 'l', 'l', 'l', 'r', 'r', 'r']} rows={items.map((i) => [ukDate(i.date), i.number, ITEM_INFO[i.kind].label + (i.voided ? ' (void)' : ''), name(i.contactId), i.reference, money(i.net * sign(i.kind)), money(i.vat * sign(i.kind)), money(i.gross * sign(i.kind))])} foot={['', '', '', '', 'Totals (excluding void)', money(sumPence(live.map((i) => i.net * sign(i.kind)))), money(sumPence(live.map((i) => i.vat * sign(i.kind)))), money(sumPence(live.map((i) => i.gross * sign(i.kind))))]} />,
        csv: [head, ...items.map((i) => [i.date, i.number, ITEM_INFO[i.kind].label, name(i.contactId), i.reference, p2(i.net * sign(i.kind)), p2(i.vat * sign(i.kind)), p2(i.gross * sign(i.kind))])]
      }
    }
    case 'budget': {
      const rows = budgetVsActual(data, from, to, dept)
      const head = ['Code', 'Account', 'Budget', 'Actual', 'Variance']
      return {
        view: <ReportTable head={head} align={['l', 'l', 'r', 'r', 'r']} rows={rows.map((r) => [r.account.code, r.account.name, money(r.budget), money(r.actual), <span key="v" className={r.variance === 0 ? '' : (r.account.type === 'EXPENSE') === r.variance > 0 ? 'text-red-700' : 'text-emerald-700'}>{money(r.variance)}</span>])} />,
        csv: [head, ...rows.map((r) => [r.account.code, r.account.name, p2(r.budget), p2(r.actual), p2(r.variance)])]
      }
    }
  }
}
