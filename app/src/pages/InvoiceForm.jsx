import { useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { api, digits, money, rupees, todayIndia, useLoad } from '../api'
import { Alert, Choices, Field, LeaveGuard, Loaded, useToast } from '../ui'
import { Paper } from './Invoice'
import { KnownCustomers } from './OrderForm'

/** Type up an invoice by hand, without an order, or make one from a quotation (?quotation=id) */
export default function InvoiceForm() {
  const catalog = useLoad('/catalog')
  const settings = useLoad('/invoice-settings')
  const [params] = useSearchParams()
  const from = params.get('quotation')
  const quote = useLoad(from ? `/quotations/${encodeURIComponent(from)}` : '/session')
  const q = from ? quote.data : null
  return (
    <>
      <Link to={from ? `/quotations/${from}` : '/invoices'} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> {from ? q?.number || 'Quotation' : 'Invoices'}</Link>
      <Loaded state={catalog}>{(c) => <Loaded state={settings}>{(s) => <Loaded state={quote}>{() => (q?.invoice ? <Already q={q} /> : <Form catalog={c} settings={s} quote={q} option={Number(params.get('option')) || 1} />)}</Loaded>}</Loaded>}</Loaded>
    </>
  )
}

function Already({ q }) {
  return (
    <>
      <h1 className="mb-6">New invoice</h1>
      <Alert action={<Link className="btn" to={`/invoices/${q.invoice.id}`}>View invoice</Link>}>Quotation {q.number} already has {q.invoice.number ? `invoice ${q.invoice.number}` : 'an invoice without a number'}. To make a new one, cancel that invoice first.</Alert>
    </>
  )
}

let rowId = 0
const num = (v) => Number(v) || 0

function Form({ catalog, settings, quote, option }) {
  const nav = useNavigate()
  const toast = useToast()
  const taxed = !!settings.gstin
  const blankItem = () => ({ key: ++rowId, name: '', unit_price: '', qty: '1', size: '' })
  const [f, setF] = useState(() => ({ number: settings.next_number, omit_number: false, invoice_date: todayIndia(), name: '', company: '', phone: '', email: '', gstin: '', address: '', state: settings.state, items: [blankItem()], discount: '', shipping: '', gst_rate: '', gst_on_top: true, ...(quote && {
    name: quote.to, company: quote.company, phone: quote.phone, address: quote.address, gst_rate: quote.gst_rate ? String(quote.gst_rate) : '',
    state: settings.states.find((s) => quote.address.toLowerCase().includes(s.toLowerCase())) || settings.state,
    items: quote.items.filter((i) => !quote.compare || i.option === option).map((i) => ({ ...blankItem(), name: i.name, size: i.unit, qty: String(i.qty), unit_price: String(i.unit_price) })),
  }) }))
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [preview, setPreview] = useState(null)
  const clientKey = useRef(crypto.randomUUID())
  const leaving = useRef(false)
  const formRef = useRef()

  const change = (patch) => { setDirty(true); setF((x) => ({ ...x, ...patch })) }
  const bind = (k, clean = (v) => v) => ({ value: f[k], onChange: (e) => change({ [k]: clean(e.target.value) }), error: err?.fields?.[k] })
  const setItem = (key, patch) => change({ items: f.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) })

  const addProduct = (value) => {
    const [slug, variantId] = value.split('|')
    const p = catalog.products.find((x) => x.slug === slug)
    const v = p.variants.find((x) => x.id === variantId)
    const item = { key: ++rowId, name: p.name, size: v.label, unit_price: String(v.price), qty: '1' }
    // the empty row the form starts with makes way for the first product
    change({ items: [...f.items.filter((i) => i.name.trim() || i.unit_price), item] })
  }
  const subtotal = f.items.reduce((s, i) => s + num(i.unit_price) * num(i.qty), 0)
  const base = subtotal - num(f.discount) + num(f.shipping)
  const rate = taxed ? num(f.gst_rate) : 0
  const gst = Math.round((base * 100 * rate) / (f.gst_on_top ? 100 : 100 + rate)) // in paise
  const beforeRoundOff = f.gst_on_top ? (base * 100 + gst) / 100 : base
  const roundOff = Math.round(beforeRoundOff) - beforeRoundOff
  const total = Math.round(beforeRoundOff)

  const send = async (path, done) => {
    if (busy) return
    setBusy(true)
    try {
      done(await api('POST', path, {
        ...f, quotation_id: quote?.id, number: f.omit_number ? null : f.number === settings.next_number ? '' : f.number, clientKey: clientKey.current, discount: num(f.discount), shipping: num(f.shipping),
        items: f.items.map((i) => ({ name: i.name, size: i.size, unit_price: i.unit_price === '' ? null : num(i.unit_price), qty: num(i.qty) })),
      }))
      setErr(null)
    } catch (x) {
      setErr(x)
      if (x.fields && Object.keys(x.fields).length) setPreview(null)
      setTimeout(() => (formRef.current?.querySelector('[aria-invalid="true"]') || formRef.current?.querySelector('[role="alert"]'))?.scrollIntoView({ block: 'center' }), 0)
    }
    setBusy(false)
  }
  const check = (e) => { e.preventDefault(); send('/invoices/preview', (v) => { setPreview(v); window.scrollTo(0, 0) }) }
  const create = () => send('/invoices', (v) => {
    leaving.current = true
    toast(v.invoice.number ? `Invoice ${v.invoice.number} created` : 'Invoice created without a number')
    nav(`/invoices/${v.id}`, { replace: true })
  })

  if (preview) {
    return (
      <>
        <LeaveGuard dirty={dirty} leaving={leaving} title="Leave without creating this invoice?" />
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div><h1>Check the invoice</h1><p className="mt-1 text-sm text-muted">It can’t be edited once created, only cancelled.</p></div>
          <div className="flex flex-wrap gap-2">
            <button className="btn" onClick={() => setPreview(null)}>Back to edit</button>
            <button className="btn btn-main" aria-busy={busy} onClick={create}>Create invoice</button>
          </div>
        </div>
        {err && <div className="mb-4"><Alert>{err.message}</Alert></div>}
        <div className="panel overflow-x-auto p-5 sm:p-8"><Paper inv={preview.invoice} paid={preview.paid} /></div>
      </>
    )
  }
  return (
    <>
      <LeaveGuard dirty={dirty} leaving={leaving} title="Leave without creating this invoice?" />
      <h1 className={quote ? '' : 'mb-6'}>New invoice</h1>
      {quote && <p className="mt-1 mb-6 text-sm text-muted">Filled in from quotation {quote.number}{quote.compare ? `, option ${option}` : ''}. Check the state and change anything you need; the quotation stays as it is.</p>}
      <form ref={formRef} onSubmit={check} noValidate className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid min-w-0 gap-6">
          <section className="panel grid gap-4 p-5 sm:grid-cols-2">
            <div className="grid grid-cols-2 gap-4 sm:col-span-2">
              <Field label="Invoice number" autoComplete="off" maxLength={16} hint="Change it to use your own. The next one carries on from here." disabled={f.omit_number} {...bind('number', (v) => v.toUpperCase())} />
              <Field label="Invoice date" type="date" {...bind('invoice_date')} />
            </div>
            <label className="flex items-center gap-2 text-sm text-muted sm:col-span-2"><input type="checkbox" checked={f.omit_number} onChange={(e) => change({ omit_number: e.target.checked })} /> Create without an invoice number</label>
            <h2 className="sm:col-span-2">Bill to</h2>
            <Field label="Name" autoComplete="off" {...bind('name')} />
            <Field label="Company (optional)" autoComplete="off" {...bind('company')} />
            <Field label="Mobile number (optional)" type="tel" autoComplete="off" {...bind('phone')} />
            <KnownCustomers phone={f.phone} name={f.name} onPick={(c) => change({
              name: c.name, phone: c.phone, email: c.email, address: [c.address, c.apartment, [c.city, c.pin].filter(Boolean).join(' ')].filter(Boolean).join('\n'),
              state: settings.states.find((s) => s.toLowerCase() === c.state.trim().toLowerCase()) || f.state,
            })} />
            <Field label="Email (optional)" type="email" autoComplete="off" {...bind('email')} />
            <Field label="Customer’s GSTIN (optional)" autoComplete="off" {...bind('gstin')} />
            <Field as="textarea" rows={3} label="Address (optional)" {...bind('address')} />
            <Field as="select" label="State" hint={taxed ? 'Another state prints IGST instead of GST' : undefined} {...bind('state')}>{settings.states.map((s) => <option key={s}>{s}</option>)}</Field>
          </section>

          <section className="panel p-5">
            <h2 className="mb-2">Items</h2>
            <ul className="mb-4 divide-y divide-line border-b border-line">
              {f.items.map((i, n) => (
                <Item key={i.key} i={i} errors={Object.fromEntries(['name', 'unit_price', 'qty'].map((k) => [k, err?.fields?.[`${k}:${n}`]]))}
                  onChange={(p) => setItem(i.key, p)} onRemove={() => change({ items: f.items.filter((x) => x.key !== i.key) })} />
              ))}
            </ul>
            <div className="flex flex-wrap items-end gap-3">
              <Field as="select" label="Add a product" className="min-w-0 flex-1 basis-56" value="" onChange={(e) => addProduct(e.target.value)} error={err?.fields?.items}>
                <option value="" disabled>Choose a product</option>
                {catalog.categories.filter((c) => catalog.products.some((p) => p.category === c.slug && !p.hidden)).map((c) => (
                  <optgroup key={c.slug} label={c.name}>
                    {catalog.products.filter((p) => p.category === c.slug && !p.hidden).flatMap((p) => p.variants.map((v) => <option key={`${p.slug}|${v.id}`} value={`${p.slug}|${v.id}`}>{p.name}, {v.label} – {money(v.price)}</option>))}
                  </optgroup>
                ))}
              </Field>
              <button type="button" className="btn" onClick={() => change({ items: [...f.items, blankItem()] })}><Plus size={16} /> Add a line</button>
            </div>
          </section>
        </div>

        <section className="panel grid gap-4 p-5 lg:sticky lg:top-6">
          <h2>Amount</h2>
          <div className="num flex justify-between"><span>Items</span><span>{money(subtotal)}</span></div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Discount ₹" inputMode="numeric" placeholder="0" {...bind('discount', digits)} />
            <Field label="Delivery ₹" inputMode="numeric" placeholder="0" {...bind('shipping', digits)} />
          </div>
          {taxed ? (
            <>
              <div className="flex items-end justify-between gap-3">
                <Field label="GST % (optional)" inputMode="decimal" className="w-32" {...bind('gst_rate', (v) => v.replace(/[^\d.]/g, ''))} />
                <span className="num pb-2.5">{rupees(gst)}</span>
              </div>
              {rate > 0 ? <><Choices label="Is GST in your prices?" value={f.gst_on_top} onChange={(gst_on_top) => change({ gst_on_top })} options={[[true, 'No, add it'], [false, 'Yes, included']]} />
              <p className="text-sm text-muted">Website prices already include GST.</p></> : <p className="text-sm text-muted">Leave empty for an invoice without GST.</p>}
            </>
          ) : <p className="text-sm text-muted">To add GST, the owner needs to enter your GSTIN under Settings.</p>}
          <div className="num flex justify-between"><span>Round off</span><span>{roundOff < 0 ? `−${rupees(Math.abs(Math.round(roundOff * 100)))}` : rupees(Math.round(roundOff * 100))}</span></div>
          <div className="num flex items-baseline justify-between border-t border-line pt-4"><span className="font-semibold">Total</span><span className="text-2xl font-semibold">{rupees(Math.round(total * 100))}</span></div>
          {err && <Alert>{err.message}</Alert>}
          <button className="btn btn-main" aria-busy={busy}>Check invoice</button>
          <p className="text-sm text-muted">Counted in the monthly comparison and best sellers, but not listed under Orders. Don’t also enter it as an order, or it counts twice.</p>
        </section>
      </form>
    </>
  )
}

function Item({ i, errors, onChange, onRemove }) {
  const bind = (k, clean = (v) => v) => ({ value: i[k], onChange: (e) => onChange({ [k]: clean(e.target.value) }), error: errors[k] })
  return (
    <li className="py-4">
      <div className="flex items-start gap-2">
        <Field label="Item" className="min-w-0 flex-1" autoComplete="off" maxLength={160} {...bind('name')} />
        <button type="button" onClick={onRemove} aria-label={`Remove ${i.name || 'item'}`} className="mt-6 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-soft hover:text-bad"><Trash2 size={17} /></button>
      </div>
      <div className="mt-2 grid grid-cols-3 items-start gap-3 sm:grid-cols-4">
        <Field label="Rate per box ₹" inputMode="numeric" {...bind('unit_price', digits)} />
        <Field label="Size of a box" placeholder="250 g" autoComplete="off" maxLength={30} {...bind('size')} />
        <Field label="Boxes" inputMode="numeric" {...bind('qty', digits)} />
        <p className="num col-span-3 pt-2 text-right font-semibold sm:col-span-1 sm:pt-8">{money(num(i.unit_price) * num(i.qty))}</p>
      </div>
    </li>
  )
}
