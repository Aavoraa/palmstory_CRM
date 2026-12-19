import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, MessageCircle, Phone } from 'lucide-react'
import { api, day, rupees, useLoad } from '../api'
import { Alert, Empty, Field, Loaded, useToast } from '../ui'
import { OrderList } from './Orders'

export default function Customer() {
  const { id } = useParams()
  const state = useLoad(`/customers/${id}`)
  return (
    <>
      <Link to="/customers" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> Customers</Link>
      <Loaded state={state}>{(c) => <Body c={c} key={c.id} />}</Loaded>
    </>
  )
}

function Body({ c }) {
  const toast = useToast()
  const [notes, setNotes] = useState(c.notes)
  const [saved, setSaved] = useState(c.notes)
  const [error, setError] = useState('')
  const save = async (e) => {
    e.preventDefault()
    try { await api('PUT', `/customers/${c.id}/notes`, { notes }); setSaved(notes); setError(''); toast('Notes saved') } catch (x) { setError(x.message) }
  }
  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div><h1>{c.name}</h1><p className="mt-1 text-muted">{c.orders} {c.orders === 1 ? 'order' : 'orders'}{c.invoices.length > 0 && `, ${c.invoices.length} ${c.invoices.length === 1 ? 'invoice' : 'invoices'} without an order`}, {rupees(Math.round(c.spent * 100))} in total</p></div>
        <div className="flex gap-2">
          <a className="btn" href={`tel:+91${c.phone}`}><Phone size={16} /> {c.phone}</a>
          <a className="btn" href={`https://wa.me/91${c.phone}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> WhatsApp</a>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section>
          <h2 className="mb-3">Orders</h2>
          {c.history.length ? <OrderList rows={c.history} /> : <Empty title="No orders yet" />}
          {c.invoices.length > 0 && (
            <>
              <h2 className="mt-6 mb-3">Invoices without an order</h2>
              <ul className="panel divide-y divide-line overflow-hidden">
                {c.invoices.map((i) => <li key={i.id}><Link to={`/invoices/${i.id}`} className="flex justify-between gap-4 px-4 py-3 hover:bg-soft/60"><span><b>{i.number || 'Invoice without a number'}</b> <span className="text-sm text-muted">{day(i.date)}</span></span><b className="num">{rupees(Math.round(i.total * 100))}</b></Link></li>)}
              </ul>
            </>
          )}
        </section>
        <div className="grid content-start gap-6">
          <section className="panel p-5">
            <h2 className="mb-2">Address</h2>
            {c.address ? <address className="text-muted not-italic">{[c.address, c.apartment, c.city, [c.state, c.pin].filter(Boolean).join(' ')].filter(Boolean).map((l) => <span key={l} className="block">{l}</span>)}</address> : <p className="text-muted">Not given yet</p>}
            {c.email && <a className="link mt-3 block break-all" href={`mailto:${c.email}`}>{c.email}</a>}
          </section>
          <form className="panel grid gap-3 p-5" onSubmit={save}>
            <Field as="textarea" rows={4} label="Notes" placeholder="Allergies, favourites, best time to call" maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} />
            {error && <Alert>{error}</Alert>}
            {notes !== saved && <button className="btn btn-main">Save notes</button>}
          </form>
        </div>
      </div>
    </>
  )
}
