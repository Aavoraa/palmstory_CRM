import { useEffect, useRef, useState } from 'react'
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { api, CHANNELS, METHODS, day, digits, money, todayIndia, useLoad } from '../api'
import { Alert, Choices, Field, Loaded, useToast } from '../ui'

/** Enter an offline order, or edit any order */
export default function OrderForm() {
  const { id } = useParams()
  const leadId = useSearchParams()[0].get('lead')
  const catalog = useLoad('/catalog')
  const order = useLoad(id ? `/orders/${id}` : leadId ? `/leads/${encodeURIComponent(leadId)}` : '/session')
  return (
    <>
      <h1 className="mb-6">{id ? `Edit order ${order.data?.number || ''}` : 'New offline order'}</h1>
      <Loaded state={catalog}>{(c) => <Loaded state={order}>{(o) => <Form catalog={c} order={id ? o : null} lead={!id && leadId ? o : null} />}</Loaded>}</Loaded>
    </>
  )
}

const BLANK = {
  channel: 'phone', fulfilment: 'delivery', customer_name: '', phone: '', email: '', address: '', apartment: '', city: '', state: 'Tamil Nadu', pin: '',
  due_date: '', gift: false, gift_note: '', staff_note: '', discount: '', shipping: '', items: [], paid_amount: '', paid_method: 'cash',
}
let rowId = 0

function Form({ catalog, order, lead }) {
  const nav = useNavigate()
  const toast = useToast()
  const [f, setF] = useState(() =>
    order
      ? {
          ...BLANK, ...Object.fromEntries(Object.keys(BLANK).filter((k) => k in order).map((k) => [k, order[k]])),
          gift: !!order.gift, discount: String(order.discount || ''), shipping: String(order.shipping || ''), order_date: order.day,
          items: order.items.map((i) => ({ ...i, key: ++rowId, unit_price: String(i.unit_price), qty: String(i.qty) })),
        }
      : {
          ...BLANK, order_date: todayIndia(),
          ...(lead && {
            channel: lead.platform === 'Instagram' ? 'instagram' : 'other', customer_name: lead.name, phone: lead.phone || lead.phone_text, email: lead.email, city: lead.city,
            ...(lead.customer || {}).name && { customer_name: lead.customer.name },
          }),
        },
  )
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const clientKey = useRef(crypto.randomUUID())
  const leaving = useRef(false)
  const formRef = useRef()

  const change = (patch) => { setDirty(true); setF((x) => ({ ...x, ...patch })) }
  const bind = (k, clean = (v) => v) => ({ value: f[k], onChange: (e) => change({ [k]: clean(e.target.value) }), error: err?.fields?.[k] })

  /* don't lose a half-typed order */
  const blocker = useBlocker(() => dirty && !leaving.current)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm('Leave without saving this order?')) blocker.proceed()
    else blocker.reset()
  }, [blocker])
  useEffect(() => {
    if (!dirty) return
    const warn = (e) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  /* items */
  const product = (slug) => catalog.products.find((p) => p.slug === slug)
  const price = (slug, variantId, packId) =>
    String(product(slug).variants.find((v) => v.id === variantId).price + catalog.packaging.find((p) => p.id === packId).price)
  const addProduct = (slug) => {
    const v = product(slug).variants[0]
    change({ items: [...f.items, { key: ++rowId, slug, variant_id: v.id, pack_id: 'basic', name: product(slug).name, unit_price: price(slug, v.id, 'basic'), qty: '1' }] })
  }
  const setItem = (key, patch) =>
    change({
      items: f.items.map((i) => {
        if (i.key !== key) return i
        const n = { ...i, ...patch }
        // picking another size or box brings back the list price
        return 'variant_id' in patch || 'pack_id' in patch ? { ...n, unit_price: price(n.slug, n.variant_id, n.pack_id) } : n
      }),
    })

  const num = (v) => Number(v) || 0
  const subtotal = f.items.reduce((s, i) => s + num(i.unit_price) * num(i.qty), 0)
  const total = subtotal - num(f.discount) + num(f.shipping)

  // walk-in and pickup are no longer offered, but older orders that used them keep them
  const channels = catalog.channels.filter((c) => c !== 'walk-in' || order?.channel === c)

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const body = {
      ...f, discount: num(f.discount), shipping: num(f.shipping), paid_amount: num(f.paid_amount),
      items: f.items.map((i) => ({ ...i, unit_price: num(i.unit_price), qty: num(i.qty) })),
      ...(order ? { version: order.version } : { clientKey: clientKey.current, lead_id: lead?.id, status: 'confirmed' }),
    }
    try {
      const saved = await api(order ? 'PUT' : 'POST', order ? `/orders/${order.id}` : '/orders', body)
      leaving.current = true
      toast(order ? 'Order saved' : `Order ${saved.number} created`)
      nav(`/orders/${saved.id}`, { replace: true })
    } catch (x) {
      setErr(x)
      setBusy(false)
      setTimeout(() => (formRef.current?.querySelector('[aria-invalid="true"]') || formRef.current?.querySelector('[role="alert"]'))?.scrollIntoView({ block: 'center' }), 0)
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid min-w-0 gap-6">
        <section className="panel grid gap-5 p-5">
          {order?.channel === 'website'
            ? <p className="text-sm text-muted">This order came from the website.</p>
            : <Choices label="Where did the order come from?" value={f.channel} onChange={(channel) => change({ channel })} options={channels.map((c) => [c, CHANNELS[c]])} />}
          {order?.fulfilment === 'pickup' && <Choices label="How will they get it?" value={f.fulfilment} onChange={(v) => change({ fulfilment: v })} options={[['pickup', 'Pickup'], ['delivery', 'Delivery']]} />}
        </section>

        <section className="panel p-5">
          <h2 className="mb-4">Items</h2>
          {f.items.length > 0 && (
            <ul className="mb-4 divide-y divide-line border-y border-line">
              {f.items.map((i) => <Item key={i.key} i={i} product={product(i.slug)} packaging={catalog.packaging} onChange={(p) => setItem(i.key, p)} onRemove={() => change({ items: f.items.filter((x) => x.key !== i.key) })} />)}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-3">
            <Field as="select" label="Add a product" className="min-w-0 flex-1 basis-56" value="" onChange={(e) => addProduct(e.target.value)} error={err?.fields?.items}>
              <option value="" disabled>Choose a product</option>
              {catalog.categories.filter((c) => catalog.products.some((p) => p.category === c.slug && !p.hidden)).map((c) => (
                <optgroup key={c.slug} label={c.name}>
                  {catalog.products.filter((p) => p.category === c.slug && !p.hidden).map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}
                </optgroup>
              ))}
            </Field>
            <button type="button" className="btn" onClick={() => change({ items: [...f.items, { key: ++rowId, slug: '', name: '', unit_price: '', qty: '1' }] })}><Plus size={16} /> Custom item</button>
          </div>
        </section>

        <section className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h2 className="sm:col-span-2">Customer</h2>
          <Field label={f.fulfilment === 'pickup' ? 'Mobile number (optional)' : 'Mobile number'} type="tel" autoComplete="off" {...bind('phone')} />
          <Field label="Name" autoComplete="off" {...bind('customer_name')} />
          {!order && <KnownCustomers phone={f.phone} name={f.customer_name} onPick={(c) => change({ customer_name: c.name, phone: c.phone, email: c.email, ...(c.address ? { address: c.address, apartment: c.apartment, city: c.city, state: c.state, pin: c.pin } : {}) })} />}
          <Field label="Email (optional)" type="email" autoComplete="off" className="sm:col-span-2" {...bind('email')} />
          {f.fulfilment === 'delivery' && (
            <>
              <Field label="Address" autoComplete="off" {...bind('address')} />
              <Field label="Apartment, landmark (optional)" autoComplete="off" {...bind('apartment')} />
              <Field label="City" autoComplete="off" {...bind('city')} />
              <div className="grid grid-cols-2 gap-4">
                <Field label="State" autoComplete="off" {...bind('state')} />
                <Field label="PIN code" inputMode="numeric" autoComplete="off" {...bind('pin', (v) => v.replace(/\D/g, '').slice(0, 6))} />
              </div>
            </>
          )}
        </section>

        <section className="panel grid gap-4 p-5 sm:grid-cols-2">
          <h2 className="sm:col-span-2">Details</h2>
          <Field label="Order date" type="date" max={todayIndia()} {...bind('order_date')} />
          <Field label="Needed by (optional)" type="date" {...bind('due_date')} />
          <Field as="textarea" rows={2} label="Note for the team (optional)" className="sm:col-span-2" {...bind('staff_note')} />
          <label className="flex items-center gap-2.5 sm:col-span-2"><input type="checkbox" className="h-5 w-5 accent-cocoa" checked={f.gift} onChange={(e) => change({ gift: e.target.checked })} /> This is a gift</label>
          {f.gift && <Field as="textarea" rows={2} label="Gift message (optional)" className="sm:col-span-2" {...bind('gift_note')} />}
        </section>
      </div>

      <section className="panel grid gap-4 p-5 lg:sticky lg:top-6">
        <h2>Payment</h2>
        <div className="num flex justify-between"><span>Items</span><span>{money(subtotal)}</span></div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Discount ₹" inputMode="numeric" placeholder="0" {...bind('discount', digits)} />
          <Field label="Delivery ₹" inputMode="numeric" placeholder="0" {...bind('shipping', digits)} />
        </div>
        <div className="num flex items-baseline justify-between border-t border-line pt-4"><span className="font-semibold">Total</span><span className="text-2xl font-semibold">{money(total)}</span></div>

        {order
          ? <p className="text-sm text-muted">{order.paid > 0 ? `${money(order.paid)} already paid. ` : ''}Record payments on the order page.</p>
          : (
            <>
              <div className="grid grid-cols-2 gap-3 border-t border-line pt-4">
                <Field label="Received ₹" inputMode="numeric" placeholder="0" {...bind('paid_amount', digits)} />
                <Field as="select" label="Paid by" {...bind('paid_method')}>{Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Field>
              </div>
              {total > 0 && num(f.paid_amount) !== total && <button type="button" className="link justify-self-start text-sm" onClick={() => change({ paid_amount: String(total) })}>Received the full {money(total)}</button>}
            </>
          )}
        {err && <Alert>{err.message}</Alert>}
        <button className="btn btn-main" aria-busy={busy}>{order ? 'Save changes' : 'Create order'}</button>
        <button type="button" className="btn" onClick={() => nav(-1)}>Cancel</button>
      </section>
    </form>
  )
}

function Item({ i, product, packaging, onChange, onRemove }) {
  const total = (Number(i.unit_price) || 0) * (Number(i.qty) || 0)
  const name = i.name || 'item'
  return (
    <li className="py-4">
      <div className="flex items-start justify-between gap-3">
        {product ? <p className="pt-1 font-semibold">{i.name}</p>
          : <input className="input" aria-label="Item name" placeholder="Item name" value={i.name} onChange={(e) => onChange({ name: e.target.value })} />}
        <button type="button" onClick={onRemove} aria-label={`Remove ${name}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-muted hover:bg-soft hover:text-bad"><Trash2 size={17} /></button>
      </div>
      <div className="mt-2 grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_1fr_5rem_6rem_6rem]">
        {product ? (
          <>
            <Field as="select" label="Size" value={i.variant_id} onChange={(e) => onChange({ variant_id: e.target.value })}>{product.variants.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</Field>
            <Field as="select" label="Box" value={i.pack_id} onChange={(e) => onChange({ pack_id: e.target.value })}>{packaging.map((p) => <option key={p.id} value={p.id}>{p.name}{p.price ? ` +₹${p.price}` : ''}</option>)}</Field>
          </>
        ) : <Field label="Size (optional)" className="col-span-2" value={i.variant || ''} onChange={(e) => onChange({ variant: e.target.value })} />}
        <Field label="Quantity" inputMode="numeric" value={i.qty} onChange={(e) => onChange({ qty: digits(e.target.value) })} />
        <Field label="Price ₹" inputMode="numeric" value={i.unit_price} onChange={(e) => onChange({ unit_price: digits(e.target.value) })} />
        <p className="num col-span-2 self-end pb-2.5 text-right font-semibold sm:col-span-1">{money(total)}</p>
      </div>
    </li>
  )
}

/** Suggests saved customers while typing a mobile number or name */
export function KnownCustomers({ phone, name, onPick }) {
  const [rows, setRows] = useState([])
  const q = phone.trim().length >= 4 ? phone.replace(/\D/g, '').slice(-10) : name.trim().length >= 3 ? name.trim() : ''
  useEffect(() => {
    if (!q) return
    let live = true
    const t = setTimeout(() => api('GET', `/customers?${new URLSearchParams({ q })}`).then((d) => live && setRows(d.rows.slice(0, 4)), () => {}), 250)
    return () => { live = false; clearTimeout(t) }
  }, [q])
  // once picked, there is nothing left to suggest
  const show = q ? rows.filter((c) => !(c.phone === phone && c.name === name)) : []
  return (
    <div aria-live="polite" className="sm:col-span-2 empty:hidden">
      {show.length > 0 && (
        <>
          <p className="mb-2 text-sm text-muted">Ordered before?</p>
          <div className="flex flex-wrap gap-2">
            {show.map((c) => <button key={c.id} type="button" className="btn font-medium" onClick={() => onPick(c)}>{c.name} <span className="text-muted">{c.phone}{c.last_order ? `, ${day(c.last_order)}` : ''}</span></button>)}
          </div>
        </>
      )}
    </div>
  )
}
