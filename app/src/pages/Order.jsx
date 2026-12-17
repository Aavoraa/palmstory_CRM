import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, FileText, Gift, MessageCircle, Pencil, Phone, Printer, X } from 'lucide-react'
import { api, CHANNELS, METHODS, PAY_PREF, STATUS_KEYS, day, dayTime, digits, money, statusLabel, useLoad } from '../api'
import { Alert, Choices, Dialog, Field, Loaded, Payment, Source, Status, useToast } from '../ui'
import WhatsApp from './WhatsApp'

export default function Order() {
  const { id } = useParams()
  const state = useLoad(`/orders/${id}`)
  return (
    <>
      <Link to="/orders" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> Orders</Link>
      <Loaded state={state}>{(o) => <Body o={o} key={o.id} onChange={state.setData} />}</Loaded>
    </>
  )
}

const addressLines = (o) => [o.address, o.apartment, o.city, [o.state, o.pin].filter(Boolean).join(' ')].filter(Boolean)

/** The natural next step for an order: [status, button text] */
function nextStep({ status, fulfilment }) {
  const pickup = fulfilment === 'pickup'
  return {
    new: ['confirmed', 'Start preparing'],
    confirmed: ['packed', pickup ? 'Mark ready for pickup' : 'Mark as packed'],
    packed: pickup ? ['delivered', 'Mark as collected'] : ['dispatched', 'Mark as dispatched'],
    dispatched: ['delivered', 'Mark as delivered'],
  }[status]
}

function Body({ o, onChange }) {
  const toast = useToast()
  const [dialog, setDialog] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tell, setTell] = useState(false) // just marked as something the customer would like to know
  const closed = ['delivered', 'cancelled'].includes(o.status)
  const next = nextStep(o)

  const setStatus = async (status, extra) => {
    if (busy) return
    setBusy(true)
    try {
      onChange(await api('POST', `/orders/${o.id}/status`, { status, ...extra }))
      setError('')
      setDialog(null)
      setTell(!!o.phone && ['confirmed', 'dispatched', 'delivered'].includes(status))
      toast(`Order marked as ${statusLabel(status, o.fulfilment).toLowerCase()}`)
    } catch (x) { setError(x.message) }
    setBusy(false)
  }
  const choose = (status) => (status === 'dispatched' || status === 'cancelled' ? setDialog(status) : setStatus(status))

  return (
    <>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3"><h1>{o.number}</h1><Status order={o} /></div>
          <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <Source source={o.source} />{o.source === 'offline' && <span>{CHANNELS[o.channel]}</span>}<span>{dayTime(o.placed_at)}</span>
            {o.due_date && <b className="text-espresso">Needed by {day(o.due_date)}</b>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => window.print()}><Printer size={16} /> Print slip</button>
          {(o.invoice || o.status !== 'cancelled') && <Link className="btn" to={`/orders/${o.id}/invoice`}><FileText size={16} /> {o.invoice ? 'View invoice' : 'Create invoice'}</Link>}
          {!closed && <Link className="btn" to={`/orders/${o.id}/edit`}><Pencil size={16} /> Edit</Link>}
          {next && <button className="btn btn-main" aria-busy={busy} onClick={() => choose(next[0])}>{next[1]}</button>}
        </div>
      </div>

      {error && !dialog && <div className="mb-4"><Alert>{error}</Alert></div>}
      {tell && (
        <div role="status" className="panel mb-4 flex flex-wrap items-center gap-3 px-4 py-3">
          <span className="min-w-0 flex-1">Let {o.customer_name} know?</span>
          <button className="btn" onClick={() => setDialog('whatsapp')}><MessageCircle size={16} /> WhatsApp message</button>
          <button type="button" aria-label="Dismiss" className="-m-1 p-2 text-muted hover:text-espresso" onClick={() => setTell(false)}><X size={18} /></button>
        </div>
      )}
      {o.cancel_reason && <p className="mb-4 rounded-lg bg-[#EEEAE6] px-4 py-3 text-sm">Cancelled: {o.cancel_reason}</p>}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
        <div className="grid min-w-0 gap-6">
          <section className="panel p-5">
            <h2 className="mb-2">Items</h2>
            <ul className="divide-y divide-line">
              {o.items.map((i) => (
                <li key={i.id} className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] gap-x-2 py-3">
                  <b className="num">{i.qty} ×</b>
                  <div><p className="font-medium">{i.name}</p><p className="text-sm text-muted">{[i.variant, i.packaging, `${money(i.unit_price)} each`].filter(Boolean).join(' · ')}</p></div>
                  <span className="num">{money(i.unit_price * i.qty)}</span>
                </li>
              ))}
            </ul>
            <Totals o={o} />
          </section>

          {(o.gift === 1 || o.staff_note) && (
            <section className="panel grid gap-4 p-5">
              {o.gift === 1 && <div><h2 className="flex items-center gap-2"><Gift size={17} /> Gift</h2><p className="mt-1 whitespace-pre-line">{o.gift_note || 'No message given'}</p></div>}
              {o.staff_note && <div><h2>Note for the team</h2><p className="mt-1 whitespace-pre-line">{o.staff_note}</p></div>}
            </section>
          )}
        </div>

        <div className="grid gap-6 lg:row-span-2">
          <section className="panel p-5">
            <h2>{o.fulfilment === 'pickup' ? 'Pickup by' : 'Deliver to'}</h2>
            <p className="mt-2 font-medium">{o.customer_id ? <Link className="link" to={`/customers/${o.customer_id}`}>{o.customer_name}</Link> : o.customer_name}</p>
            {addressLines(o).length > 0 && <address className="mt-1 text-muted not-italic">{addressLines(o).map((l) => <span key={l} className="block">{l}</span>)}</address>}
            {o.email && <a className="mt-2 block text-sm break-all text-muted underline" href={`mailto:${o.email}`}>{o.email}</a>}
            {(o.courier || o.tracking) && <p className="mt-3 text-sm">Sent by {o.courier || 'courier'}{o.tracking && `, tracking ${o.tracking}`}</p>}
            {o.phone && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                <a className="btn px-2!" href={`tel:+91${o.phone}`}><Phone size={16} /> Call</a>
                <button type="button" className="btn px-2!" onClick={() => setDialog('whatsapp')}><MessageCircle size={16} /> WhatsApp</button>
              </div>
            )}
          </section>
          <PaymentPanel o={o} onChange={onChange} />
          <section className="panel p-5">
            <Field as="select" label="Change status" value={o.status} onChange={(e) => choose(e.target.value)}>
              {STATUS_KEYS.filter((s) => !(s === 'dispatched' && o.fulfilment === 'pickup')).map((s) => <option key={s} value={s}>{statusLabel(s, o.fulfilment)}</option>)}
            </Field>
          </section>
        </div>
        <History o={o} onChange={onChange} />
      </div>

      {dialog === 'whatsapp' && <WhatsApp o={o} onClose={() => { setDialog(null); setTell(false) }} />}
      {dialog === 'dispatched' && <Dispatch o={o} error={error} busy={busy} onClose={() => { setDialog(null); setError('') }} onSave={(x) => setStatus('dispatched', x)} />}
      {dialog === 'cancelled' && <Cancel o={o} error={error} busy={busy} onClose={() => { setDialog(null); setError('') }} onSave={(x) => setStatus('cancelled', x)} />}
      {createPortal(<Slip o={o} />, document.getElementById('print'))}
    </>
  )
}

function Totals({ o }) {
  const rows = [['Items', money(o.subtotal)], o.discount > 0 && [`Discount${o.promo ? ` (${o.promo})` : ''}`, money(-o.discount)], (o.shipping > 0 || o.fulfilment === 'delivery') && ['Delivery', o.shipping ? money(o.shipping) : 'Free']].filter(Boolean)
  return (
    <dl className="num grid gap-1.5 border-t border-line pt-4">
      {rows.map(([l, v]) => <div key={l} className="flex justify-between"><dt>{l}</dt><dd>{v}</dd></div>)}
      <div className="flex justify-between text-lg font-semibold"><dt>Total</dt><dd>{money(o.total)}</dd></div>
    </dl>
  )
}

function PaymentPanel({ o, onChange }) {
  const toast = useToast()
  const due = o.status === 'cancelled' ? -o.paid : o.total - o.paid
  const [mode, setMode] = useState(null) // 'pay' | 'refund'
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState('upi')
  const [note, setNote] = useState('')
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const open = (m) => {
    setMode(m)
    setErr(null)
    setNote('')
    setAmount(m === 'pay' ? String(due) : due < 0 ? String(-due) : '')
    setMethod(o.payment_pref === 'cod' ? 'cash' : o.payment_pref || 'upi')
  }
  const save = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      onChange(await api('POST', `/orders/${o.id}/payments`, { amount: (mode === 'refund' ? -1 : 1) * Number(amount), method, note }))
      toast(mode === 'refund' ? 'Refund recorded' : 'Payment recorded')
      setMode(null)
    } catch (x) { setErr(x) }
    setBusy(false)
  }
  return (
    <section className="panel p-5">
      <div className="flex items-baseline justify-between"><h2>Payment</h2><Payment order={o} /></div>
      {o.payment_pref && <p className="mt-1 text-sm text-muted">Customer chose {PAY_PREF[o.payment_pref]}</p>}
      <dl className="num mt-3 grid gap-1.5">
        {o.payments.map((p) => <div key={p.id} className="flex justify-between gap-3 text-sm"><dt className="text-muted">{p.amount < 0 ? 'Refund' : METHODS[p.method]}, {dayTime(p.created_at)}{p.note && <span className="block">{p.note}</span>}</dt><dd>{money(p.amount)}</dd></div>)}
        {due !== 0 && <div className={`flex justify-between font-semibold ${o.payments.length ? 'border-t border-line pt-2' : ''}`}><dt>{due > 0 ? 'Left to pay' : 'To refund'}</dt><dd>{money(Math.abs(due))}</dd></div>}
      </dl>
      <div className="mt-4 grid gap-2">
        {due > 0 && <button className="btn" onClick={() => open('pay')}>Record payment</button>}
        {o.paid > 0 && <button className={due < 0 ? 'btn' : 'link justify-self-start text-sm'} onClick={() => open('refund')}>Record refund</button>}
      </div>
      {mode && (
        <Dialog title={mode === 'pay' ? 'Record payment' : 'Record refund'} onClose={() => setMode(null)}>
          <form className="grid gap-4" onSubmit={save}>
            <Field label="Amount ₹" inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e.target.value))} error={err?.fields?.amount} />
            <Choices label={mode === 'pay' ? 'Paid by' : 'Refunded by'} value={method} onChange={setMethod} options={Object.entries(METHODS)} />
            <Field label="Reference or note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            {err && !err.fields?.amount && <Alert>{err.message}</Alert>}
            <button className="btn btn-main" aria-busy={busy}>{mode === 'pay' ? 'Save payment' : 'Save refund'}</button>
          </form>
        </Dialog>
      )}
    </section>
  )
}

function History({ o, onChange }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const add = async (e) => {
    e.preventDefault()
    if (!text.trim()) return
    try { onChange(await api('POST', `/orders/${o.id}/notes`, { text })); setText(''); setError('') } catch (x) { setError(x.message) }
  }
  return (
    <section className="panel p-5">
      <h2 className="mb-3">History</h2>
      <form onSubmit={add} className="mb-4 flex items-end gap-2">
        <Field label="Add a note" className="flex-1" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} error={error} />
        <button className="btn">Add note</button>
      </form>
      <ol className="grid gap-3">
        {o.events.map((e) => <li key={e.id} className="text-sm"><p className="whitespace-pre-line">{e.text}</p><p className="text-muted">{dayTime(e.created_at)}{e.user && `, ${e.user}`}</p></li>)}
      </ol>
    </section>
  )
}

function Dispatch({ o, onSave, onClose, error, busy }) {
  const [courier, setCourier] = useState(o.courier)
  const [tracking, setTracking] = useState(o.tracking)
  return (
    <Dialog title="Mark as dispatched" onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); onSave({ courier, tracking }) }}>
        <Field label="Courier or delivery person (optional)" value={courier} onChange={(e) => setCourier(e.target.value)} />
        <Field label="Tracking number (optional)" value={tracking} onChange={(e) => setTracking(e.target.value)} />
        {error && <Alert>{error}</Alert>}
        <button className="btn btn-main" aria-busy={busy}>Mark as dispatched</button>
      </form>
    </Dialog>
  )
}
function Cancel({ o, onSave, onClose, error, busy }) {
  const [reason, setReason] = useState('')
  return (
    <Dialog title={`Cancel order ${o.number}`} onClose={onClose}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); onSave({ reason }) }}>
        <p className="text-sm text-muted">{o.paid > 0 ? `${money(o.paid)} has been paid, so it will show as a refund due. ` : ''}The customer is not told automatically.</p>
        <Field label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
        {error && <Alert>{error}</Alert>}
        <div className="grid grid-cols-2 gap-2"><button type="button" className="btn" onClick={onClose}>Keep order</button><button className="btn btn-bad" aria-busy={busy}>Cancel order</button></div>
      </form>
    </Dialog>
  )
}

/** Only appears on paper */
function Slip({ o }) {
  const due = o.total - o.paid
  return (
    <div className="slip text-[13px]">
      <div className="flex justify-between border-b border-espresso pb-3"><div><p className="text-xl font-semibold">The Palm Story</p><p>Order slip</p></div><div className="text-right"><p className="text-xl font-semibold">{o.number}</p><p>{day(o.placed_at)}</p></div></div>
      <div className="my-4 grid grid-cols-2 gap-6">
        <div><b>{o.fulfilment === 'pickup' ? 'Pickup by' : 'Deliver to'}</b><p>{o.customer_name}</p>{addressLines(o).map((l) => <p key={l}>{l}</p>)}{o.phone && <p>+91 {o.phone}</p>}</div>
        <div>{o.due_date && <p><b>Needed by</b> {day(o.due_date)}</p>}{o.gift === 1 && <><b>Gift message</b><p className="whitespace-pre-line">{o.gift_note || 'None'}</p></>}</div>
      </div>
      <table className="num mb-4 w-full text-left">
        <thead><tr className="border-b border-line"><th className="py-1">Qty</th><th>Item</th><th>Box</th><th className="text-right">Amount</th></tr></thead>
        <tbody>{o.items.map((i) => <tr key={i.id} className="border-b border-line"><td className="py-1.5">{i.qty}</td><td>{i.name}{i.variant && `, ${i.variant}`}</td><td>{i.packaging}</td><td className="text-right">{money(i.unit_price * i.qty)}</td></tr>)}</tbody>
      </table>
      <Totals o={o} />
      <p className="mt-3 text-right font-semibold">{o.status === 'cancelled' ? 'CANCELLED' : due > 0 ? `To collect: ${money(due)}` : 'Paid in full'}</p>
    </div>
  )
}
