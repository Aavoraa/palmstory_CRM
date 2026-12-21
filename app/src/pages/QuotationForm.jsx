import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { api, digits, money, rupees, todayIndia, useLoad } from '../api'
import { Alert, Field, LeaveGuard, Loaded, useToast } from '../ui'
import { KnownCustomers } from './OrderForm'

/** Make a quotation, or edit one */
export default function QuotationForm() {
  const { id } = useParams()
  const catalog = useLoad('/catalog')
  const quote = useLoad(id ? `/quotations/${id}` : '/quotations/defaults')
  return (
    <>
      <Link to={id ? `/quotations/${id}` : '/quotations'} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> {id ? quote.data?.number || 'Quotation' : 'Quotations'}</Link>
      <h1 className="mb-6">{id ? `Edit quotation ${quote.data?.number || ''}` : 'New quotation'}</h1>
      <Loaded state={catalog}>{(c) => <Loaded state={quote}>{(q) => <Form catalog={c} q={q} />}</Loaded>}</Loaded>
    </>
  )
}

let rowId = 0
const num = (v) => Number(v) || 0
const decimal = (v) => v.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 9)
const blankItem = (option = 1) => ({ key: ++rowId, name: '', qty: '1', unit: '', unit_price: '', option })
const termRow = (text) => ({ key: ++rowId, text })
const SIZES = ['100 g', '250 g', '500 g', '1 kg']

function Form({ catalog, q }) {
  const nav = useNavigate()
  const toast = useToast()
  const [f, setF] = useState(() => ({
    to: '', company: '', address: '', phone: '', date: todayIndia(), ...q, terms: q.terms.map(termRow), gst_rate: q.gst_rate ? String(q.gst_rate) : '',
    compare: !!q.compare, items: q.items ? q.items.map((i) => ({ ...i, key: ++rowId, option: i.option || 1, qty: String(i.qty), unit_price: String(i.unit_price) })) : [blankItem()],
  }))
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const clientKey = useRef(crypto.randomUUID())
  const leaving = useRef(false)
  const formRef = useRef()

  const change = (patch) => { setDirty(true); setF((x) => ({ ...x, ...patch })) }
  const bind = (k, clean = (v) => v) => ({ value: f[k], onChange: (e) => change({ [k]: clean(e.target.value) }), error: err?.fields?.[k] })

  const addProduct = (value, option = 1) => {
    const [slug, variantId] = value.split('|')
    const p = catalog.products.find((x) => x.slug === slug)
    const v = p.variants.find((x) => x.id === variantId)
    const item = { key: ++rowId, name: p.name, unit: v.label, unit_price: String(v.price), qty: '1', option }
    // an empty row of that option makes way for the product chosen
    const empty = f.items.find((i) => i.option === option && !i.name.trim() && !i.unit_price)
    change({ items: empty ? f.items.map((i) => (i === empty ? item : i)) : [...f.items, item] })
  }
  const amount = (i) => Math.round(num(i.qty) * num(i.unit_price))
  const options = f.compare ? [...new Set(f.items.map((i) => i.option))].sort((a, b) => a - b) : [1]
  const sums = options.map((o) => {
    const subtotal = f.items.filter((i) => !f.compare || i.option === o).reduce((t, i) => t + amount(i), 0)
    const gst = Math.round(subtotal * num(f.gst_rate))
    const beforeRoundOff = subtotal * 100 + gst
    const total = Math.round(beforeRoundOff / 100) * 100
    return { o, subtotal, gst, round_off: total - beforeRoundOff, total }
  })
  const { subtotal, gst, round_off } = sums[0]
  const setCompare = (on) => change({ compare: on, items: on ? f.items : f.items.map((i) => ({ ...i, option: 1 })) })
  const addOption = () => change({ items: [...f.items, blankItem(Math.max(0, ...options) + 1)] })
  const removeOption = (o) => change({ items: f.items.filter((i) => i.option !== o) })

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const body = { ...f, terms: f.terms.map((t) => t.text), clientKey: clientKey.current, items: f.items.map((i) => ({ name: i.name, unit: i.unit, qty: num(i.qty), unit_price: i.unit_price === '' ? null : num(i.unit_price), option: i.option })) }
    try {
      const saved = await api(q.id ? 'PUT' : 'POST', q.id ? `/quotations/${q.id}` : '/quotations', body)
      leaving.current = true
      toast(q.id ? 'Quotation saved' : `Quotation ${saved.number} created`)
      nav(`/quotations/${saved.id}`, { replace: true })
    } catch (x) {
      setErr(x)
      setBusy(false)
      setTimeout(() => (formRef.current?.querySelector('[aria-invalid="true"]') || formRef.current?.querySelector('[role="alert"]'))?.scrollIntoView({ block: 'center' }), 0)
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <LeaveGuard dirty={dirty} leaving={leaving} title="Leave without saving this quotation?" />
      <datalist id="quote-sizes">{SIZES.map((u) => <option key={u} value={u} />)}</datalist>
      <div className="grid min-w-0 gap-6">
        <section className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h2 className="sm:col-span-2">Customer details</h2>
          <Field label="To" autoComplete="off" {...bind('to')} />
          <Field label="Date" type="date" {...bind('date')} />
          <Field label="Company (optional)" autoComplete="off" {...bind('company')} />
          <Field label="Contact number (optional)" type="tel" autoComplete="off" {...bind('phone')} />
          <KnownCustomers phone={f.phone} name={f.to} onPick={(c) => change({ to: c.name, phone: c.phone, address: [c.address, c.apartment, c.city, [c.state, c.pin].filter(Boolean).join(' ')].filter(Boolean).join('\n') || f.address })} />
          <Field as="textarea" rows={3} label="Address (optional)" className="sm:col-span-2" {...bind('address')} />
        </section>

        <section className="panel p-5">
          <h2 className="mb-2">Product details</h2>
          <label className="mb-2 flex items-start gap-3 py-2">
            <input type="checkbox" className="mt-1 h-5 w-5 accent-espresso" checked={f.compare} onChange={(e) => setCompare(e.target.checked)} />
            <span><b className="block font-semibold">Options to compare</b><span className="text-sm text-muted">Each option gets its own table and grand total, so the customer can choose one. For example, the same cake with egg and eggless.</span></span>
          </label>
          {options.map((o, on) => (
            <div key={o} className={f.compare ? 'mt-4 rounded-xl border border-line p-4' : ''}>
              {f.compare && (
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold">Option {on + 1}</h3>
                  {options.length > 1 && <button type="button" className="link text-sm" onClick={() => removeOption(o)}>Remove option {on + 1}</button>}
                </div>
              )}
              <ul className="mb-4 divide-y divide-line border-b border-line">
                {f.items.map((i, n) => (!f.compare || i.option === o) && (
                  <Item key={i.key} i={i} amount={amount(i)} errors={Object.fromEntries(['name', 'qty', 'unit_price'].map((k) => [k, err?.fields?.[`${k}:${n}`]]))}
                    onChange={(p) => change({ items: f.items.map((x) => (x.key === i.key ? { ...x, ...p } : x)) })} onRemove={() => change({ items: f.items.filter((x) => x.key !== i.key) })} />
                ))}
              </ul>
              <div className="flex flex-wrap items-end gap-3">
                <Field as="select" label={f.compare ? `Add a product to option ${on + 1}` : 'Add a product'} className="min-w-0 flex-1 basis-56" value="" onChange={(e) => addProduct(e.target.value, o)} error={on === 0 ? err?.fields?.items : undefined}>
                  <option value="" disabled>Choose a product</option>
                  {catalog.categories.filter((c) => catalog.products.some((p) => p.category === c.slug && !p.hidden)).map((c) => (
                    <optgroup key={c.slug} label={c.name}>
                      {catalog.products.filter((p) => p.category === c.slug && !p.hidden).flatMap((p) => p.variants.map((v) => <option key={`${p.slug}|${v.id}`} value={`${p.slug}|${v.id}`}>{p.name}, {v.label} – {money(v.price)}</option>))}
                    </optgroup>
                  ))}
                </Field>
                <button type="button" className="btn" onClick={() => change({ items: [...f.items, blankItem(o)] })}><Plus size={16} /> Add a line</button>
              </div>
            </div>
          ))}
          {f.compare && <button type="button" className="btn mt-4" onClick={addOption}><Plus size={16} /> Add another option</button>}
        </section>

        <section className="panel grid gap-4 p-5">
          <h2>Terms and contact</h2>
          <Terms terms={f.terms} standard={q.standard_terms} onChange={(terms) => change({ terms })} />
          <Field label="Your contact number" autoComplete="off" {...bind('contact')} />
        </section>
      </div>

      <section className="panel grid gap-4 p-5 lg:sticky lg:top-6">
        <h2>Amount</h2>
        {!f.compare && <div className="num flex justify-between"><span>Subtotal</span><span>{money(subtotal)}</span></div>}
        <div className="flex items-end justify-between gap-3">
          <Field label="GST % (optional)" inputMode="decimal" className="w-32" value={f.gst_rate} onChange={(e) => change({ gst_rate: decimal(e.target.value) })} error={err?.fields?.gst_rate} />
          {!f.compare && <span className="num pb-2.5">{rupees(gst)}</span>}
        </div>
        <p className="text-sm text-muted">{num(f.gst_rate) > 0 ? 'GST is added on top. Website prices already include tax, so lower them if needed.' : 'Leave empty for a quotation without GST.'}</p>
        {f.compare
          ? <div className="grid gap-2 border-t border-line pt-4">{sums.map((s, n) => (
              <div key={s.o} className="grid gap-2">
                <div className="num flex justify-between"><span>Option {n + 1} round off</span><span>{s.round_off < 0 ? `−${rupees(Math.abs(s.round_off))}` : rupees(s.round_off)}</span></div>
                <div className="num flex items-baseline justify-between"><span className="font-semibold">Option {n + 1} grand total</span><span className="text-lg font-semibold">{rupees(s.total)}</span></div>
              </div>
            ))}</div>
          : <>
              <div className="num flex justify-between"><span>Round off</span><span>{round_off < 0 ? `−${rupees(Math.abs(round_off))}` : rupees(round_off)}</span></div>
              <div className="num flex items-baseline justify-between border-t border-line pt-4"><span className="font-semibold">Grand total</span><span className="text-2xl font-semibold">{rupees(sums[0].total)}</span></div>
            </>}
        {err && <Alert>{err.message}</Alert>}
        <button className="btn btn-main" aria-busy={busy}>{q.id ? 'Save changes' : 'Create quotation'}</button>
      </section>
    </form>
  )
}

/** The standard terms keep their wording; any term can be removed, and others typed in */
function Terms({ terms, standard, onChange }) {
  const [added, setAdded] = useState(null)
  const add = () => { const row = termRow(''); setAdded(row.key); onChange([...terms, row]) }
  const missing = standard.filter((s) => !terms.some((t) => t.text === s))
  return (
    <div>
      <p className="label">Terms and conditions</p>
      <ol className="divide-y divide-line border-y border-line">
        {terms.map((t, n) => (
          <li key={t.key} className="flex items-center gap-2 py-1.5">
            <span className="num w-6 shrink-0 text-right text-muted">{n + 1}.</span>
            {standard.includes(t.text) && t.key !== added
              ? <span className="min-w-0 flex-1 px-1">{t.text}</span>
              : <input className="input min-w-0 flex-1" aria-label={`Term ${n + 1}`} placeholder="Type the term" maxLength={400} autoFocus={t.key === added} value={t.text}
                  onChange={(e) => onChange(terms.map((x) => (x.key === t.key ? { ...x, text: e.target.value } : x)))}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (t.text.trim()) add() } }} />}
            <button type="button" onClick={() => onChange(terms.filter((x) => x.key !== t.key))} aria-label={`Remove term ${n + 1}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-soft hover:text-bad"><Trash2 size={17} /></button>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <button type="button" className="btn" onClick={add}><Plus size={16} /> Add a term</button>
        {missing.length > 0 && <button type="button" className="link text-sm" onClick={() => onChange([...standard.map((s) => terms.find((t) => t.text === s) || termRow(s)), ...terms.filter((t) => !standard.includes(t.text))])}>Put back the standard terms</button>}
      </div>
    </div>
  )
}

function Item({ i, amount, errors, onChange, onRemove }) {
  const bind = (k, clean = (v) => v) => ({ value: i[k], onChange: (e) => onChange({ [k]: clean(e.target.value) }), error: errors[k] })
  return (
    <li className="py-4">
      <div className="flex items-start gap-2">
        <Field label="Sweet or product" className="min-w-0 flex-1" autoComplete="off" maxLength={160} {...bind('name')} />
        <button type="button" onClick={onRemove} aria-label={`Remove ${i.name || 'item'}`} className="mt-6 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-soft hover:text-bad"><Trash2 size={17} /></button>
      </div>
      <div className="mt-2 grid grid-cols-3 items-start gap-3 sm:grid-cols-4">
        <Field label="Rate per box ₹" inputMode="numeric" {...bind('unit_price', digits)} />
        <Field label="Size of a box" placeholder="250 g" list="quote-sizes" autoComplete="off" maxLength={30} {...bind('unit')} />
        <Field label="Boxes" inputMode="decimal" {...bind('qty', decimal)} />
        <p className="num col-span-3 pt-2 text-right font-semibold sm:col-span-1 sm:pt-8">{money(amount)}</p>
      </div>
    </li>
  )
}
