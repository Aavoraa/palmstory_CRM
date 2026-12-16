import { useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { ArrowLeft, Mail, MessageCircle, Phone, Plus } from 'lucide-react'
import { api, LEAD_STATUS, day, dayTime, useLoad } from '../api'
import { Alert, Choices, Field, LeadStatus, Loaded, useToast } from '../ui'

export default function Lead() {
  const { id } = useParams()
  const state = useLoad(`/leads/${id}`)
  return (
    <>
      <Link to="/leads" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> Leads</Link>
      <Loaded state={state}>{(l) => <Body l={l} key={l.id} onChange={state.setData} />}</Loaded>
    </>
  )
}

const addDays = (today, n) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10)

function Body({ l, onChange }) {
  // numbers from outside India keep their country code
  const dial = l.phone ? `91${l.phone}` : l.phone_text.replace(/\D/g, '')
  const details = [['City', l.city], ['Campaign', l.campaign], ['Ad', l.ad], ['Form', l.form]].filter(([, v]) => v)
  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3"><h1>{l.name}</h1><LeadStatus status={l.status} /></div>
          <p className="mt-2 text-sm text-muted">{l.platform}, {dayTime(l.created_at)}{l.follow_up && <b className="text-espresso"> · Follow up on {day(l.follow_up)}</b>}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {dial && <a className="btn" href={`tel:+${dial}`}><Phone size={16} /> {l.phone || l.phone_text}</a>}
          {dial && <a className="btn" href={`https://wa.me/${dial}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> WhatsApp</a>}
          {l.email && <a className="btn" href={`mailto:${l.email}`}><Mail size={16} /> Email</a>}
          {l.order_id ? <Link className="btn" to={`/orders/${l.order_id}`}>Order {l.order_number}</Link>
            : <Link className="btn btn-main" to={`/orders/new?lead=${l.id}`}><Plus size={16} /> Create order</Link>}
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
        <FollowUp key={l.version} l={l} onChange={onChange} />
        <div className="grid gap-6 lg:row-span-2">
          {(l.customer || l.others.length > 0) && (
            <section className="panel grid gap-2 p-5 text-sm">
              {l.customer && <p>Already a customer: <Link className="link" to={`/customers/${l.customer.id}`}>{l.customer.name}</Link></p>}
              {l.others.map((o) => <p key={o.id}><Link className="link" to={`/leads/${o.id}`}>Also enquired on {day(o.created_at)}</Link> <span className="text-muted">({LEAD_STATUS[o.status]})</span></p>)}
            </section>
          )}
          {l.answers.length > 0 && (
            <section className="panel p-5">
              <h2>Their answers</h2>
              <dl className="mt-3 grid gap-3">{l.answers.map((x) => <div key={x.q}><dt className="text-sm text-muted first-letter:uppercase">{x.q}</dt><dd className="font-medium break-words">{x.a}</dd></div>)}</dl>
            </section>
          )}
          {details.length > 0 && (
            <section className="panel p-5">
              <h2>Details</h2>
              <dl className="mt-3 grid gap-3">{details.map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>
            </section>
          )}
        </div>
        <section className="panel p-5">
          <h2 className="mb-3">History</h2>
          <ol className="grid gap-3">
            {l.events.map((e) => <li key={e.id} className="text-sm"><p className="whitespace-pre-line">{e.text}</p><p className="text-muted">{dayTime(e.created_at)}{e.user && `, ${e.user}`}</p></li>)}
          </ol>
        </section>
      </div>
    </>
  )
}

function FollowUp({ l, onChange }) {
  const user = useOutletContext()
  const toast = useToast()
  const [f, setF] = useState({ status: l.status, follow_up: l.follow_up, assigned_to: l.assigned_to || '', note: '' })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const open = !['won', 'lost'].includes(f.status)
  const set = (patch) => setF((x) => ({ ...x, ...patch }))
  const save = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      onChange(await api('PUT', `/leads/${l.id}`, { ...f, assigned_to: Number(f.assigned_to) || null, version: l.version }))
      toast('Follow-up saved')
    } catch (x) { setErr(x); setBusy(false) }
  }
  const people = l.assigned_to && !l.people.some((p) => p.id === l.assigned_to) ? [...l.people, { id: l.assigned_to, name: l.person }] : l.people
  return (
    <form onSubmit={save} className="panel grid gap-5 p-5">
      <h2>Follow up</h2>
      <Field as="textarea" rows={3} label="What happened? (optional)" placeholder="Called, wants 50 boxes for a wedding" maxLength={1000} value={f.note} onChange={(e) => set({ note: e.target.value })} />
      <Choices label="Status" value={f.status} onChange={(status) => set({ status })} options={Object.entries(LEAD_STATUS)} />
      {open && (
        <div>
          <Field label="Next follow-up (optional)" type="date" className="max-w-60" value={f.follow_up} onChange={(e) => set({ follow_up: e.target.value })} error={err?.fields?.follow_up} />
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {[['Tomorrow', 1], ['In 3 days', 3], ['In a week', 7]].map(([t, n]) => <button key={n} type="button" className="link" onClick={() => set({ follow_up: addDays(l.today, n) })}>{t}</button>)}
          </div>
        </div>
      )}
      <div>
        <Field as="select" label="Assigned to" className="max-w-60" value={f.assigned_to} onChange={(e) => set({ assigned_to: e.target.value })}>
          <option value="">Nobody</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Field>
        {Number(f.assigned_to) !== user.id && <button type="button" className="link mt-2 text-sm" onClick={() => set({ assigned_to: user.id })}>Assign to me</button>}
      </div>
      {err && !err.fields?.follow_up && <Alert>{err.message}</Alert>}
      <button className="btn btn-main justify-self-start" aria-busy={busy}>Save follow-up</button>
    </form>
  )
}
