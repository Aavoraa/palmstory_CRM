import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Plus, Trash2 } from 'lucide-react'
import { api, digits, money, useLoad } from '../api'
import { Alert, Dialog, Empty, Field, Loaded, useToast } from '../ui'

const path = (p) => `/products/${encodeURIComponent(p.slug)}`

/** Owner only: what staff choose from in orders, quotations and invoices */
export default function Products() {
  const user = useOutletContext()
  return user.role === 'owner' ? <List /> : <><h1 className="mb-6">Products and prices</h1><Empty title="Only the owner can change products and prices" /></>
}

function List() {
  const toast = useToast()
  const state = useLoad('/products')
  const catalog = useLoad('/catalog')
  const [edit, setEdit] = useState(null) // 'add' or a product
  const [gone, setGone] = useState(null) // the product about to be removed
  const done = (list, message) => { state.setData(list); setEdit(null); setGone(null); toast(message) }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3"><h1>Products and prices</h1><button className="btn btn-main" disabled={!catalog.data} onClick={() => setEdit('add')}><Plus size={16} /> Add product</button></div>
      <p className="mt-1 mb-6 text-sm text-muted">What your team chooses from in new orders, quotations and invoices. This doesn’t change prices on the website.</p>
      <Loaded state={state}>
        {(products) => (
          <Loaded state={catalog}>
            {({ categories }) => (products.length === 0 ? <Empty title="No products in the list">Add the first one with “Add product”.</Empty>
              : <div className="grid max-w-3xl gap-6">{categories.filter((c) => products.some((p) => p.category === c.slug)).map((c) => (
                <section key={c.slug} className="panel px-5 pt-5 pb-2">
                  <h2>{c.name}</h2>
                  <ul className="mt-1 divide-y divide-line">
                    {products.filter((p) => p.category === c.slug).map((p) => (
                      <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 py-3">
                        <div className="min-w-0 flex-1 basis-60">
                          <b className="break-words">{p.name}</b>
                          <p className="num flex flex-wrap gap-x-4 text-sm">{p.variants.map((v) => <span key={v.id} className="whitespace-nowrap"><span className="text-muted">{v.label}</span> {money(v.price)}</span>)}</p>
                        </div>
                        <div className="flex gap-2">
                          <button className="btn" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}>Edit</button>
                          <button className="btn text-bad" aria-label={`Remove ${p.name}`} onClick={() => setGone(p)}>Remove</button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}</div>)}
          </Loaded>
        )}
      </Loaded>
      {edit && <EditProduct product={edit === 'add' ? null : edit} categories={catalog.data.categories} onClose={() => setEdit(null)} onDone={done} />}
      {gone && <RemoveProduct product={gone} onClose={() => setGone(null)} onDone={done} />}
    </>
  )
}

let rowId = 0
function EditProduct({ product, categories, onClose, onDone }) {
  const blank = () => ({ key: ++rowId, label: '', price: '' })
  const [f, setF] = useState(() => product ? { name: product.name, category: product.category, variants: product.variants.map((v) => ({ key: ++rowId, label: v.label, price: String(v.price) })) } : { name: '', category: categories[0].slug, variants: [blank()] })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const setSize = (key, patch) => setF({ ...f, variants: f.variants.map((v) => (v.key === key ? { ...v, ...patch } : v)) })
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    const body = { name: f.name, category: f.category, variants: f.variants.map((v) => ({ label: v.label, price: Number(v.price) || 0 })) }
    try { onDone(await api(product ? 'PUT' : 'POST', product ? path(product) : '/products', body), product ? `${body.name.trim()} saved` : `${body.name.trim()} added`) } catch (x) { setErr(x); setBusy(false) }
  }
  return (
    <Dialog title={product ? `Edit ${product.name}` : 'Add product'} onClose={onClose}>
      <form className="grid gap-4" onSubmit={submit} noValidate>
        {err && <Alert>{err.message}</Alert>}
        <Field label="Name" autoComplete="off" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} error={err?.fields?.name} />
        <Field as="select" label="Category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</Field>
        <fieldset>
          <legend className="label">Sizes and prices per box</legend>
          <ul className="grid gap-3">
            {f.variants.map((v, n) => (
              <li key={v.key} className="grid grid-cols-[minmax(0,1fr)_7rem_2.5rem] items-start gap-2">
                <Field label="Size" autoComplete="off" placeholder="250 g" value={v.label} onChange={(e) => setSize(v.key, { label: e.target.value })} error={err?.fields?.[`label:${n}`]} />
                <Field label="Price ₹" inputMode="numeric" autoComplete="off" value={v.price} onChange={(e) => setSize(v.key, { price: digits(e.target.value) })} error={err?.fields?.[`price:${n}`]} />
                {f.variants.length > 1 && <button type="button" aria-label={`Remove size ${v.label || n + 1}`} onClick={() => { setErr(null); setF({ ...f, variants: f.variants.filter((x) => x.key !== v.key) }) }} className="mt-6 grid h-10 w-10 place-items-center rounded-lg text-muted hover:bg-soft hover:text-bad"><Trash2 size={17} /></button>}
              </li>
            ))}
          </ul>
          <button type="button" className="btn mt-3" onClick={() => setF({ ...f, variants: [...f.variants, blank()] })}><Plus size={16} /> Add size</button>
        </fieldset>
        {product && <p className="text-sm text-muted">Orders, quotations and invoices already saved keep their old price.</p>}
        <div className="grid grid-cols-2 gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-main" aria-busy={busy}>{product ? 'Save' : 'Add product'}</button></div>
      </form>
    </Dialog>
  )
}

function RemoveProduct({ product, onClose, onDone }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    if (busy) return
    setBusy(true)
    try { onDone(await api('DELETE', path(product)), `${product.name} removed`) } catch (x) { setError(x.message); setBusy(false) }
  }
  return (
    <Dialog title={`Remove ${product.name}?`} onClose={onClose}>
      <p className="mb-4 text-muted">Your team can’t choose it any more. Orders, quotations and invoices already saved don’t change, and it stays on the website if it is sold there.</p>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <div className="grid grid-cols-2 gap-2"><button className="btn" onClick={onClose}>Keep</button><button className="btn btn-bad" aria-busy={busy} onClick={remove}>Remove</button></div>
    </Dialog>
  )
}
