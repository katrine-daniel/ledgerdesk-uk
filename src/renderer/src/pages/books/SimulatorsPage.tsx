import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import type { Pence } from '@shared/money'
import { BeginnerNote, Badge, Field, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { addStatementLines, simulateRti, simulateVatSubmission } from '../../books/engine'
import type { BooksData } from '../../books/types'
import { BankSelect, DateInput, MoneyInput, NoCompany, ReportTable, SubTabs, money, today, ukDate, useBooks } from '../../books/ui'

type Tab = 'feed' | 'vat' | 'rti'

export function SimulatorsPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('feed')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Simulated Services" subtitle="Practise connected tasks safely" />
      <div className="border-b border-accent-100 bg-accent-50 px-4 py-1.5 text-[12px] font-semibold text-accent-700">DEMO – these simulators never contact a real bank or HMRC. Receipts they give are made-up DEMO references.</div>
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'feed', label: 'DEMO bank feed' }, { id: 'vat', label: 'DEMO HMRC VAT (MTD)' }, { id: 'rti', label: 'DEMO HMRC payroll (RTI)' }]} />
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'feed' && <BankFeed data={data} />}
        {tab === 'vat' && <VatSim data={data} />}
        {tab === 'rti' && <RtiSim data={data} />}
      </div>
    </div>
  )
}

interface FeedLine {
  date: string
  description: string
  amountIn: Pence | null
  amountOut: Pence | null
}

function BankFeed({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [bank, setBank] = useState(data.accounts.find((a) => a.group === 'BANK')?.code ?? '')
  const blank = (): FeedLine => ({ date: today(), description: '', amountIn: null, amountOut: null })
  const [lines, setLines] = useState<FeedLine[]>([blank()])
  const set = (i: number, p: Partial<FeedLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)))
  const send = async () => {
    if (!ctx) return
    const out = lines.filter((l) => l.description && (l.amountIn || l.amountOut)).map((l) => ({ date: l.date, description: l.description, amount: (l.amountIn ?? 0) - (l.amountOut ?? 0) }))
    const added = await run(() => addStatementLines(ctx, bank, out, 'DEMO_FEED'), 'Sent to the bank feed')
    if (added !== undefined) setLines([blank()])
  }
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="DEMO bank feed">
        Real accounting software can receive transactions straight from the bank. Here you play the bank: type what appears on the account, send it, then go to <b>Bank → Statement lines</b> to match each line to a transaction or create one from it, and reconcile.
      </BeginnerNote>
      <Field label="Bank account" className="w-80"><BankSelect data={data} value={bank} onChange={setBank} /></Field>
      <div className="panel">
        <table className="w-full text-[12.5px]">
          <thead className="bg-slate-100 text-slate-600">
            <tr><th className="w-40 px-2 py-1 text-left">Date</th><th className="px-2 py-1 text-left">Description on statement</th><th className="w-32 px-2 py-1 text-right">Money in</th><th className="w-32 px-2 py-1 text-right">Money out</th><th className="w-8" /></tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td className="px-1 py-0.5"><DateInput value={l.date} onChange={(v) => set(i, { date: v })} /></td>
                <td className="px-1 py-0.5"><input className="input" value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="e.g. CARD PAYMENT OFFICE WORLD" /></td>
                <td className="px-1 py-0.5"><MoneyInput value={l.amountIn} onChange={(v) => set(i, { amountIn: v, amountOut: v ? null : l.amountOut })} /></td>
                <td className="px-1 py-0.5"><MoneyInput value={l.amountOut} onChange={(v) => set(i, { amountOut: v, amountIn: v ? null : l.amountIn })} /></td>
                <td className="text-center"><button className="text-slate-400 hover:text-red-700 disabled:opacity-30" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 size={13} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="flex justify-between border-t border-slate-200 p-2">
          <button className="btn" onClick={() => setLines((ls) => [...ls, blank()])}><Plus size={13} /> Add line</button>
          <button className="btn btn-primary" disabled={!canWrite || !bank} onClick={send}>Send to DEMO feed</button>
        </div>
      </div>
    </div>
  )
}

function VatSim({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, notify } = useApp()
  const canManage = useCan('manage')
  const returns = [...data.vatReturns].sort((a, b) => b.periodEnd.localeCompare(a.periodEnd))
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Making Tax Digital for VAT (simulated)">
        VAT-registered businesses send returns to HMRC from their software. Finalise a return in the VAT module first, then submit it here. The simulator checks the boxes add up and gives a DEMO receipt. Nothing is sent anywhere.
      </BeginnerNote>
      <div className="panel">
        <ReportTable
          head={['Period', 'Box 3', 'Box 4', 'Box 5', 'Status', '']}
          align={['l', 'r', 'r', 'r', 'l', 'l']}
          rows={returns.map((r) => [
            `${ukDate(r.periodStart)} – ${ukDate(r.periodEnd)}`,
            money(r.boxes[2]),
            money(r.boxes[3]),
            money(r.boxes[4]),
            r.submission ? <Badge key="s" tone="green">Accepted {r.submission.receipt}</Badge> : <Badge key="s" tone="amber">Ready to submit</Badge>,
            r.submission ? '' : (
              <button
                key="b"
                className="btn btn-primary"
                disabled={!canManage}
                onClick={async () => {
                  if (!ctx) return
                  if (r.boxes[2] !== r.boxes[0] + r.boxes[1] || r.boxes[4] !== r.boxes[2] - r.boxes[3]) {
                    notify('error', 'DEMO HMRC rejected the return: the boxes do not add up')
                    return
                  }
                  const receipt = await run(() => simulateVatSubmission(ctx, r.id))
                  if (receipt) notify('success', `DEMO HMRC accepted the return. Receipt ${receipt}`)
                }}
              >
                Submit (DEMO)
              </button>
            )
          ])}
        />
      </div>
      {!returns.length && <div className="text-[12.5px] text-slate-500">No finalised VAT returns yet. Prepare one in VAT → VAT return.</div>}
    </div>
  )
}

function RtiSim({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, notify } = useApp()
  const canWrite = useCan('write')
  const runs = [...data.payRuns].sort((a, b) => b.payDate.localeCompare(a.payDate))
  return (
    <div className="space-y-3 p-3">
      <BeginnerNote title="Real Time Information (simulated)">
        Employers tell HMRC about pay on or before each payday with a Full Payment Submission (FPS). Submit each training pay run here to practise. Nothing is sent to HMRC.
      </BeginnerNote>
      <div className="panel">
        <ReportTable
          head={['Pay run', 'Pay date', 'Employees', 'Gross pay', 'Status', '']}
          align={['l', 'l', 'r', 'r', 'l', 'l']}
          rows={runs.map((r) => [
            `${r.taxYear} month ${r.taxMonth}`,
            ukDate(r.payDate),
            r.payslips.length,
            money(r.payslips.reduce((s, p) => s + p.gross, 0)),
            r.rti ? <Badge key="s" tone="green">Accepted {r.rti.receipt}</Badge> : <Badge key="s" tone="amber">Not sent</Badge>,
            r.rti ? '' : <button key="b" className="btn btn-primary" disabled={!canWrite} onClick={async () => { if (!ctx) return; const receipt = await run(() => simulateRti(ctx, r.id)); if (receipt) notify('success', `DEMO FPS accepted. Receipt ${receipt}`) }}>Send FPS (DEMO)</button>
          ])}
        />
      </div>
      {!runs.length && <div className="text-[12.5px] text-slate-500">Run payroll first (Payroll → Run payroll).</div>}
    </div>
  )
}
