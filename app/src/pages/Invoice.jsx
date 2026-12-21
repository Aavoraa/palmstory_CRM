import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Phone, Printer } from 'lucide-react'
import { api, day, rupees, todayIndia, useLoad, usePrintTitle } from '../api'
import { Alert, Dialog, Field, Loaded, useToast } from '../ui'
import { Sheet, Signature, TableHead, WithFormat } from '../Sheet'
import { wording } from '../paperFormat'
import { WordPaper, invoiceValues } from '../WordPaper'
import { amounts, boxSize, inWords } from '../invoiceFormat'

export default function Invoice() {
  const { id } = useParams()
  const [gst, setGst] = useState('')
  const state = useLoad(`/orders/${id}/invoice${gst ? `?gst=${encodeURIComponent(gst)}` : ''}`)
  return (
    <>
      <Link to={`/orders/${id}`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> {state.data?.order_number || 'Order'}</Link>
      <Loaded state={state}>{(v) => (v.invoice ? <Issued v={v} onChange={state.setData} /> : <Create v={v} gst={gst} setGst={setGst} onChange={state.setData} />)}</Loaded>
    </>
  )
}

/** An invoice without an order, or a cancelled one */
export function InvoiceById() {
  const { id } = useParams()
  const state = useLoad(`/invoices/${id}`)
  return (
    <>
      <Link to="/invoices?view=created" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> Invoices</Link>
      <Loaded state={state}>{(v) => <Issued v={v} onChange={state.reload} />}</Loaded>
    </>
  )
}

function Create({ v, gst, setGst, onChange }) {
  const toast = useToast()
  const [name, setName] = useState(v.preview.order.customer)
  const [company, setCompany] = useState('')
  const [gstin, setGstin] = useState('')
  const [number, setNumber] = useState(v.next_number)
  const [omitNumber, setOmitNumber] = useState(false)
  const [invoiceDate, setInvoiceDate] = useState(todayIndia())
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const r = await api('POST', `/orders/${v.order_id}/invoice`, { buyer_name: name, buyer_company: company, buyer_gstin: gstin, gst_rate: gst, number: omitNumber ? null : number === v.next_number ? '' : number, invoice_date: invoiceDate, total: v.preview.order.total })
      toast(r.invoice.number ? `Invoice ${r.invoice.number} created` : 'Invoice created without a number')
      onChange(r)
    } catch (x) { setErr(x); setBusy(false) }
  }
  const blocked = v.block
  // asked for only when a product in the order has no rate in Settings
  const gstField = v.noRate && v.status !== 'cancelled' && <Field label="GST % (optional)" inputMode="decimal" className="mb-4 max-w-80" hint="Already included in the order’s prices. Leave empty for no GST." value={gst} onChange={(e) => setGst(e.target.value.replace(/[^\d.]/g, ''))} />
  return (
    <>
      <h1 className="mb-6">Create invoice</h1>
      {v.cancelled.length > 0 && <p className="mb-4 text-sm text-muted">Cancelled earlier: {v.cancelled.join(', ')}</p>}
      {/* stays in one place, so it keeps the cursor while the preview below changes */}
      {gstField}
      {blocked ? (
        <div className="mb-6"><Alert>{blocked}</Alert></div>
      ) : (
        <form className="panel mb-6 grid gap-4 p-5" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field label="Invoice number" autoComplete="off" maxLength={16} hint="Change it to use your own. The next one carries on from here." value={omitNumber ? '' : number} disabled={omitNumber} onChange={(e) => setNumber(e.target.value.toUpperCase())} error={err?.fields?.number} />
            <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={omitNumber} onChange={(e) => setOmitNumber(e.target.checked)} /> Create without an invoice number</label>
            <Field label="Invoice date" type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} error={err?.fields?.invoice_date} />
            <Field label="Bill to" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            <Field label="Company (optional)" autoComplete="off" maxLength={120} value={company} onChange={(e) => setCompany(e.target.value)} />
            <Field label="Customer’s GSTIN (optional)" autoComplete="off" hint="For business customers" value={gstin} onChange={(e) => setGstin(e.target.value)} error={err?.fields?.buyer_gstin} />
          </div>
          {err && !err.fields?.buyer_gstin && !err.fields?.number && <Alert>{err.message}</Alert>}
          <div className="flex flex-wrap items-center gap-4">
            <button className="btn btn-main" aria-busy={busy}>Create invoice</button>
            <p className="text-sm text-muted">Check the preview first. An invoice can’t be edited later, only cancelled.</p>
          </div>
        </form>
      )}
      <h2 className="mb-3">Preview</h2>
      <div className="panel overflow-x-auto p-5 sm:p-8"><Paper inv={{ ...v.preview, number: blocked || omitNumber ? '' : number.trim() || v.next_number, invoice_date: invoiceDate, buyer: { name: name.trim() || v.preview.order.customer, company: company.trim(), gstin: gstin.trim().toUpperCase() } }} paid={v.paid} /></div>
    </>
  )
}

function Issued({ v, onChange }) {
  const toast = useToast()
  const [ask, setAsk] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inv = v.invoice
  usePrintTitle(inv.number ? `Invoice ${inv.number}` : 'Invoice')
  const close = () => { setAsk(false); setError('') }
  const cancel = async () => {
    if (busy) return
    setBusy(true)
    try {
      const r = await api('POST', v.order_id ? `/orders/${v.order_id}/invoice/cancel` : `/invoices/${v.id}/cancel`, { number: inv.number })
      toast(inv.number ? `Invoice ${inv.number} cancelled` : 'Invoice cancelled')
      setAsk(false)
      onChange(r)
    } catch (x) { setError(x.message) }
    setBusy(false)
  }
  const warning = v.cancelled_at ? `This invoice was cancelled on ${day(v.cancelled_at)}.` : v.status === 'cancelled' ? 'The order was cancelled, but this invoice is still active.'
    : v.changed && 'The order was edited after this invoice was created. To update it, cancel this invoice and create a new one.'
  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div><h1>{inv.number ? `Invoice ${inv.number}` : 'Invoice'}</h1>{v.quotation && <p className="mt-1 text-sm text-muted">Made from <Link className="link" to={`/quotations/${v.quotation.id}`}>quotation {v.quotation.number}</Link></p>}</div>
        <div className="flex flex-wrap gap-2">
          {v.cancelled_at
            ? v.order_id && <Link className="btn" to={`/orders/${v.order_id}`}>Open order</Link>
            : (
              <>
                <button className="btn" onClick={() => setAsk(true)}>Cancel invoice</button>
                <button className="btn btn-main" onClick={() => window.print()}><Printer size={16} /> Print or save PDF</button>
              </>
            )}
        </div>
      </div>
      {warning && <div className="mb-4"><Alert>{warning}</Alert></div>}
      <div className="panel overflow-x-auto p-5 sm:p-8"><Paper inv={inv} paid={v.paid} /></div>
      {createPortal(<div className="slip text-[13px]">{v.cancelled_at && <p className="mb-3 text-xl font-semibold">CANCELLED</p>}<Paper inv={inv} paid={v.paid} /></div>, document.getElementById('print'))}
      {ask && (
        <Dialog title={inv.number ? `Cancel invoice ${inv.number}?` : 'Cancel invoice?'} onClose={close}>
          <p className="mb-4 text-muted">This can’t be undone. The cancelled invoice stays in the records, and its number can be used again. {v.order_id ? 'The order itself stays, and you can create a new invoice for it.' : 'Create a new invoice afterwards if needed.'}</p>
          {error && <div className="mb-4"><Alert>{error}</Alert></div>}
          <div className="grid grid-cols-2 gap-2"><button className="btn" onClick={close}>Keep invoice</button><button className="btn btn-bad" aria-busy={busy} onClick={cancel}>Cancel invoice</button></div>
        </Dialog>
      )}
    </>
  )
}

const paise = (n) => (n / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const Pair = ({ label, children }) => (children ? <p><b>{label}:</b> {children}</p> : null)

/** The invoice itself, the same on screen and on paper */
export const Paper = (props) => <WithFormat>{(format) => (format.layouts.invoice ? <WordPaper paper="invoice" layout={format.layouts.invoice} values={invoiceValues(props)} /> : <InvoiceSheet {...props} format={format} />)}</WithFormat>

/** Follows The_Palm_Story_Tax_Invoice.docx unless changed on the Format page */
export function InvoiceSheet({ inv, paid, format }) {
  const t = wording(format, 'invoice'), { show } = format.invoice
  const { seller, buyer, order: o, gst } = inv
  const a = amounts(inv)
  const bank = seller.bank || {}
  const site = seller.website
  const totals = [
    a.discount > 0 && [`Discount${o.promo ? ` (${o.promo})` : ''}`, -a.discount],
    a.shipping > 0 && ['Delivery', a.shipping],
    // with one product and nothing added or taken off, it would only repeat the line above
    (o.items.length > 1 || a.discount > 0 || a.shipping > 0) && ['Sub Total', a.subtotal],
    ...a.gst,
  ].filter(Boolean)
  return (
    <Sheet format={format} className="bill" title={t.title} showLogo={show.logo} alt={seller.name}>
      <div className="grid grid-cols-[1fr_1fr] gap-x-6">
        <div>
          <h3 className="q-heading">{t.from}</h3>
          <div className="px-2.5 py-1">
            <p className="text-[1.15em] font-bold">{seller.name}</p>
            {seller.company && <p>A Unit of {seller.company}</p>}
            <Pair label="GSTIN">{seller.gstin && <b>{seller.gstin}</b>}</Pair>
            <Pair label="FSSAI">{seller.fssai}</Pair>
            <Pair label="Email">{seller.email}</Pair>
          </div>
        </div>
        <div>
          <h3 className="q-heading">{t.details}</h3>
          <div className="px-2.5 py-1">
            <Pair label="Invoice No">{inv.number}</Pair>
            <Pair label="Invoice Date">{day(inv.invoice_date || inv.created_at || todayIndia())}</Pair>
            <Pair label="Order No">{show.order_number && o.number && `${o.number}, ${day(o.placed_at)}`}</Pair>
          </div>
        </div>
      </div>

      <h3 className="q-heading">{t.customer}</h3>
      <div className="b-box">
        <Pair label="Name">{buyer.name}</Pair>
        <Pair label="Company">{buyer.company}</Pair>
        {buyer.name && buyer.name !== o.customer && <Pair label="Deliver to">{o.customer}</Pair>}
        <Pair label="Address">{o.address.join(', ')}</Pair>
        <Pair label="Contact Number">{o.phone && `+91 ${o.phone}`}</Pair>
        <Pair label="Email">{o.email}</Pair>
        <Pair label="GSTIN">{buyer.gstin}</Pair>
      </div>

      <h3 className="q-heading">{t.products}</h3>
      <table className="q-table num">
        <colgroup><col style={{ width: '7%' }} /><col style={{ width: '38%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /><col style={{ width: '12%' }} /><col style={{ width: '15%' }} /></colgroup>
        <TableHead words={t} standard={format.standard.invoice.text} font={format.font} />
        <tbody>
          {o.items.map((i, n) => {
            const more = [i.packaging, gst?.[n].hsn && `HSN ${gst[n].hsn}`].filter(Boolean)
            return (
              <tr key={n}>
                <td className="text-center">{n + 1}</td>
                <td><b>{i.name}</b>{more.length > 0 && <span className="block text-[.88em] opacity-80">{more.join(', ')}</span>}</td>
                <td className="text-center">Rs.{paise(a.lines[n] / i.qty)}</td>
                <td className="text-center">{boxSize(i)}</td>
                <td className="text-center">{i.qty}</td>
                <td className="text-right">{paise(a.lines[n])}</td>
              </tr>
            )
          })}
          {totals.map(([l, v]) => <tr key={l}><td /><td colSpan={2} /><td colSpan={2} className="text-center">{l}</td><td className="text-right">{paise(v)}</td></tr>)}
          <tr className="font-bold"><td /><td colSpan={2} /><td colSpan={2} className="text-center">GRAND TOTAL</td><td className="text-right">₹{paise(o.total * 100)}</td></tr>
        </tbody>
      </table>

      {show.words && (
        <div className="break-inside-avoid">
          <h3 className="q-heading">{t.words}</h3>
          <div className="b-box"><p>Rupees {inWords(o.total)}</p></div>
        </div>
      )}

      {show.payment && (bank.number || paid > 0) && (
        <div className="break-inside-avoid">
          <h3 className="q-heading">{t.payment}</h3>
          <div className="b-box grid grid-cols-[3fr_2fr] gap-x-6">
            <Pair label="Account Name">{bank.name}</Pair>
            <Pair label="IFSC">{bank.ifsc}</Pair>
            <Pair label="A/C No">{bank.number}</Pair>
            <Pair label="Branch">{bank.branch}</Pair>
            {paid > 0 && <Pair label="Paid">{rupees(Math.round(paid * 100))}</Pair>}
            {paid > 0 && o.total > paid && <Pair label="Left to pay">{rupees(Math.round((o.total - paid) * 100))}</Pair>}
          </div>
        </div>
      )}
      {seller.note && <p className="mt-3 px-2.5 whitespace-pre-line">{seller.note}</p>}
      {show.signature && <Signature>{t.signature}</Signature>}
      {show.footer && <div className="b-foot break-inside-avoid">
        <span className="flex items-center gap-1.5">{seller.phone && <><Phone size={14} fill="currentColor" strokeWidth={0} />{seller.phone}</>}</span>
        <b>{t.thanks}</b>
        <span className="text-right">{site}</span>
      </div>}
    </Sheet>
  )
}
