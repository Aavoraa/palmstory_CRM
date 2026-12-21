import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FileText, Pencil, Printer } from 'lucide-react'
import { api, day, dayTime, rupees, useLoad, usePrintTitle } from '../api'
import { Alert, Dialog, Loaded, useToast } from '../ui'
import { Sheet, Signature, TableHead, WithFormat } from '../Sheet'
import { wording } from '../paperFormat'
import { WordPaper, quoteValues } from '../WordPaper'

export default function Quotation() {
  const { id } = useParams()
  const state = useLoad(`/quotations/${id}`)
  return (
    <>
      <Link to="/quotations" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> Quotations</Link>
      <Loaded state={state}>{(q) => <Body q={q} />}</Loaded>
    </>
  )
}

function Body({ q }) {
  const nav = useNavigate()
  const toast = useToast()
  const [ask, setAsk] = useState(false)
  const [pick, setPick] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  usePrintTitle(`Quotation ${q.number} ${q.company || q.to}`)
  const remove = async () => {
    if (busy) return
    setBusy(true)
    try {
      await api('DELETE', `/quotations/${q.id}`)
      toast(`Quotation ${q.number} deleted`)
      nav('/quotations', { replace: true })
    } catch (x) { setError(x.message); setBusy(false) }
  }
  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div><h1>Quotation {q.number}</h1><p className="mt-1 text-sm text-muted">{q.version > 1 ? 'Changed' : 'Made'} {dayTime(q.updated_at)}{q.user && `, made by ${q.user}`}</p></div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => setAsk(true)}>Delete</button>
          <Link className="btn" to={`/quotations/${q.id}/edit`}><Pencil size={16} /> Edit</Link>
          {q.invoice ? <Link className="btn" to={`/invoices/${q.invoice.id}`}><FileText size={16} /> View invoice</Link> : q.compare ? <button className="btn" onClick={() => setPick(true)}><FileText size={16} /> Create invoice</button> : <Link className="btn" to={`/invoices/new?quotation=${q.id}`}><FileText size={16} /> Create invoice</Link>}
          <button className="btn btn-main" onClick={() => window.print()}><Printer size={16} /> Print or save PDF</button>
        </div>
      </div>
      <div className="panel overflow-x-auto p-5 sm:p-8"><QuotePaper q={q} /></div>
      {createPortal(<div className="slip"><QuotePaper q={q} /></div>, document.getElementById('print'))}
      {pick && (
        <Dialog title="Which option did the customer choose?" onClose={() => setPick(false)}>
          <p className="mb-4 text-muted">The invoice is made with the products of that option.</p>
          <div className="grid gap-2">{q.options.map((o, n) => <Link key={n} className="btn justify-between" to={`/invoices/new?quotation=${q.id}&option=${n + 1}`}><span>Option {n + 1}: {q.items.filter((i) => i.option === n + 1).map((i) => i.name).join(', ')}</span><b className="num">{rupees(o.total)}</b></Link>)}</div>
        </Dialog>
      )}
      {ask && (
        <Dialog title={`Delete quotation ${q.number}?`} onClose={() => { setAsk(false); setError('') }}>
          <p className="mb-4 text-muted">This can’t be undone.</p>
          {error && <div className="mb-4"><Alert>{error}</Alert></div>}
          <div className="grid grid-cols-2 gap-2"><button className="btn" onClick={() => setAsk(false)}>Keep it</button><button className="btn btn-bad" aria-busy={busy} onClick={remove}>Delete</button></div>
        </Dialog>
      )}
    </>
  )
}

const Heading = ({ children }) => <h3 className="q-heading">{children}</h3>

// an own Word layout has one products table, so options to compare always use the standard paper
const QuotePaper = ({ q }) => <WithFormat>{(format) => (format.layouts.quotation && !q.compare ? <WordPaper paper="quotation" layout={format.layouts.quotation} values={quoteValues(q)} /> : <QuoteSheet q={q} format={format} />)}</WithFormat>

/** Follows The Palm Story's own quotation form (The_Palm_Story_Quotation.docx) unless changed on the Format page */
export function QuoteSheet({ q, format }) {
  const t = wording(format, 'quotation'), { show } = format.quotation
  const customer = [['To', q.to], ['Company', q.company], ['Address', q.address], ['Contact Number', q.phone && `+91 ${q.phone}`]]
  const groups = q.compare ? q.options.map((o, n) => ({ ...o, items: q.items.filter((i) => i.option === n + 1) })) : [{ ...q }]
  return (
    <Sheet format={format} title={t.title} showLogo={show.logo} alt="The Palm Story">
      <Heading>{t.customer}</Heading>
      <div className="flex justify-between gap-8 px-2.5 py-2">
        <dl className="grid grid-cols-[auto_auto_1fr] gap-x-2 gap-y-1.5">
          {customer.map(([l, v]) => <div key={l} className="contents"><dt className="font-bold">{l}</dt><span className="font-bold">:</span><dd className="whitespace-pre-line">{v}</dd></div>)}
        </dl>
        <p className="shrink-0"><b>Date:</b> {day(q.date)}</p>
      </div>

      <Heading>{t.products}</Heading>
      <table className="q-table num">
        <colgroup><col style={{ width: '7%' }} /><col style={{ width: '35%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /><col style={{ width: '14%' }} /><col style={{ width: '16%' }} /></colgroup>
        {groups.map((g, gn) => {
          const totals = [g.items.length > 1 && ['Subtotal', g.subtotal * 100], q.gst_rate > 0 && [`GST (${q.gst_rate}%)`, g.gst], ['Round off', g.round_off], ['GRAND TOTAL', g.total]].filter(Boolean)
          return [
            <TableHead key={`h${gn}`} words={t} standard={format.standard.quotation.text} font={format.font} />,
            <tbody key={`b${gn}`} className={q.compare ? 'break-inside-avoid' : ''}>
              {g.items.map((i, n) => (
                <tr key={n}><td className="text-center font-bold">{n + 1}</td><td className="font-bold">{i.name}</td><td className="text-center">Rs.{i.unit_price.toLocaleString('en-IN')}</td><td className="text-center">{i.unit}</td><td className="text-center">{i.qty.toLocaleString('en-IN', { maximumFractionDigits: 3 })}</td><td className="text-right">{i.amount.toLocaleString('en-IN')}</td></tr>
              ))}
              {totals.map(([l, v]) => <tr key={l} className="font-bold"><td /><td colSpan={2} /><td colSpan={2} className="text-center text-black">{l}</td><td className="text-right">{rupees(v)}</td></tr>)}
            </tbody>,
          ]
        })}
      </table>

      {show.terms && q.terms.length > 0 && (
        <div className="break-inside-avoid">
          <Heading>{t.terms}</Heading>
          <ol className="q-terms">{q.terms.map((t, n) => <li key={n}>{t}</li>)}</ol>
        </div>
      )}
      <div className="break-inside-avoid">
        {show.closing && <h3 className="q-heading tracking-[.3em]!">{t.closing}</h3>}
        {show.contact && q.contact && <p className="px-2.5 py-3 font-bold">Contact Number : {q.contact}</p>}
        {show.signature && <Signature>{t.signature}</Signature>}
        {show.thanks && <p className="q-thanks">{t.thanks}</p>}
      </div>
    </Sheet>
  )
}
