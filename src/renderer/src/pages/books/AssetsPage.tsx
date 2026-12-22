import { useState } from 'react'
import { Plus } from 'lucide-react'
import { BeginnerNote, Badge, Field, Modal, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { addAsset, assetDepreciated, depreciationFor, disposeAsset, runDepreciation } from '../../books/engine'
import type { BooksData, FixedAsset } from '../../books/types'
import { AccountSelect, BankSelect, DateInput, Figure, MoneyInput, NoCompany, ReportTable, money, today, ukDate, useBooks } from '../../books/ui'
import type { Pence } from '@shared/money'

export function AssetsPage() {
  const { data, ctx } = useBooks()
  const { run } = useApp()
  const canWrite = useCan('write')
  const [adding, setAdding] = useState(false)
  const [disposing, setDisposing] = useState<FixedAsset | null>(null)
  const [month, setMonth] = useState(today().slice(0, 7))
  if (!data || !ctx) return <NoCompany />
  const pending = data.assets.reduce((s, a) => s + depreciationFor(a, month), 0)
  const live = data.assets.filter((a) => !a.disposal)
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Fixed Assets" subtitle="Asset register, monthly depreciation and disposals" actions={<button className="btn btn-primary" disabled={!canWrite} onClick={() => setAdding(true)}><Plus size={13} /> Add asset</button>} />
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        <BeginnerNote title="Fixed assets and depreciation">
          A fixed asset is something the business keeps and uses for more than a year, such as a van or computer. Its cost is spread over its useful life as <b>depreciation</b>, an expense each month. Straight line charges the same amount each month; reducing balance charges a percentage of what is left. Record the purchase itself as a supplier bill or bank payment to the cost account, or tick "post the purchase" when adding the asset.
        </BeginnerNote>
        <div className="grid grid-cols-4 gap-3">
          <Figure label="Assets in use" value={live.length} />
          <Figure label="Total cost" value={money(live.reduce((s, a) => s + a.cost, 0))} />
          <Figure label="Accumulated depreciation" value={money(live.reduce((s, a) => s + assetDepreciated(a), 0))} />
          <Figure label="Net book value" value={money(live.reduce((s, a) => s + a.cost - assetDepreciated(a), 0))} />
        </div>
        <div className="panel flex items-end gap-3 p-3">
          <Field label="Month"><input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
          <div className="pb-1 text-[12.5px]">Depreciation due for this month: <b>{money(pending)}</b></div>
          <button className="btn btn-primary ml-auto" disabled={!canWrite || pending === 0} onClick={() => run(() => runDepreciation(ctx, month), `Depreciation for ${month} posted`)}>Post depreciation</button>
        </div>
        <div className="panel">
          <ReportTable
            head={['Ref', 'Description', 'Acquired', 'Method', 'Cost', 'Depreciated', 'Net book value', 'Status', '']}
            align={['l', 'l', 'l', 'l', 'r', 'r', 'r', 'l', 'l']}
            rows={data.assets.map((a) => [
              a.code,
              a.name,
              ukDate(a.acquiredDate),
              a.method === 'STRAIGHT_LINE' ? `Straight line, ${a.lifeMonths} months` : `Reducing balance ${a.annualRateBp / 100}% a year`,
              money(a.cost),
              money(assetDepreciated(a)),
              money(a.cost - assetDepreciated(a)),
              a.disposal ? <Badge key="s" tone="slate">Disposed {ukDate(a.disposal.date)}</Badge> : <Badge key="s" tone="green">In use</Badge>,
              a.disposal ? '' : <button key="d" className="btn" disabled={!canWrite} onClick={() => setDisposing(a)}>Dispose</button>
            ])}
          />
        </div>
      </div>
      {adding && <AddAsset data={data} onClose={() => setAdding(false)} />}
      {disposing && <Dispose data={data} asset={disposing} onClose={() => setDisposing(null)} />}
    </div>
  )
}

function AddAsset({ data, onClose }: { data: BooksData; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const [a, setA] = useState<Omit<FixedAsset, 'id' | 'runs' | 'disposal'>>({ code: '', name: '', costAccount: '0100', depreciationAccount: '0110', cost: 0, residual: 0, acquiredDate: today(), method: 'STRAIGHT_LINE', lifeMonths: 36, annualRateBp: 2500 })
  const [postPurchase, setPostPurchase] = useState(false)
  const [bank, setBank] = useState(data.accounts.find((x) => x.group === 'BANK')?.code ?? '')
  const set = <K extends keyof typeof a>(k: K, v: (typeof a)[K]) => setA((x) => ({ ...x, [k]: v }))
  return (
    <Modal
      title="Add fixed asset"
      onClose={onClose}
      width={620}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={async () => { if (ctx && (await run(() => addAsset(ctx, a, postPurchase ? bank : undefined).then(() => true), 'Asset added'))) onClose() }}>Add asset</button></>}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Asset reference" required><input className="input uppercase" value={a.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="e.g. PC-001" autoFocus /></Field>
        <Field label="Description" required><input className="input" value={a.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Cost account"><AccountSelect data={data} value={a.costAccount} onChange={(v) => set('costAccount', v)} filter={(x) => x.group === 'FIXED_ASSET'} /></Field>
        <Field label="Accumulated depreciation account"><AccountSelect data={data} value={a.depreciationAccount} onChange={(v) => set('depreciationAccount', v)} filter={(x) => x.group === 'FIXED_ASSET'} /></Field>
        <Field label="Date acquired" required><DateInput value={a.acquiredDate} onChange={(v) => set('acquiredDate', v)} /></Field>
        <Field label="Cost (excluding reclaimable VAT)" required><MoneyInput value={a.cost || null} onChange={(v) => set('cost', v ?? 0)} /></Field>
        <Field label="Method">
          <select className="input" value={a.method} onChange={(e) => set('method', e.target.value as FixedAsset['method'])}>
            <option value="STRAIGHT_LINE">Straight line</option>
            <option value="REDUCING_BALANCE">Reducing balance</option>
          </select>
        </Field>
        {a.method === 'STRAIGHT_LINE' ? (
          <Field label="Useful life (months)"><input className="input" type="number" min={1} value={a.lifeMonths} onChange={(e) => set('lifeMonths', Number(e.target.value))} /></Field>
        ) : (
          <Field label="Rate per year (%)"><input className="input" type="number" min={1} max={100} value={a.annualRateBp / 100} onChange={(e) => set('annualRateBp', Math.round(Number(e.target.value) * 100))} /></Field>
        )}
        <Field label="Residual value" hint="What it should be worth at the end of its life"><MoneyInput value={a.residual || null} onChange={(v) => set('residual', v ?? 0)} /></Field>
        <div className="col-span-2 flex items-center gap-3 text-[12.5px]">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={postPurchase} onChange={(e) => setPostPurchase(e.target.checked)} /> Also post the purchase as a payment from</label>
          <BankSelect data={data} value={bank} onChange={setBank} className="w-64" />
        </div>
      </div>
    </Modal>
  )
}

function Dispose({ data, asset, onClose }: { data: BooksData; asset: FixedAsset; onClose: () => void }) {
  const { ctx } = useBooks()
  const { run } = useApp()
  const [date, setDate] = useState(today())
  const [proceeds, setProceeds] = useState<Pence | null>(null)
  const [bank, setBank] = useState(data.accounts.find((x) => x.group === 'BANK')?.code ?? '')
  const nbv = asset.cost - assetDepreciated(asset)
  const diff = (proceeds ?? 0) - nbv
  return (
    <Modal title={`Dispose of ${asset.code} ${asset.name}`} onClose={onClose} width={480} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={async () => { if (ctx && (await run(() => disposeAsset(ctx, asset.id, date, proceeds ?? 0, bank).then(() => true), 'Disposal posted'))) onClose() }}>Post disposal</button></>}>
      <div className="grid gap-3">
        <Field label="Disposal date"><DateInput value={date} onChange={setDate} /></Field>
        <Field label="Sale proceeds (0 if scrapped)"><MoneyInput value={proceeds} onChange={setProceeds} /></Field>
        <Field label="Paid into"><BankSelect data={data} value={bank} onChange={setBank} /></Field>
        <div className="text-[12.5px]">Net book value {money(nbv)} → {diff >= 0 ? 'profit' : 'loss'} on disposal <b>{money(Math.abs(diff))}</b> (posted to 6910). Post any depreciation up to the disposal month first.</div>
      </div>
    </Modal>
  )
}
