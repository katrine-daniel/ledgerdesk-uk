import { useRef, useState } from 'react'
import { Download, FileUp, Upload } from 'lucide-react'
import { BeginnerNote, Confirm, PageHeader } from '../../components/ui'
import { useApp, useCan } from '../../state/app-state'
import { backupFileName, csvTemplate, importColumns, importCsv, makeBackup, parseBackup, previewImport, restoreBackup, summarise, type BackupFile, type ImportKind, type ImportPreview } from '../../books/dataio'
import { BooksError } from '../../books/store'
import type { BooksData } from '../../books/types'
import { NoCompany, SubTabs, today, ukDate, useBooks } from '../../books/ui'

type Tab = 'backup' | 'restore' | 'import'

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function DataToolsPage() {
  const { data, ctx } = useBooks()
  const [tab, setTab] = useState<Tab>('backup')
  if (!data || !ctx) return <NoCompany />
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Backup & Import" info="backup" subtitle="Back up and restore the books as a file, and import customers, suppliers and products from CSV" />
      <SubTabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'backup', label: 'Back up' }, { id: 'restore', label: 'Restore' }, { id: 'import', label: 'Import CSV' }]} />
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {tab === 'backup' && <Backup data={data} />}
        {tab === 'restore' && <Restore />}
        {tab === 'import' && <ImportCsv data={data} />}
      </div>
    </div>
  )
}

function Backup({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, company } = useApp()
  const s = summarise(data)
  return (
    <div className="max-w-3xl space-y-3">
      <BeginnerNote title="Why back up?">
        A backup is a copy of all the books of this company (accounts, customers, suppliers, products, transactions, VAT returns, payroll and settings) saved as one file on your computer. Take one before trying something new, at every month end and before the year end, and keep it somewhere safe. The web demo stores everything in this browser only, so a backup is also how you move your practice work to another computer.
      </BeginnerNote>
      <div className="panel p-3 text-[12.5px]">
        <p className="mb-2">
          <b>{company?.name}</b>: {s.transactions} transactions, {s.items} invoices, credit notes and payments, {s.contacts} customers and suppliers, {s.products} products.
        </p>
        <button
          className="btn btn-primary"
          onClick={() =>
            run(async () => {
              if (!ctx) return
              const file = makeBackup(ctx)
              download(backupFileName(ctx.company.name, today()), JSON.stringify(file, null, 1), 'application/json')
            }, 'Backup file downloaded')
          }
        >
          <Download size={13} /> Download backup file
        </button>
        <p className="mt-2 text-slate-500">The file name includes today's date. Company details, financial years and the Audit Trail are kept by the application itself and are not part of the file.</p>
      </div>
    </div>
  )
}

function Restore() {
  const { ctx } = useBooks()
  const { run, company, notify } = useApp()
  const canManage = useCan('manage')
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<BackupFile | null>(null)
  const [confirm, setConfirm] = useState(false)
  const onFile = async (f: File) => {
    try {
      setFile(parseBackup(await f.text()))
    } catch (e) {
      setFile(null)
      notify('error', e instanceof BooksError ? e.message : 'The file could not be read')
    }
  }
  const s = file ? summarise(file.books) : null
  return (
    <div className="max-w-3xl space-y-3">
      <BeginnerNote title="Restoring a backup">
        Restoring <b>replaces all the books of the open company</b> with the ones in the backup file. Anything entered since the backup was taken is lost, so back up first if you are unsure. Only an Administrator or Accountant can restore. Entries in locked periods are protected: a backup that would change them is refused until those periods are unlocked.
      </BeginnerNote>
      <div className="panel space-y-2 p-3 text-[12.5px]">
        <input ref={input} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = '' }} />
        <button className="btn" disabled={!canManage} onClick={() => input.current?.click()}><FileUp size={13} /> Choose backup file…</button>
        {!canManage && <p className="text-slate-500">Switch to an Administrator or Accountant (top right) to restore.</p>}
        {file && s && (
          <div className="space-y-2 border-t border-slate-200 pt-2">
            <p>
              Backup of <b>{file.company.name}</b> made {file.exportedAt ? ukDate(file.exportedAt.slice(0, 10)) : 'on an unknown date'}: {s.transactions} transactions, {s.items} documents, {s.contacts} customers and suppliers, {s.products} products. Every transaction in it balances.
            </p>
            {file.company.id && file.company.id !== company?.id && <p className="text-amber-800">This backup was taken from a different company. Restoring it will copy those books into <b>{company?.name}</b>.</p>}
            <button className="btn btn-danger" onClick={() => setConfirm(true)}><Upload size={13} /> Restore into {company?.name}</button>
          </div>
        )}
      </div>
      {confirm && file && ctx && (
        <Confirm
          title="Restore backup"
          danger
          confirmLabel="Replace the books"
          message={`All the books of ${company?.name} will be replaced by the backup of ${file.company.name}. Anything entered since then will be lost. This cannot be undone except by restoring another backup.`}
          onConfirm={async () => {
            setConfirm(false)
            if (await run(() => restoreBackup(ctx, file), 'Backup restored')) setFile(null)
          }}
          onCancel={() => setConfirm(false)}
        />
      )}
    </div>
  )
}

const KIND_LABEL: Record<ImportKind, string> = { CUSTOMER: 'Customers', SUPPLIER: 'Suppliers', PRODUCT: 'Products', DEPARTMENT: 'Departments' }

function ImportCsv({ data }: { data: BooksData }) {
  const { ctx } = useBooks()
  const { run, notify } = useApp()
  const canWrite = useCan('write')
  const input = useRef<HTMLInputElement>(null)
  const [kind, setKind] = useState<ImportKind>('CUSTOMER')
  const [text, setText] = useState('')
  const [name, setName] = useState('')
  let preview: ImportPreview<unknown> | null = null
  let problem = ''
  if (text) {
    try {
      preview = previewImport(data, kind, text)
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e)
    }
  }
  return (
    <div className="max-w-4xl space-y-3">
      <BeginnerNote title="Importing from a spreadsheet">
        If you already keep a list of customers, suppliers or products in a spreadsheet, save it as a <b>CSV</b> file and import it here instead of typing each one. Download the template to see the column headings; the first row must hold the headings. Amounts are in pounds (for example 1250.00). Rows whose reference already exists are skipped. If any row has a problem, nothing is imported and each problem is listed so you can fix the file.
      </BeginnerNote>
      <div className="panel flex flex-wrap items-end gap-3 p-3 text-[12.5px]">
        <label className="flex flex-col gap-1">
          <span className="font-medium">Import</span>
          <select className="input w-44" value={kind} onChange={(e) => setKind(e.target.value as ImportKind)}>
            {(Object.keys(KIND_LABEL) as ImportKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
          </select>
        </label>
        <button className="btn" onClick={() => download(`${KIND_LABEL[kind].toLowerCase()}-template.csv`, csvTemplate(kind), 'text/csv;charset=utf-8')}><Download size={13} /> Download template</button>
        <input ref={input} type="file" accept=".csv,text/csv" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { setText(await f.text()); setName(f.name) } catch { notify('error', 'The file could not be read') } }} />
        <button className="btn" disabled={!canWrite} onClick={() => input.current?.click()}><FileUp size={13} /> Choose CSV file…</button>
        {name && <span className="text-slate-600">{name}</span>}
      </div>
      <div className="text-[11.5px] text-slate-500">
        Columns: {importColumns(kind).map((c) => `${c.label}${c.required ? ' (required)' : ''}`).join(', ')}.
      </div>
      {problem && <div className="border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-800">{problem}</div>}
      {preview && (
        <div className="panel p-3 text-[12.5px]">
          <p><b>{preview.records.length}</b> new {KIND_LABEL[kind].toLowerCase()} ready to import{preview.skipped.length ? `, ${preview.skipped.length} skipped because they already exist` : ''}{preview.errors.length ? `, ${preview.errors.length} problem(s)` : ''}.</p>
          {preview.errors.length > 0 && <ul className="mt-2 list-disc pl-5 text-red-800">{preview.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          {preview.skipped.length > 0 && <details className="mt-2"><summary className="cursor-pointer text-slate-600">Skipped rows</summary><ul className="list-disc pl-5">{preview.skipped.map((s) => <li key={s}>{s}</li>)}</ul></details>}
          <button
            className="btn btn-primary mt-3"
            disabled={!canWrite || !!preview.errors.length || !preview.records.length}
            onClick={async () => {
              if (!ctx) return
              const r = await run(() => importCsv(ctx, kind, text), `${KIND_LABEL[kind]} imported`)
              if (r) {
                setText('')
                setName('')
              }
            }}
          >
            <Upload size={13} /> Import {preview.records.length} {KIND_LABEL[kind].toLowerCase()}
          </button>
        </div>
      )}
    </div>
  )
}
