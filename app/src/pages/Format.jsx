import { useContext, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useOutletContext } from 'react-router-dom'
import { ArrowLeft, Printer } from 'lucide-react'
import { api, todayIndia, useLoad } from '../api'
import { Alert, Choices, Empty, Field, LeaveGuard, Loaded, useToast } from '../ui'
import { FormatContext } from '../Sheet'
import { COLOURS } from '../paperFormat'
import { InvoiceSheet } from './Invoice'
import { QuoteSheet } from './Quotation'
import LayoutUpload from './LayoutUpload'
import { WordPaper, invoiceValues, quoteValues } from '../WordPaper'

const PAPERS = ['quotation', 'invoice']
const COLUMNS = [['col_no', 'Number'], ['col_name', 'Product'], ['col_rate', 'Rate'], ['col_size', 'Size'], ['col_qty', 'Boxes'], ['col_amount', 'Amount']]
const HEADINGS = {
  quotation: [['title', 'Title'], ['customer', 'Customer heading'], ['products', 'Products heading']],
  invoice: [['title', 'Title'], ['from', 'Your business heading'], ['details', 'Invoice details heading'], ['customer', 'Customer heading'], ['products', 'Products heading']],
}
// [part that can be hidden, its name, its wording]; what an invoice must have is not here
const PARTS = {
  quotation: [['terms', 'Terms and conditions', 'terms'], ['closing', 'Closing heading', 'closing'], ['contact', 'Contact number'], ['signature', 'Space for a signature', 'signature'], ['thanks', 'Thank-you line', 'thanks']],
  invoice: [['order_number', 'Order number'], ['words', 'Amount in words', 'words'], ['payment', 'Payment details', 'payment'], ['signature', 'Space for a signature', 'signature'], ['footer', 'Strip at the bottom', 'thanks']],
}
const PART_WORDING = { terms: 'Heading', closing: 'Heading', words: 'Heading', payment: 'Heading', signature: 'Text under the line', thanks: 'Thank-you text' }
const BROWN = { dark: '#4a2a0f', accent: '#ae8844' }

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const withLogo = (p) => ({ ...p, show: { ...p.show, logo: true } })
const Dot = ({ c }) => <span aria-hidden className="h-4 w-4 rounded-full" style={{ background: c }} />

/** Owner only: how quotations and invoices look */
export default function Format() {
  const user = useOutletContext()
  const format = useContext(FormatContext)
  const settings = useLoad('/invoice-settings')
  return (
    <>
      <Link to="/settings" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> Settings</Link>
      <h1 className="mb-6">Quotation and invoice format</h1>
      {user.role !== 'owner' ? <Empty title="Only the owner can change the format" />
        : <Loaded state={format}>{(f) => <Loaded state={settings}>{(s) => <Editor saved={f} seller={s} onSaved={format.setData} />}</Loaded>}</Loaded>}
    </>
  )
}

function Editor({ saved, seller, onSaved }) {
  const toast = useToast()
  const [f, setF] = useState(saved)
  const [paper, setPaper] = useState('quotation')
  const [custom, setCustom] = useState(() => !COLOURS.some(([, c]) => same(c, saved.colours)))
  const [err, setErr] = useState(null)
  const [logoError, setLogoError] = useState('')
  const [busy, setBusy] = useState(false)
  const [trials, setTrials] = useState({}) // samples uploaded but not in use yet, by paper
  const trial = trials[paper], layout = trial || f.layouts[paper]
  const leaving = useRef(false)
  const file = useRef()
  const dirty = !same(f, saved)
  const { text, show } = f[paper]
  const set = (patch) => setF((x) => ({ ...x, ...patch }))
  const setPart = (part, k, v) => setF((x) => ({ ...x, [paper]: { ...x[paper], [part]: { ...x[paper][part], [k]: v } } }))
  const words = (k, label) => <Field key={k} label={label} autoComplete="off" maxLength={k.startsWith('col_') ? 24 : 40} placeholder={f.standard[paper].text[k]} value={text[k]} onChange={(e) => setPart('text', k, e.target.value)} />
  const toggle = (k, label) => <label className="flex items-center gap-2.5"><input type="checkbox" className="h-5 w-5 shrink-0 accent-cocoa" checked={show[k]} onChange={(e) => setPart('show', k, e.target.checked)} /> {label}</label>

  const pickLogo = async (e) => {
    const picked = e.target.files[0]
    e.target.value = ''
    if (!picked) return
    try {
      const logo = await shrink(picked)
      setF((x) => ({ ...x, logo, quotation: withLogo(x.quotation), invoice: withLogo(x.invoice) }))
      setLogoError('')
    } catch { setLogoError('This picture can’t be used. Choose a PNG or JPG.') }
  }
  const pickColours = (v) => {
    setCustom(v === 'own')
    setErr(null)
    set({ colours: v === 'own' ? f.colours || BROWN : COLOURS[v][1] })
  }
  const colour = (k, label) => <Field label={label} type="color" className="[&_input]:p-1" value={f.colours[k]} onChange={(e) => set({ colours: { ...f.colours, [k]: e.target.value } })} error={err?.fields?.[k]} />
  const save = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const r = await api('PUT', '/paper-format', f)
      setF(r)
      onSaved(r)
      setErr(null)
      toast('Format saved')
    } catch (x) { setErr(x) }
    setBusy(false)
  }

  const s = f.standard
  const empty = (p) => Object.fromEntries(Object.keys(s[p].text).map((k) => [k, '']))
  const start = { ...s, ...Object.fromEntries(PAPERS.map((p) => [p, { text: empty(p), show: s[p].show }])), standard: s, layouts: f.layouts }
  const isStandard = !f.logo && !f.colours && f.logo_size === s.logo_size && f.font === s.font && PAPERS.every((p) => same(f[p].show, s[p].show) && Object.values(f[p].text).every((v) => !v.trim()))
  const reset = () => { setF(start); setCustom(false); setErr(null); setLogoError('') }

  const [q, inv] = [sampleQuote(), sampleInvoice(seller)]
  const sheet = layout ? <WordPaper paper={paper} layout={layout} values={paper === 'quotation' ? quoteValues(q) : invoiceValues({ inv, paid: 0 })} />
    : paper === 'quotation' ? <QuoteSheet q={q} format={f} /> : <InvoiceSheet inv={inv} paid={0} format={f} />
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[20rem_minmax(0,1fr)]">
      <LeaveGuard dirty={dirty || Object.values(trials).some(Boolean)} leaving={leaving} title="Leave without saving the format?" />
      <form className="panel grid min-w-0 gap-6 p-5" onSubmit={save} noValidate>
        <section className="grid gap-4">
          <Choices label="Change the" value={paper} onChange={setPaper} options={[['quotation', 'Quotation'], ['invoice', 'Invoice']]} />
          <LayoutUpload
            key={paper} paper={paper} layout={f.layouts[paper]} trial={trial} setTrial={(t) => setTrials((x) => ({ ...x, [paper]: t }))}
            onSaved={(r) => { onSaved(r); set({ layouts: r.layouts }) }}
          />
        </section>

        {!layout && <><section className="grid gap-4 border-t border-line pt-5">
          <h2>Look of both papers</h2>
          <div>
            <p className="label">Logo</p>
            <div className="flex flex-wrap items-center gap-3">
              <img src={f.logo || '/quotation-logo.jpg'} alt="Logo now" className="h-16 w-16 rounded-lg border border-line bg-white object-contain p-1" />
              <button type="button" className="btn" onClick={() => file.current.click()}>Change logo</button>
              {f.logo && <button type="button" className="link text-sm" onClick={() => set({ logo: '' })}>Use the standard logo</button>}
              <input ref={file} type="file" accept="image/png,image/jpeg" className="hidden" aria-label="Logo picture" onChange={pickLogo} />
            </div>
            {logoError && <p role="alert" className="mt-2 text-sm text-bad">{logoError}</p>}
          </div>
          <Choices label="Logo size" value={f.logo_size} onChange={(logo_size) => set({ logo_size })} options={[['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']]} />
          <Choices
            label="Colours" value={custom ? 'own' : COLOURS.findIndex(([, c]) => same(c, f.colours))} onChange={pickColours}
            options={[...COLOURS.map(([name, c], n) => [n, <span key={name} className="flex items-center gap-2"><Dot c={(c || BROWN).dark} />{name}</span>]), ['own', 'My own']]}
          />
          {custom && <div className="grid grid-cols-2 gap-3">{colour('dark', 'Main colour')}{colour('accent', 'Line colour')}</div>}
          <Choices label="Lettering" value={f.font} onChange={(font) => set({ font })} options={[['standard', 'Standard'], ['classic', 'Classic'], ['modern', 'Modern']]} />
        </section>

        <section className="grid gap-4 border-t border-line pt-5">
          <h2>Wording and parts of the {paper}</h2>
          <p className="text-sm text-muted">Leave a box empty to use the standard wording.</p>
          {HEADINGS[paper].map(([k, label]) => words(k, label))}
          <fieldset className="grid gap-3">
            <legend className="label">Parts to show</legend>
            {toggle('logo', 'Logo')}
            {PARTS[paper].map(([k, label, word]) => <div key={k} className="grid gap-2">{toggle(k, label)}{word && show[k] && <div className="pl-7.5">{words(word, PART_WORDING[word])}</div>}</div>)}
          </fieldset>
          <details>
            <summary className="font-semibold">Column names in the table</summary>
            <div className="mt-3 grid grid-cols-2 gap-3">{COLUMNS.map(([k, label]) => words(k, label))}</div>
          </details>
        </section></>}

        {(!layout || dirty) && <div className="sticky bottom-14 -mx-5 -mb-5 grid gap-2 rounded-b-[10px] border-t border-line bg-white px-5 py-4 lg:bottom-0">
          {err && <Alert>{err.message}</Alert>}
          <div className="flex gap-2">
            <button className="btn btn-main flex-1 disabled:opacity-50" aria-busy={busy} disabled={!dirty}>Save format</button>
            {!isStandard && <button type="button" className="btn" onClick={reset}>Standard format</button>}
          </div>
        </div>}
      </form>

      <section className="min-w-0 xl:sticky xl:top-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-60"><h2>Preview of the {paper}</h2><p className="text-sm text-muted">With a made-up customer. Saving also changes the look of older quotations and invoices.</p></div>
          <button type="button" className="btn" onClick={() => window.print()}><Printer size={16} /> Print a sample</button>
        </div>
        <div className={`panel overflow-x-auto ${layout ? '' : 'p-5'}`}>{sheet}</div>
        {createPortal(<div className="slip text-[13px]"><p className="mb-2 font-semibold">SAMPLE</p>{sheet}</div>, document.getElementById('print'))}
      </section>
    </div>
  )
}

/** Makes a picture small enough to save: at most 600 px, on white */
async function shrink(picked) {
  const image = await createImageBitmap(picked)
  for (const max of [600, 400, 250]) {
    const k = Math.min(1, max / Math.max(image.width, image.height))
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(image.width * k)), height: Math.max(1, Math.round(image.height * k)) })
    const pen = canvas.getContext('2d')
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, canvas.width, canvas.height)
    pen.drawImage(image, 0, 0, canvas.width, canvas.height)
    const url = canvas.toDataURL('image/jpeg', 0.92)
    if (url.length < 140_000) return url
  }
  throw new Error('too large')
}

const customer = { to: 'Sample Customer', company: 'Sample Company', address: '1 Sample Street, Coimbatore, Tamil Nadu', phone: '9876543210' }
const items = [['Karupatti Laddu', '500 g', 970, 10], ['Palm Jaggery Plum Cake - Eggless', '250 g', 399, 20]]
  .map(([name, size, unit_price, qty]) => ({ name, unit: size, variant: size, packaging: '', unit_price, qty, amount: unit_price * qty }))
const sampleQuote = () => ({
  ...customer, date: todayIndia(), items, subtotal: 17680, gst_rate: 5, gst: 88400, total: 1856400, contact: '+91 90039 81546',
  terms: ['Please verify all product prices, quantities and packaging details before confirming the order.', '70% advance payment is required to confirm the order.', 'Delivery charges will be extra.'],
})
const sampleInvoice = (seller) => ({
  number: 'SAMPLE', seller, buyer: { name: customer.to, company: customer.company, gstin: '' },
  order: { number: 'TPS-1000', placed_at: new Date().toISOString(), customer: customer.to, phone: customer.phone, email: '', address: [customer.address], items, subtotal: 17680, discount: 0, promo: '', shipping: 0, total: 18564 },
  gst: items.map(() => ({ rate: 5, hsn: '' })), tax: { sameState: true, onTop: true, rates: [{ rate: 5, taxable: 1768000, cgst: 44200, sgst: 44200, igst: 0 }] },
})
