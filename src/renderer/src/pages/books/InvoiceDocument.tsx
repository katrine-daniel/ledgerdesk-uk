import type { CompanyDetail } from '@shared/ipc-contract'
import { ITEM_INFO } from '../../books/engine'
import type { Contact, InvoiceLayout, Item } from '../../books/types'
import { money, ukDate } from '../../books/ui'
import { fmtForeign, formatRate } from '../../books/currency'

/**
 * A printable sales or purchase document laid out with the company's invoice layout settings.
 * Used by the document view and by the live preview in Invoice Layout.
 */
export function InvoiceDocument({ company, item, contact, layout, outstanding }: { company: CompanyDetail; item: Item; contact?: Contact; layout: InvoiceLayout; outstanding?: number }) {
  const info = ITEM_INFO[item.kind]
  const vatOn = company.vatRegistered
  const accent = layout.accentColour
  const isSale = info.contact === 'CUSTOMER'
  const isInvoice = item.kind === 'SI'
  const bank = isSale && (layout.accountNumber || layout.sortCode || layout.bankName)
  const fx = item.fx
  const fl = fx?.lines && fx.lines.length === item.lines.length ? fx.lines : null
  const m = (gbp: number, foreign?: number) => (fx && fl && foreign !== undefined ? fmtForeign(fx.currency, foreign) : money(gbp))
  const qty = (q: number) => (q / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 })
  return (
    <div className="text-[12.5px] text-slate-900">
      <div className="flex items-start justify-between gap-4 border-b-4 pb-3" style={{ borderColor: accent }}>
        <div className="flex min-w-0 items-start gap-3">
          {layout.logoDataUrl && <img src={layout.logoDataUrl} alt={`${company.name} logo`} className="max-h-16 max-w-40 object-contain" />}
          <div>
            <div className="text-[17px] font-semibold" style={{ color: accent }}>{company.tradingName || company.name}</div>
            <div>{company.addressLine1}{company.addressLine2 ? `, ${company.addressLine2}` : ''}</div>
            <div>{company.town}{company.county ? `, ${company.county}` : ''} {company.postcode}</div>
            {(company.phone || company.email) && <div>{[company.phone, company.email].filter(Boolean).join(' · ')}</div>}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="whitespace-nowrap text-[20px] font-semibold uppercase tracking-wide" style={{ color: accent }}>{vatOn && isInvoice ? 'VAT invoice' : info.label}</div>
          <table className="ml-auto mt-1">
            <tbody>
              <tr><td className="whitespace-nowrap pr-2 text-slate-500">Number</td><td className="font-semibold">{item.number}</td></tr>
              <tr><td className="whitespace-nowrap pr-2 text-slate-500">{vatOn && isInvoice ? 'Date / tax point' : 'Date'}</td><td>{ukDate(item.date)}</td></tr>
              {layout.showDueDate && info.charge && !info.money && <tr><td className="whitespace-nowrap pr-2 text-slate-500">Due date</td><td>{ukDate(item.dueDate)}</td></tr>}
              {item.reference && <tr><td className="whitespace-nowrap pr-2 text-slate-500">Your ref.</td><td>{item.reference}</td></tr>}
              {contact && <tr><td className="whitespace-nowrap pr-2 text-slate-500">Account</td><td>{contact.code}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="my-3">
        <div className="text-[11px] font-semibold uppercase text-slate-500">{isSale ? 'Invoice to' : 'Supplier'}</div>
        <div className="font-semibold">{contact?.name}</div>
        {contact?.contactName && <div>FAO {contact.contactName}</div>}
        <div>{[contact?.addressLine1, contact?.addressLine2, contact?.town, contact?.postcode].filter(Boolean).join(', ')}</div>
      </div>

      {info.money ? (
        <div className="text-[13px]">Amount: <b>{money(item.gross)}</b> via bank account {item.bankCode}{fx && <> ({fmtForeign(fx.currency, fx.gross)} at {formatRate(fx.rate)}{fx.gainLoss ? `, exchange ${fx.gainLoss > 0 ? 'gain' : 'loss'} ${money(Math.abs(fx.gainLoss))}` : ''})</>}</div>
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr className="text-left text-white" style={{ background: accent }}>
              <th className="px-2 py-1 font-medium">Description</th>
              <th className="px-2 py-1 text-right font-medium">Qty</th>
              <th className="px-2 py-1 text-right font-medium">Unit price</th>
              {vatOn && <th className="px-2 py-1 text-right font-medium">VAT rate</th>}
              <th className="px-2 py-1 text-right font-medium">Net</th>
              {vatOn && <th className="px-2 py-1 text-right font-medium">VAT</th>}
            </tr>
          </thead>
          <tbody>
            {item.lines.map((l, i) => (
              <tr key={i} className="border-b border-slate-200">
                <td className="px-2 py-1">{l.description}</td>
                <td className="num px-2 py-1 text-right">{qty(l.quantity)}</td>
                <td className="num px-2 py-1 text-right">{m(l.unitPrice, fl?.[i].unitPrice)}</td>
                {vatOn && <td className="px-2 py-1 text-right">{l.vatCode}</td>}
                <td className="num px-2 py-1 text-right">{m(l.net, fl?.[i].net)}</td>
                {vatOn && <td className="num px-2 py-1 text-right">{m(l.vat, fl?.[i].vat)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {!info.money && (
        <div className="mt-2 flex justify-end">
          <table className="min-w-56">
            <tbody>
              {vatOn && <tr><td className="pr-4 text-slate-500">Net total</td><td className="num text-right">{m(item.net, fx?.net)}</td></tr>}
              {vatOn && <tr><td className="pr-4 text-slate-500">VAT</td><td className="num text-right">{m(item.vat, fx?.vat)}</td></tr>}
              <tr className="border-t-2 text-[14px] font-semibold" style={{ borderColor: accent }}><td className="pr-4 pt-1">{isInvoice ? 'Total due' : 'Total'}</td><td className="num pt-1 text-right">{m(item.gross, fx?.gross)}</td></tr>
              {fx && fl && <tr className="text-[11.5px] text-slate-500"><td className="pr-4">Sterling equivalent at {formatRate(fx.rate)}</td><td className="num text-right">{money(item.gross)}{vatOn ? ` (VAT ${money(item.vat)})` : ''}</td></tr>}
              {!fx && outstanding !== undefined && outstanding !== item.gross && <tr><td className="pr-4 text-slate-500">Still to pay</td><td className="num text-right">{money(outstanding)}</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {item.description && <div className="mt-2">Notes: {item.description}</div>}

      {isInvoice && (bank || layout.paymentNote) && (
        <div className="mt-4 border p-2" style={{ borderColor: accent }}>
          <div className="font-semibold" style={{ color: accent }}>How to pay</div>
          {bank && (
            <div className="grid grid-cols-[auto_1fr] gap-x-3">
              {layout.bankName && <><span className="text-slate-500">Bank</span><span>{layout.bankName}</span></>}
              {layout.accountName && <><span className="text-slate-500">Account name</span><span>{layout.accountName}</span></>}
              {layout.sortCode && <><span className="text-slate-500">Sort code</span><span className="num">{layout.sortCode}</span></>}
              {layout.accountNumber && <><span className="text-slate-500">Account number</span><span className="num">{layout.accountNumber}</span></>}
            </div>
          )}
          {layout.paymentNote && <div className="mt-1">{layout.paymentNote}</div>}
        </div>
      )}

      {isInvoice && layout.showRemittance && (
        <div className="mt-4 border-t border-dashed border-slate-400 pt-2 text-[11.5px]">
          <div className="font-semibold">Remittance advice – please return with your payment</div>
          <div className="grid grid-cols-4 gap-2">
            <span>From: {contact?.name}</span>
            <span>Account: {contact?.code}</span>
            <span>Invoice: {item.number}</span>
            <span className="text-right">Amount: {m(item.gross, fx?.gross)}</span>
          </div>
        </div>
      )}

      <div className="mt-4 border-t border-slate-200 pt-2 text-center text-[10.5px] text-slate-500">
        {layout.footerText && <div className="whitespace-pre-line">{layout.footerText}</div>}
        <div>
          {company.name}
          {company.companyNumber ? ` · Registered in England and Wales no. ${company.companyNumber}` : ''}
          {company.vatNumber && vatOn ? ` · VAT reg. ${company.vatNumber}` : ''}
        </div>
        {company.isTraining && <div>Training document · fictional company · not for statutory filing</div>}
      </div>
    </div>
  )
}
